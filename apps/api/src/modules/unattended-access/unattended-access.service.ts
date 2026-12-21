import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { RateLimiterService } from '../../common/security/rate-limiter.service';
import { AuditService } from '../audit/audit.service';
import { DeviceGroupsService } from '../device-groups/device-groups.service';
import { DevicesService, type RegisteredDeviceRecord } from '../devices/devices.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrganizationsService, type OrgActor } from '../organizations/organizations.service';
import { SessionsService, type SessionPermissions } from '../sessions/sessions.service';
import type {
  EnableUnattendedDto,
  HostEmergencyRevokeDto,
  RedeemUnattendedTokenDto,
  RegisterTrustedDeviceDto,
  RequestUnattendedTokenDto,
  RotateUnattendedCredentialDto,
  TimeWindowDto,
} from './unattended-access.dto';

export interface UnattendedTimeWindow {
  daysOfWeek: number[];
  startMinuteUtc: number;
  endMinuteUtc: number;
}

interface UnattendedConfigRecord {
  hostDeviceUuid: string;
  enabled: boolean;
  enabledBy: string;
  credentialHash: string;
  credentialVersion: number;
  requireMfa: boolean;
  allowedPermissions: SessionPermissions;
  allowedUserIds: Set<string>;
  allowedTeamIds: Set<string>;
  timeWindows: UnattendedTimeWindow[];
  failedAttempts: number;
  lockedUntil: number | null;
  enabledAt: string;
  disabledAt: string | null;
  updatedAt: string;
}

export interface SanitizedUnattendedConfig {
  hostDeviceUuid: string;
  enabled: boolean;
  credentialVersion: number;
  requireMfa: boolean;
  allowedPermissions: SessionPermissions;
  allowedUserIds: string[];
  allowedTeamIds: string[];
  timeWindows: UnattendedTimeWindow[];
  isLocked: boolean;
  enabledAt: string;
  disabledAt: string | null;
  updatedAt: string;
}

export interface TrustedDeviceRecord {
  id: string;
  hostDeviceUuid: string;
  viewerDeviceUuid: string;
  viewerKeyVersion: number;
  grantedByUserId: string;
  scopes: SessionPermissions;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface PendingTokenRecord {
  tokenHashHex: string;
  hostDeviceUuid: string;
  viewerDeviceUuid: string;
  actorUserId: string;
  actorEmail?: string;
  credentialVersion: number;
  effectivePermissions: SessionPermissions;
  expiresAt: number;
  usedAt: number | null;
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LEN = 64;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const SINGLE_USE_TOKEN_TTL_MS = 60 * 1000;

@Injectable()
export class UnattendedAccessService {
  private readonly configs = new Map<string, UnattendedConfigRecord>();
  private readonly trustedDevices = new Map<string, TrustedDeviceRecord>();
  private readonly tokensByHash = new Map<string, PendingTokenRecord>();

  constructor(
    @Inject(DevicesService) private readonly devices: DevicesService,
    @Inject(OrganizationsService) private readonly orgs: OrganizationsService,
    @Inject(DeviceGroupsService) private readonly deviceGroups: DeviceGroupsService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(RateLimiterService) private readonly rateLimiter: RateLimiterService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ setup

  async enableUnattendedAccess(
    actor: OrgActor,
    hostDeviceUuid: string,
    dto: EnableUnattendedDto,
  ): Promise<SanitizedUnattendedConfig> {
    const host = this.requireHostManager(actor, hostDeviceUuid);
    if (dto.securityWarningAcknowledged !== true) {
      throw new BadRequestException({
        code: 'SECURITY_WARNING_REQUIRED',
        message: 'Explicit acknowledgement of the unattended access security warning is required.',
      });
    }

    assertStrongCredential(dto.credential);
    const timeWindows = validateTimeWindows(dto.timeWindows ?? []);

    const orgMfa = host.organizationId ? this.orgs.isMfaEnforced(host.organizationId) : false;
    const requireMfa = orgMfa ? true : (dto.requireMfa ?? true);
    if (requireMfa && !actor.mfaEnabled) {
      throw new ForbiddenException({
        code: 'MFA_REQUIRED',
        message: 'Multi-factor authentication must be enabled to configure unattended access.',
      });
    }

    const allowedTeamIds = new Set<string>(dto.allowedTeamIds ?? []);
    for (const teamId of allowedTeamIds) {
      if (
        !host.organizationId ||
        this.orgs.getTeam(teamId)?.organizationId !== host.organizationId
      ) {
        throw new ForbiddenException({
          code: 'CROSS_TENANT_TEAM',
          message: 'Authorized team does not belong to the device organization.',
        });
      }
    }

    const allowedUserIds = new Set<string>(dto.allowedUserIds ?? []);
    if (allowedUserIds.size === 0 && allowedTeamIds.size === 0) {
      allowedUserIds.add(host.ownerUserId);
    } else if (host.organizationId) {
      for (const userId of allowedUserIds) {
        if (
          userId !== host.ownerUserId &&
          !this.orgs.isUserInOrganization(userId, host.organizationId)
        ) {
          throw new ForbiddenException({
            code: 'CROSS_TENANT_PRINCIPAL',
            message: 'Authorized user does not belong to the device organization.',
          });
        }
      }
    }

    const prev = this.configs.get(hostDeviceUuid);
    const now = new Date().toISOString();
    const record: UnattendedConfigRecord = {
      hostDeviceUuid,
      enabled: true,
      enabledBy: actor.id,
      credentialHash: hashScryptCredential(dto.credential),
      credentialVersion: (prev?.credentialVersion ?? 0) + 1,
      requireMfa,
      allowedPermissions: {
        view: true,
        control: Boolean(dto.allowControl),
        clipboard: Boolean(dto.allowClipboard),
        fileTransfer: Boolean(dto.allowFileTransfer),
        multiMonitor: Boolean(dto.allowMultiMonitor),
      },
      allowedUserIds,
      allowedTeamIds,
      timeWindows,
      failedAttempts: 0,
      lockedUntil: null,
      enabledAt: now,
      disabledAt: null,
      updatedAt: now,
    };
    this.configs.set(hostDeviceUuid, record);
    this.invalidatePendingTokensForHost(hostDeviceUuid);

    await this.audit.record({
      actorUserId: actor.id,
      actorDeviceId: hostDeviceUuid,
      organizationId: host.organizationId,
      action: 'unattended.enable',
      targetType: 'device',
      targetId: hostDeviceUuid,
      outcome: 'success',
      details: {
        requireMfa,
        credentialVersion: record.credentialVersion,
        allowedPermissions: record.allowedPermissions,
        timeWindowCount: timeWindows.length,
      },
    });

    return sanitizeConfig(record);
  }

  async disableUnattendedAccess(
    actor: OrgActor,
    hostDeviceUuid: string,
  ): Promise<{ disabled: true; hostDeviceUuid: string }> {
    const host = this.requireHostManager(actor, hostDeviceUuid);
    const config = this.configs.get(hostDeviceUuid);
    const now = new Date().toISOString();
    if (config) {
      config.enabled = false;
      config.disabledAt = now;
      config.updatedAt = now;
    }
    this.invalidatePendingTokensForHost(hostDeviceUuid);
    await this.sessions.terminateAllForDevice(hostDeviceUuid, 'unattended_disabled');

    await this.audit.record({
      actorUserId: actor.id,
      actorDeviceId: hostDeviceUuid,
      organizationId: host.organizationId,
      action: 'unattended.disable',
      targetType: 'device',
      targetId: hostDeviceUuid,
      outcome: 'success',
    });

    return { disabled: true, hostDeviceUuid };
  }

  async rotateCredential(
    actor: OrgActor,
    hostDeviceUuid: string,
    dto: RotateUnattendedCredentialDto,
  ): Promise<SanitizedUnattendedConfig> {
    const host = this.requireHostManager(actor, hostDeviceUuid);
    const config = this.configs.get(hostDeviceUuid);
    if (!config) {
      throw new ForbiddenException({
        code: 'UNATTENDED_NOT_CONFIGURED',
        message: 'Unattended access has not been configured for this device.',
      });
    }
    if ((config.requireMfa || this.orgs.isMfaEnforced(host.organizationId)) && !actor.mfaEnabled) {
      throw new ForbiddenException({
        code: 'MFA_REQUIRED',
        message: 'Multi-factor authentication is required to rotate unattended credentials.',
      });
    }
    assertStrongCredential(dto.newCredential);

    config.credentialHash = hashScryptCredential(dto.newCredential);
    config.credentialVersion += 1;
    config.failedAttempts = 0;
    config.lockedUntil = null;
    config.updatedAt = new Date().toISOString();
    this.invalidatePendingTokensForHost(hostDeviceUuid);

    await this.audit.record({
      actorUserId: actor.id,
      actorDeviceId: hostDeviceUuid,
      organizationId: host.organizationId,
      action: 'unattended.credential_rotate',
      targetType: 'device',
      targetId: hostDeviceUuid,
      outcome: 'success',
      details: { credentialVersion: config.credentialVersion },
    });

    return sanitizeConfig(config);
  }

  listEnabledDevices(actor: OrgActor): SanitizedUnattendedConfig[] {
    const out: SanitizedUnattendedConfig[] = [];
    for (const config of this.configs.values()) {
      if (!config.enabled) continue;
      const host = this.devices.findByUuidOrPublicId(config.hostDeviceUuid);
      if (!host || host.isRevoked) continue;
      const visible =
        host.ownerUserId === actor.id ||
        this.orgs.hasPermission(actor.id, host.organizationId, 'devices.view');
      if (visible) {
        out.push(sanitizeConfig(config));
      }
    }
    return out;
  }

  // --------------------------------------------------------- trusted devices

  async registerTrustedDevice(
    actor: OrgActor,
    hostDeviceUuid: string,
    dto: RegisterTrustedDeviceDto,
  ): Promise<TrustedDeviceRecord> {
    const host = this.requireHostManager(actor, hostDeviceUuid);
    if (dto.viewerDeviceUuid === hostDeviceUuid) {
      throw new BadRequestException({
        code: 'SELF_TRUST_NOT_ALLOWED',
        message: 'A device cannot register itself as a remote trusted viewer.',
      });
    }

    if (dto.expiresAt) {
      const exp = Date.parse(dto.expiresAt);
      if (!Number.isFinite(exp) || exp <= Date.now()) {
        throw new BadRequestException({
          code: 'INVALID_EXPIRY',
          message: 'Trusted device expiration must be a valid future ISO timestamp.',
        });
      }
    }

    const viewer = await this.devices.verifyActiveDevicePop({
      deviceIdentifier: dto.viewerDeviceUuid,
      purpose: 'trusted_device_bind',
      timestampUnix: dto.timestampUnix,
      nonce: dto.nonce,
      signatureB64: dto.signatureB64,
      replayScope: 'unattended_trust',
    });

    if (viewer.deviceUuid === host.deviceUuid) {
      throw new BadRequestException({
        code: 'SELF_TRUST_NOT_ALLOWED',
        message: 'A device cannot register itself as a remote trusted viewer.',
      });
    }

    const trust: TrustedDeviceRecord = {
      id: randomUUID(),
      hostDeviceUuid: host.deviceUuid,
      viewerDeviceUuid: viewer.deviceUuid,
      viewerKeyVersion: viewer.keyVersion,
      grantedByUserId: actor.id,
      scopes: {
        view: true,
        control: Boolean(dto.allowControl),
        clipboard: Boolean(dto.allowClipboard),
        fileTransfer: Boolean(dto.allowFileTransfer),
        multiMonitor: Boolean(dto.allowMultiMonitor),
      },
      expiresAt: dto.expiresAt ?? null,
      revokedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.trustedDevices.set(trustKey(host.deviceUuid, viewer.deviceUuid), trust);

    await this.audit.record({
      actorUserId: actor.id,
      actorDeviceId: host.deviceUuid,
      organizationId: host.organizationId,
      action: 'unattended.trusted_device.add',
      targetType: 'device',
      targetId: viewer.deviceUuid,
      outcome: 'success',
      details: { viewerKeyVersion: viewer.keyVersion, expiresAt: trust.expiresAt },
    });

    return { ...trust };
  }

  async revokeTrustedDevice(
    actor: OrgActor,
    hostDeviceUuid: string,
    viewerDeviceUuid: string,
  ): Promise<{ revoked: true; hostDeviceUuid: string; viewerDeviceUuid: string }> {
    const host = this.requireHostManager(actor, hostDeviceUuid);
    const key = trustKey(host.deviceUuid, viewerDeviceUuid);
    const trust = this.trustedDevices.get(key);
    if (trust && !trust.revokedAt) {
      trust.revokedAt = new Date().toISOString();
    }
    this.invalidatePendingTokensForPair(host.deviceUuid, viewerDeviceUuid);
    await this.sessions.terminateSessionsBetweenDevices(
      host.deviceUuid,
      viewerDeviceUuid,
      'trusted_device_revoked',
    );

    await this.audit.record({
      actorUserId: actor.id,
      actorDeviceId: host.deviceUuid,
      organizationId: host.organizationId,
      action: 'unattended.trusted_device.revoke',
      targetType: 'device',
      targetId: viewerDeviceUuid,
      outcome: 'success',
    });

    return { revoked: true, hostDeviceUuid: host.deviceUuid, viewerDeviceUuid };
  }

  listTrustedDevices(actor: OrgActor, hostDeviceUuid: string): TrustedDeviceRecord[] {
    const host = this.devices.requireActiveDeviceByUuid(hostDeviceUuid);
    const allowed =
      host.ownerUserId === actor.id ||
      this.orgs.hasPermission(actor.id, host.organizationId, 'devices.view');
    if (!allowed) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_DEVICE_ACCESS',
        message: 'Not authorized to inspect trusted devices for this host.',
      });
    }
    return [...this.trustedDevices.values()]
      .filter((t) => t.hostDeviceUuid === host.deviceUuid)
      .map((t) => ({ ...t }));
  }

  // ------------------------------------------------ authorization & session

  async requestAuthorizationToken(
    actor: OrgActor,
    hostDeviceUuid: string,
    dto: RequestUnattendedTokenDto,
    now: Date = new Date(),
  ): Promise<{
    authorizationToken: string;
    expiresAt: string;
    effectivePermissions: SessionPermissions;
  }> {
    await this.rateLimiter.consumeOrThrow(`unattended:req:${actor.id}:${hostDeviceUuid}`, 10, 60);

    const host = this.devices.requireActiveDeviceByUuid(hostDeviceUuid);
    const config = this.configs.get(host.deviceUuid);
    if (!config || !config.enabled) {
      throw new ForbiddenException({
        code: 'UNATTENDED_DISABLED',
        message: 'Unattended access is not enabled on the target device.',
      });
    }

    const nowMs = now.getTime();
    if (config.lockedUntil && config.lockedUntil > nowMs) {
      await this.audit.record({
        actorUserId: actor.id,
        actorDeviceId: dto.viewerDeviceUuid,
        organizationId: host.organizationId,
        action: 'unattended.token_request',
        targetType: 'device',
        targetId: host.deviceUuid,
        outcome: 'denied',
        details: { reason: 'UNATTENDED_LOCKED' },
      });
      throw new HttpException(
        {
          code: 'UNATTENDED_LOCKED',
          message: 'Unattended access is temporarily locked due to repeated failed attempts.',
          lockedUntil: new Date(config.lockedUntil).toISOString(),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if ((config.requireMfa || this.orgs.isMfaEnforced(host.organizationId)) && !actor.mfaEnabled) {
      throw new ForbiddenException({
        code: 'MFA_REQUIRED',
        message: 'Multi-factor authentication is required for unattended access.',
      });
    }

    const viewer = await this.devices.verifyActiveDevicePop({
      deviceIdentifier: dto.viewerDeviceUuid,
      purpose: 'unattended_auth',
      timestampUnix: dto.timestampUnix,
      nonce: dto.nonce,
      signatureB64: dto.signatureB64,
      replayScope: 'unattended_auth',
    });

    const canUseViewer =
      viewer.ownerUserId === actor.id ||
      (Boolean(viewer.organizationId) &&
        (this.orgs.hasPermission(actor.id, viewer.organizationId, 'sessions.initiate_any') ||
          (this.orgs.hasPermission(actor.id, viewer.organizationId, 'sessions.initiate_assigned') &&
            this.deviceGroups.isUserAssignedToDevice(actor.id, host.deviceUuid))));
    if (!canUseViewer) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_VIEWER_DEVICE',
        message: 'Caller is not authorized to initiate unattended access from this device.',
      });
    }

    const trust = this.trustedDevices.get(trustKey(host.deviceUuid, viewer.deviceUuid));
    if (!trust || trust.revokedAt) {
      throw new ForbiddenException({
        code: 'UNTRUSTED_DEVICE',
        message: 'Viewer device is not registered or has been revoked as a trusted device.',
      });
    }
    if (trust.expiresAt && Date.parse(trust.expiresAt) <= nowMs) {
      throw new ForbiddenException({
        code: 'TRUSTED_DEVICE_EXPIRED',
        message: 'Trusted device authorization has expired.',
      });
    }
    if (trust.viewerKeyVersion !== viewer.keyVersion) {
      throw new ForbiddenException({
        code: 'TRUSTED_DEVICE_KEY_ROTATED',
        message: 'Viewer device key rotated after trust grant; re-authorization is required.',
      });
    }

    const isPrincipalAuthorized =
      actor.id === host.ownerUserId ||
      config.allowedUserIds.has(actor.id) ||
      this.orgs.getUserTeamIds(actor.id).some((teamId) => config.allowedTeamIds.has(teamId));
    if (!isPrincipalAuthorized) {
      throw new ForbiddenException({
        code: 'PRINCIPAL_NOT_AUTHORIZED',
        message: 'Account is not authorized for unattended access to this device.',
      });
    }

    if (config.timeWindows.length > 0 && !isWithinUtcWindow(now, config.timeWindows)) {
      throw new ForbiddenException({
        code: 'OUTSIDE_ALLOWED_TIME_WINDOW',
        message: 'Unattended access is outside configured UTC time windows.',
      });
    }

    const credentialValid = verifyScryptCredential(dto.credential, config.credentialHash);
    if (!credentialValid) {
      config.failedAttempts += 1;
      if (config.failedAttempts >= MAX_FAILED_ATTEMPTS) {
        config.lockedUntil = nowMs + LOCKOUT_DURATION_MS;
      }
      await this.audit.record({
        actorUserId: actor.id,
        actorDeviceId: viewer.deviceUuid,
        organizationId: host.organizationId,
        action: 'unattended.token_request',
        targetType: 'device',
        targetId: host.deviceUuid,
        outcome: 'denied',
        details: { reason: 'INVALID_UNATTENDED_CREDENTIAL', failedAttempts: config.failedAttempts },
      });
      throw new UnauthorizedException({
        code: 'INVALID_UNATTENDED_CREDENTIAL',
        message: 'Invalid unattended access credential.',
      });
    }

    config.failedAttempts = 0;
    config.lockedUntil = null;

    const effectivePermissions = intersectPermissions(config.allowedPermissions, trust.scopes, dto);
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHashHex = sha256Hex(rawToken);
    const expiresAtMs = nowMs + SINGLE_USE_TOKEN_TTL_MS;

    this.tokensByHash.set(tokenHashHex, {
      tokenHashHex,
      hostDeviceUuid: host.deviceUuid,
      viewerDeviceUuid: viewer.deviceUuid,
      actorUserId: actor.id,
      actorEmail: actor.email,
      credentialVersion: config.credentialVersion,
      effectivePermissions,
      expiresAt: expiresAtMs,
      usedAt: null,
    });

    await this.audit.record({
      actorUserId: actor.id,
      actorDeviceId: viewer.deviceUuid,
      organizationId: host.organizationId,
      action: 'unattended.token_issued',
      targetType: 'device',
      targetId: host.deviceUuid,
      outcome: 'success',
      details: { effectivePermissions },
    });

    return {
      authorizationToken: rawToken,
      expiresAt: new Date(expiresAtMs).toISOString(),
      effectivePermissions,
    };
  }

  async redeemAuthorizationToken(actor: OrgActor, dto: RedeemUnattendedTokenDto) {
    const tokenHashHex = sha256Hex(dto.authorizationToken);
    const record = this.tokensByHash.get(tokenHashHex);
    if (!record || !constantTimeHexEqual(record.tokenHashHex, tokenHashHex)) {
      throw new UnauthorizedException({
        code: 'INVALID_AUTHORIZATION_TOKEN',
        message: 'Unattended authorization token is invalid.',
      });
    }
    if (record.usedAt !== null) {
      throw new UnauthorizedException({
        code: 'AUTHORIZATION_TOKEN_REPLAYED',
        message: 'Unattended authorization token has already been redeemed.',
      });
    }
    const nowMs = Date.now();
    if (record.expiresAt <= nowMs) {
      throw new UnauthorizedException({
        code: 'AUTHORIZATION_TOKEN_EXPIRED',
        message: 'Unattended authorization token has expired.',
      });
    }
    if (record.actorUserId !== actor.id) {
      throw new ForbiddenException({
        code: 'TOKEN_PRINCIPAL_MISMATCH',
        message: 'Unattended authorization token belongs to another user.',
      });
    }

    const host = this.devices.requireActiveDeviceByUuid(record.hostDeviceUuid);
    const viewer = this.devices.requireActiveDeviceByUuid(record.viewerDeviceUuid);
    const config = this.configs.get(host.deviceUuid);
    if (!config || !config.enabled || config.credentialVersion !== record.credentialVersion) {
      throw new ForbiddenException({
        code: 'UNATTENDED_POLICY_CHANGED',
        message: 'Unattended access policy was disabled or rotated before redemption.',
      });
    }
    const trust = this.trustedDevices.get(trustKey(host.deviceUuid, viewer.deviceUuid));
    if (
      !trust ||
      trust.revokedAt ||
      (trust.expiresAt && Date.parse(trust.expiresAt) <= nowMs) ||
      trust.viewerKeyVersion !== viewer.keyVersion
    ) {
      throw new ForbiddenException({
        code: 'TRUSTED_DEVICE_INVALID',
        message: 'Trusted device binding is no longer valid.',
      });
    }

    // Consume single-use token atomically before any async session side effects
    record.usedAt = nowMs;

    const created = await this.sessions.createAuthorizedSession({
      connectionRequestId: null,
      hostDeviceUuid: host.deviceUuid,
      viewerDeviceUuid: viewer.deviceUuid,
      grantedPermissions: record.effectivePermissions,
    });

    this.notifications.pushToDevice(
      host.deviceUuid,
      'unattended.session_started',
      {
        sessionId: created.session.id,
        connectedAccountId: actor.id,
        connectedAccountEmail: record.actorEmail ?? null,
        viewerDeviceUuid: viewer.deviceUuid,
        viewerPublicDeviceId: viewer.publicDeviceId,
        viewerDeviceName: viewer.deviceName,
        permissions: record.effectivePermissions,
        controls: { disconnectImmediate: true, revokeAccessImmediate: true },
      },
      created.session.id,
    );

    await this.audit.record({
      actorUserId: actor.id,
      actorDeviceId: viewer.deviceUuid,
      organizationId: host.organizationId,
      action: 'unattended.session_start',
      targetType: 'session',
      targetId: created.session.id,
      outcome: 'success',
      details: {
        hostDeviceUuid: host.deviceUuid,
        effectivePermissions: record.effectivePermissions,
      },
    });

    return created;
  }

  async hostEmergencyRevoke(
    actor: OrgActor,
    hostDeviceUuid: string,
    opts: HostEmergencyRevokeDto,
  ): Promise<{ revoked: true; hostDeviceUuid: string }> {
    const host = this.requireHostManager(actor, hostDeviceUuid);
    await this.sessions.terminateAllForDevice(host.deviceUuid, 'host_unattended_revoked');

    if (opts.revokeViewerDeviceUuid) {
      const trust = this.trustedDevices.get(trustKey(host.deviceUuid, opts.revokeViewerDeviceUuid));
      if (trust && !trust.revokedAt) {
        trust.revokedAt = new Date().toISOString();
      }
      this.invalidatePendingTokensForPair(host.deviceUuid, opts.revokeViewerDeviceUuid);
    }

    if (opts.disableUnattended) {
      const config = this.configs.get(host.deviceUuid);
      if (config) {
        config.enabled = false;
        config.disabledAt = new Date().toISOString();
        config.updatedAt = config.disabledAt;
      }
      this.invalidatePendingTokensForHost(host.deviceUuid);
    }

    this.notifications.pushToDevice(host.deviceUuid, 'unattended.access_revoked', {
      hostDeviceUuid: host.deviceUuid,
      disableUnattended: Boolean(opts.disableUnattended),
      revokedViewerDeviceUuid: opts.revokeViewerDeviceUuid ?? null,
    });

    await this.audit.record({
      actorUserId: actor.id,
      actorDeviceId: host.deviceUuid,
      organizationId: host.organizationId,
      action: 'unattended.host_emergency_revoke',
      targetType: 'device',
      targetId: host.deviceUuid,
      outcome: 'success',
      details: {
        disableUnattended: Boolean(opts.disableUnattended),
        revokedViewerDeviceUuid: opts.revokeViewerDeviceUuid ?? null,
      },
    });

    return { revoked: true, hostDeviceUuid: host.deviceUuid };
  }

  // ---------------------------------------------------------------- helpers

  private requireHostManager(actor: OrgActor, hostDeviceUuid: string): RegisteredDeviceRecord {
    const host = this.devices.requireActiveDeviceByUuid(hostDeviceUuid);
    if (host.ownerUserId === actor.id) {
      if (
        host.organizationId &&
        this.orgs.isMfaEnforced(host.organizationId) &&
        !actor.mfaEnabled
      ) {
        throw new ForbiddenException({
          code: 'ORG_MFA_REQUIRED',
          message: 'This organization requires multi-factor authentication.',
        });
      }
      return host;
    }
    if (host.organizationId) {
      this.orgs.assertPermission(actor, host.organizationId, 'unattended.manage');
      return host;
    }
    throw new ForbiddenException({
      code: 'FORBIDDEN_DEVICE_ACCESS',
      message: 'Caller is not authorized to manage unattended access on this device.',
    });
  }

  private invalidatePendingTokensForHost(hostDeviceUuid: string): void {
    for (const [hash, tok] of this.tokensByHash.entries()) {
      if (tok.hostDeviceUuid === hostDeviceUuid && tok.usedAt === null) {
        this.tokensByHash.delete(hash);
      }
    }
  }

  private invalidatePendingTokensForPair(hostDeviceUuid: string, viewerDeviceUuid: string): void {
    for (const [hash, tok] of this.tokensByHash.entries()) {
      if (
        tok.hostDeviceUuid === hostDeviceUuid &&
        tok.viewerDeviceUuid === viewerDeviceUuid &&
        tok.usedAt === null
      ) {
        this.tokensByHash.delete(hash);
      }
    }
  }
}

function trustKey(hostDeviceUuid: string, viewerDeviceUuid: string): string {
  return `${hostDeviceUuid}:${viewerDeviceUuid}`;
}

function assertStrongCredential(credential: string): void {
  const valid =
    credential.length >= 12 &&
    credential.length <= 128 &&
    /[A-Z]/.test(credential) &&
    /[a-z]/.test(credential) &&
    /[0-9]/.test(credential) &&
    /[^A-Za-z0-9]/.test(credential);
  if (!valid) {
    throw new BadRequestException({
      code: 'WEAK_UNATTENDED_CREDENTIAL',
      message:
        'Unattended credential must be 12-128 characters with uppercase, lowercase, digit and special character.',
    });
  }
}

function validateTimeWindows(windows: TimeWindowDto[]): UnattendedTimeWindow[] {
  return windows.map((w) => {
    if (
      !Array.isArray(w.daysOfWeek) ||
      w.daysOfWeek.length === 0 ||
      w.daysOfWeek.some((d) => !Number.isInteger(d) || d < 0 || d > 6) ||
      !Number.isInteger(w.startMinuteUtc) ||
      !Number.isInteger(w.endMinuteUtc) ||
      w.startMinuteUtc < 0 ||
      w.startMinuteUtc >= w.endMinuteUtc ||
      w.endMinuteUtc > 1440
    ) {
      throw new BadRequestException({
        code: 'INVALID_TIME_WINDOW',
        message: 'Invalid UTC time window definition.',
      });
    }
    return {
      daysOfWeek: [...new Set(w.daysOfWeek)],
      startMinuteUtc: w.startMinuteUtc,
      endMinuteUtc: w.endMinuteUtc,
    };
  });
}

function isWithinUtcWindow(now: Date, windows: UnattendedTimeWindow[]): boolean {
  const day = now.getUTCDay();
  const minute = now.getUTCHours() * 60 + now.getUTCMinutes();
  return windows.some(
    (w) => w.daysOfWeek.includes(day) && minute >= w.startMinuteUtc && minute < w.endMinuteUtc,
  );
}

function hashScryptCredential(credential: string): string {
  const salt = randomBytes(16);
  const derived = scryptSync(credential, salt, SCRYPT_KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

function verifyScryptCredential(credential: string, encoded: string): boolean {
  const parts = encoded.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4]!, 'base64');
  const expected = Buffer.from(parts[5]!, 'base64');
  if (!N || !r || !p || salt.length === 0 || expected.length === 0) return false;
  const actual = scryptSync(credential, salt, expected.length, { N, r, p });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function constantTimeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

function intersectPermissions(
  policy: SessionPermissions,
  trust: SessionPermissions,
  requested: RequestUnattendedTokenDto,
): SessionPermissions {
  return {
    view: policy.view && trust.view,
    control: policy.control && trust.control && (requested.allowControl ?? true),
    clipboard: policy.clipboard && trust.clipboard && (requested.allowClipboard ?? true),
    fileTransfer:
      policy.fileTransfer && trust.fileTransfer && (requested.allowFileTransfer ?? true),
    multiMonitor:
      policy.multiMonitor && trust.multiMonitor && (requested.allowMultiMonitor ?? true),
  };
}

function sanitizeConfig(record: UnattendedConfigRecord): SanitizedUnattendedConfig {
  return {
    hostDeviceUuid: record.hostDeviceUuid,
    enabled: record.enabled,
    credentialVersion: record.credentialVersion,
    requireMfa: record.requireMfa,
    allowedPermissions: { ...record.allowedPermissions },
    allowedUserIds: [...record.allowedUserIds],
    allowedTeamIds: [...record.allowedTeamIds],
    timeWindows: record.timeWindows.map((w) => ({ ...w, daysOfWeek: [...w.daysOfWeek] })),
    isLocked: Boolean(record.lockedUntil && record.lockedUntil > Date.now()),
    enabledAt: record.enabledAt,
    disabledAt: record.disabledAt,
    updatedAt: record.updatedAt,
  };
}
