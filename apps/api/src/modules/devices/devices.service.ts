import { randomInt, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import {
  parseEd25519PublicKeyB64,
  verifyDevicePopSignature,
} from '../../common/security/ed25519.util';
import { RateLimiterService } from '../../common/security/rate-limiter.service';
import { ReplayGuardService } from '../../common/security/replay-guard.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { PresenceService, type DevicePresenceState } from '../presence/presence.service';
import { SupabaseService } from '../supabase/supabase.service';
import type { RegisterDeviceDto, RotateDeviceKeyDto, UpdateDeviceDto } from './devices.dto';

export interface RegisteredDeviceRecord {
  deviceUuid: string;
  publicDeviceId: string;
  ownerUserId: string;
  organizationId: string | null;
  deviceName: string;
  os: 'windows' | 'macos' | 'linux';
  osVersion: string;
  arch: 'x86_64' | 'arm64';
  appVersion: string;
  keyId: string;
  keyVersion: number;
  publicKeyB64: string;
  keyFingerprintSha256: string;
  allowIncomingInteractive: boolean;
  defaultAllowControl: boolean;
  defaultAllowClipboard: boolean;
  defaultAllowFileTransfer: boolean;
  isRevoked: boolean;
  revokedAt: string | null;
  createdAt: string;
  lastSeenAt: string;
}

export type DeviceRevocationHook = (deviceUuid: string, reason: string) => Promise<void> | void;

@Injectable()
export class DevicesService {
  private readonly devicesByUuid = new Map<string, RegisteredDeviceRecord>();
  private readonly uuidByPublicId = new Map<string, string>();
  private readonly revocationHooks: DeviceRevocationHook[] = [];

  constructor(
    @Inject(PresenceService) private readonly presence: PresenceService,
    @Inject(RateLimiterService) private readonly rateLimiter: RateLimiterService,
    @Inject(ReplayGuardService) private readonly replayGuard: ReplayGuardService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(OrganizationsService) private readonly organizations: OrganizationsService,
    @Optional() @Inject(SupabaseService) private readonly supabase?: SupabaseService,
  ) {}

  onDeviceRevoked(hook: DeviceRevocationHook): void {
    this.revocationHooks.push(hook);
  }

  async registerDevice(
    ownerUserId: string,
    dto: RegisterDeviceDto,
  ): Promise<RegisteredDeviceRecord> {
    await this.rateLimiter.consumeOrThrow(`devices:register:${ownerUserId}`, 20, 3600);

    let keyInfo: ReturnType<typeof parseEd25519PublicKeyB64>;
    try {
      keyInfo = parseEd25519PublicKeyB64(dto.publicKeyB64);
    } catch (err) {
      throw new BadRequestException({
        code: 'INVALID_PUBLIC_KEY',
        message: err instanceof Error ? err.message : 'Invalid Ed25519 public key.',
      });
    }

    // Proof-of-possession uses `deviceId: "register"` because publicDeviceId is server-assigned
    const popCheck = verifyDevicePopSignature({
      publicKeyB64: dto.publicKeyB64,
      deviceId: 'register',
      keyId: dto.keyId,
      purpose: 'device_register',
      timestampUnix: dto.timestampUnix,
      nonce: dto.nonce,
      signatureB64: dto.signatureB64,
    });
    if (!popCheck.valid) {
      await this.audit.record({
        actorUserId: ownerUserId,
        action: 'device.register',
        outcome: 'denied',
        details: { reason: popCheck.reason },
      });
      throw new UnauthorizedException({
        code: 'INVALID_DEVICE_POP',
        message: popCheck.reason ?? 'Device proof-of-possession invalid.',
      });
    }

    const accepted = await this.replayGuard.acceptNonce(
      `register:${keyInfo.fingerprintHex}`,
      dto.nonce,
    );
    if (!accepted) {
      throw new UnauthorizedException({
        code: 'REPLAY_DETECTED',
        message: 'Device proof-of-possession nonce has already been used.',
      });
    }

    if (
      dto.organizationId &&
      !this.organizations.isUserInOrganization(ownerUserId, dto.organizationId)
    ) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_ORGANIZATION',
        message: 'Caller does not belong to target organization.',
      });
    }

    // Reuse active registration for exact same public key if owned by same user
    for (const existing of this.devicesByUuid.values()) {
      if (existing.keyFingerprintSha256 === keyInfo.fingerprintHex && !existing.isRevoked) {
        if (existing.ownerUserId !== ownerUserId) {
          throw new ForbiddenException({
            code: 'KEY_BOUND_TO_ANOTHER_ACCOUNT',
            message: 'Public key fingerprint is already registered to another user.',
          });
        }
        existing.appVersion = dto.appVersion;
        existing.lastSeenAt = new Date().toISOString();
        return existing;
      }
    }

    const publicDeviceId = this.allocateUniquePublicId();
    const deviceUuid = randomUUID();
    const now = new Date().toISOString();
    const record: RegisteredDeviceRecord = {
      deviceUuid,
      publicDeviceId,
      ownerUserId,
      organizationId: dto.organizationId ?? null,
      deviceName: dto.deviceName.trim(),
      os: dto.os,
      osVersion: dto.osVersion,
      arch: dto.arch,
      appVersion: dto.appVersion,
      keyId: dto.keyId,
      keyVersion: 1,
      publicKeyB64: dto.publicKeyB64.trim(),
      keyFingerprintSha256: keyInfo.fingerprintHex,
      allowIncomingInteractive: true,
      defaultAllowControl: true,
      defaultAllowClipboard: true,
      defaultAllowFileTransfer: true,
      isRevoked: false,
      revokedAt: null,
      createdAt: now,
      lastSeenAt: now,
    };

    this.devicesByUuid.set(deviceUuid, record);
    this.uuidByPublicId.set(publicDeviceId, deviceUuid);
    await this.persistDeviceToSupabase(record, keyInfo.rawBytes, keyInfo.fingerprintHex);

    await this.audit.record({
      actorUserId: ownerUserId,
      actorDeviceId: deviceUuid,
      organizationId: record.organizationId,
      action: 'device.register',
      targetType: 'device',
      targetId: deviceUuid,
      outcome: 'success',
    });

    return record;
  }

  async listDevicesForUser(ownerUserId: string) {
    // Phase 5: organization devices are only listed for roles holding `devices.view`.
    const owned = [...this.devicesByUuid.values()].filter(
      (d) =>
        d.ownerUserId === ownerUserId ||
        this.organizations.hasPermission(ownerUserId, d.organizationId, 'devices.view'),
    );
    return Promise.all(
      owned.map(async (d) => {
        const p = d.isRevoked
          ? { state: 'offline' as DevicePresenceState, activeSessionCount: 0 }
          : await this.presence.getDevicePresence(d.deviceUuid);
        return {
          ...d,
          presenceState: p.state,
          activeSessionCount: p.activeSessionCount,
        };
      }),
    );
  }

  async lookupPublicStatus(
    callerKey: string,
    publicDeviceId: string,
  ): Promise<{ online: boolean; acceptsIncoming: boolean; presenceState: DevicePresenceState }> {
    await this.rateLimiter.consumeOrThrow(`devices:status:${callerKey}`, 15, 60);
    const cleanId = publicDeviceId.replace(/\s+/g, '');
    if (!/^[1-9][0-9]{8}$/.test(cleanId)) {
      throw new NotFoundException({ code: 'DEVICE_NOT_FOUND', message: 'Device unavailable.' });
    }
    const uuid = this.uuidByPublicId.get(cleanId);
    const device = uuid ? this.devicesByUuid.get(uuid) : undefined;
    if (!device || device.isRevoked) {
      throw new NotFoundException({ code: 'DEVICE_NOT_FOUND', message: 'Device unavailable.' });
    }
    const p = await this.presence.getDevicePresence(device.deviceUuid);
    return {
      online: p.state === 'online' || p.state === 'busy' || p.state === 'connecting',
      acceptsIncoming: device.allowIncomingInteractive && p.state === 'online',
      presenceState: p.state,
    };
  }

  async updateDevice(
    ownerUserId: string,
    deviceUuid: string,
    dto: UpdateDeviceDto,
  ): Promise<RegisteredDeviceRecord> {
    if (dto.allowUnattendedAccess === true) {
      throw new ForbiddenException({
        code: 'UNATTENDED_OUT_OF_SCOPE',
        message:
          'Unattended access cannot be toggled here. Use the dedicated opt-in /unattended-access flow.',
      });
    }
    const device = this.requireOwnedActiveDevice(ownerUserId, deviceUuid);
    if (dto.deviceName !== undefined) device.deviceName = dto.deviceName.trim();
    if (dto.allowIncomingInteractive !== undefined) {
      device.allowIncomingInteractive = dto.allowIncomingInteractive;
    }
    if (dto.defaultAllowControl !== undefined) device.defaultAllowControl = dto.defaultAllowControl;
    if (dto.defaultAllowClipboard !== undefined) {
      device.defaultAllowClipboard = dto.defaultAllowClipboard;
    }
    if (dto.defaultAllowFileTransfer !== undefined) {
      device.defaultAllowFileTransfer = dto.defaultAllowFileTransfer;
    }
    await this.audit.record({
      actorUserId: ownerUserId,
      actorDeviceId: deviceUuid,
      action: 'device.update',
      targetType: 'device',
      targetId: deviceUuid,
      outcome: 'success',
    });
    return device;
  }

  async rotateKey(
    ownerUserId: string,
    deviceUuid: string,
    dto: RotateDeviceKeyDto,
  ): Promise<RegisteredDeviceRecord> {
    const device = this.requireOwnedActiveDevice(ownerUserId, deviceUuid);

    let nextKey: ReturnType<typeof parseEd25519PublicKeyB64>;
    try {
      nextKey = parseEd25519PublicKeyB64(dto.newPublicKeyB64);
    } catch (err) {
      throw new BadRequestException({
        code: 'INVALID_PUBLIC_KEY',
        message: err instanceof Error ? err.message : 'Invalid Ed25519 public key.',
      });
    }

    // Verify proof-of-possession using the currently active key over the rotation payload
    const popCheck = verifyDevicePopSignature({
      publicKeyB64: device.publicKeyB64,
      deviceId: device.publicDeviceId,
      keyId: device.keyId,
      purpose: `rotate:${nextKey.fingerprintHex}`,
      timestampUnix: dto.timestampUnix,
      nonce: dto.nonce,
      signatureB64: dto.signatureB64,
    });
    if (!popCheck.valid) {
      throw new UnauthorizedException({
        code: 'INVALID_ROTATION_POP',
        message: popCheck.reason ?? 'Current device key PoP invalid for rotation.',
      });
    }
    const accepted = await this.replayGuard.acceptNonce(`rotate:${device.deviceUuid}`, dto.nonce);
    if (!accepted) {
      throw new UnauthorizedException({
        code: 'REPLAY_DETECTED',
        message: 'Key rotation nonce already consumed.',
      });
    }

    device.keyVersion += 1;
    device.keyId = dto.newKeyId;
    device.publicKeyB64 = dto.newPublicKeyB64.trim();
    device.keyFingerprintSha256 = nextKey.fingerprintHex;

    await this.audit.record({
      actorUserId: ownerUserId,
      actorDeviceId: device.deviceUuid,
      action: 'device.key.rotate',
      targetType: 'device',
      targetId: device.deviceUuid,
      outcome: 'success',
      details: { keyVersion: device.keyVersion },
    });
    return device;
  }

  async revokeDevice(ownerUserId: string, deviceUuid: string): Promise<RegisteredDeviceRecord> {
    const device = this.requireOwnedDeviceAnyStatus(ownerUserId, deviceUuid);
    if (device.isRevoked) {
      return device;
    }
    device.isRevoked = true;
    device.revokedAt = new Date().toISOString();
    device.allowIncomingInteractive = false;

    await this.presence.markOffline(device.deviceUuid);
    for (const hook of this.revocationHooks) {
      await hook(device.deviceUuid, 'device_revoked');
    }
    this.notifications.kickDeviceSocket(device.deviceUuid, 4003, 'device_revoked');

    try {
      await this.supabase
        ?.getAdminClient()
        .from('devices')
        .update({ is_revoked: true, revoked_at: device.revokedAt })
        .eq('id', device.deviceUuid);
    } catch {
      // Safe best-effort persistence
    }

    await this.audit.record({
      actorUserId: ownerUserId,
      actorDeviceId: device.deviceUuid,
      action: 'device.revoke',
      targetType: 'device',
      targetId: device.deviceUuid,
      outcome: 'success',
    });

    return device;
  }

  async verifyActiveDevicePop(params: {
    deviceIdentifier: string;
    purpose: string;
    timestampUnix: number;
    nonce: string;
    signatureB64: string;
    replayScope: string;
  }): Promise<RegisteredDeviceRecord> {
    const device = this.findByUuidOrPublicId(params.deviceIdentifier);
    if (!device) {
      throw new UnauthorizedException({
        code: 'UNKNOWN_DEVICE',
        message: 'Device identity is not registered.',
      });
    }
    if (device.isRevoked) {
      throw new ForbiddenException({
        code: 'DEVICE_REVOKED',
        message: 'Device identity has been revoked.',
      });
    }

    const popCheck = verifyDevicePopSignature({
      publicKeyB64: device.publicKeyB64,
      deviceId: device.publicDeviceId,
      keyId: device.keyId,
      purpose: params.purpose,
      timestampUnix: params.timestampUnix,
      nonce: params.nonce,
      signatureB64: params.signatureB64,
    });
    if (!popCheck.valid) {
      await this.audit.record({
        actorUserId: device.ownerUserId,
        actorDeviceId: device.deviceUuid,
        action: 'device.pop.verify',
        outcome: 'denied',
        details: { reason: popCheck.reason },
      });
      throw new UnauthorizedException({
        code: 'INVALID_DEVICE_SIGNATURE',
        message: popCheck.reason ?? 'Invalid device Ed25519 signature.',
      });
    }

    const fresh = await this.replayGuard.acceptNonce(
      `${params.replayScope}:${device.deviceUuid}`,
      params.nonce,
    );
    if (!fresh) {
      throw new UnauthorizedException({
        code: 'REPLAY_DETECTED',
        message: 'Proof-of-possession nonce replay detected.',
      });
    }

    device.lastSeenAt = new Date().toISOString();
    return device;
  }

  /** Raw org inventory. Callers MUST authorize (`devices.view`) before calling. */
  listDevicesInOrganization(organizationId: string): RegisteredDeviceRecord[] {
    return [...this.devicesByUuid.values()].filter((d) => d.organizationId === organizationId);
  }

  /**
   * Detach a device from its organization (ownership stays with the registering user).
   * Caller MUST hold `devices.manage` on the organization.
   */
  async detachFromOrganization(actorUserId: string, deviceUuid: string): Promise<void> {
    const device = this.devicesByUuid.get(deviceUuid);
    if (!device) {
      throw new NotFoundException({ code: 'DEVICE_NOT_FOUND', message: 'Device not found.' });
    }
    const organizationId = device.organizationId;
    device.organizationId = null;
    try {
      await this.supabase
        ?.getAdminClient()
        .from('devices')
        .update({ organization_id: null, device_group_id: null })
        .eq('id', deviceUuid);
    } catch {
      // Best-effort persistence
    }
    await this.audit.record({
      actorUserId,
      organizationId,
      action: 'device.org_detach',
      targetType: 'device',
      targetId: deviceUuid,
      outcome: 'success',
    });
  }

  findByUuidOrPublicId(identifier: string): RegisteredDeviceRecord | undefined {
    const clean = identifier.replace(/\s+/g, '');
    const byUuid = this.devicesByUuid.get(clean);
    if (byUuid) return byUuid;
    const mappedUuid = this.uuidByPublicId.get(clean);
    return mappedUuid ? this.devicesByUuid.get(mappedUuid) : undefined;
  }

  requireActiveDeviceByUuid(deviceUuid: string): RegisteredDeviceRecord {
    const d = this.devicesByUuid.get(deviceUuid);
    if (!d) {
      throw new NotFoundException({ code: 'DEVICE_NOT_FOUND', message: 'Device not found.' });
    }
    if (d.isRevoked) {
      throw new ForbiddenException({ code: 'DEVICE_REVOKED', message: 'Device is revoked.' });
    }
    return d;
  }

  requireOwnedActiveDevice(ownerUserId: string, deviceUuid: string): RegisteredDeviceRecord {
    const d = this.requireOwnedDeviceAnyStatus(ownerUserId, deviceUuid);
    if (d.isRevoked) {
      throw new ForbiddenException({ code: 'DEVICE_REVOKED', message: 'Device is revoked.' });
    }
    return d;
  }

  requireOwnedDeviceAnyStatus(ownerUserId: string, deviceUuid: string): RegisteredDeviceRecord {
    const d = this.devicesByUuid.get(deviceUuid);
    if (!d) {
      throw new NotFoundException({ code: 'DEVICE_NOT_FOUND', message: 'Device not found.' });
    }
    // Phase 5 hardening: non-owners need the explicit `devices.manage` org permission.
    // (Phase 3 allowed any org member, which would have let a read-only auditor revoke devices.)
    const orgManager = this.organizations.hasPermission(
      ownerUserId,
      d.organizationId,
      'devices.manage',
    );
    if (d.ownerUserId !== ownerUserId && !orgManager) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_DEVICE_ACCESS',
        message: 'Caller does not own this device.',
      });
    }
    return d;
  }

  private allocateUniquePublicId(): string {
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const candidate = String(randomInt(100_000_000, 1_000_000_000));
      if (!this.uuidByPublicId.has(candidate)) {
        return candidate;
      }
    }
    throw new BadRequestException('Unable to allocate unique 9-digit device ID.');
  }

  private async persistDeviceToSupabase(
    record: RegisteredDeviceRecord,
    rawPubKey: Buffer,
    fingerprintHex: string,
  ): Promise<void> {
    try {
      const admin = this.supabase?.getAdminClient();
      if (!admin) return;
      await admin.from('devices').insert({
        id: record.deviceUuid,
        public_device_id: record.publicDeviceId,
        owner_user_id: record.ownerUserId,
        organization_id: record.organizationId,
        device_name: record.deviceName,
        os: record.os,
        os_version: record.osVersion,
        arch: record.arch,
        app_version: record.appVersion,
        last_seen_at: record.lastSeenAt,
      });
      await admin.from('device_credentials').insert({
        id: randomUUID(),
        device_id: record.deviceUuid,
        algorithm: 'Ed25519',
        public_key_bytes: `\\x${rawPubKey.toString('hex')}`,
        key_fingerprint_sha256: `\\x${fingerprintHex}`,
        status: 'active',
        key_version: record.keyVersion,
      });
    } catch {
      // Non-fatal in unit tests or before SQL migrations are applied
    }
  }
}
