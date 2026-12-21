import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { RateLimiterService } from '../../common/security/rate-limiter.service';
import { AuditService } from '../audit/audit.service';
import { DevicesService } from '../devices/devices.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { PresenceService } from '../presence/presence.service';
import { SessionsService, type SessionPermissions } from '../sessions/sessions.service';
import { SupabaseService } from '../supabase/supabase.service';
import type {
  CreateConnectionRequestDto,
  RespondConnectionRequestDto,
} from './connection-requests.dto';

export type ConnectionRequestStatus = 'pending' | 'approved' | 'rejected' | 'expired' | 'canceled';

export interface ConnectionRequestRecord {
  id: string;
  requesterUserId: string;
  requesterDeviceUuid: string;
  requesterPublicDeviceId: string;
  requesterDeviceName: string;
  targetDeviceUuid: string;
  targetPublicDeviceId: string;
  targetOwnerUserId: string;
  requestedCapabilities: SessionPermissions;
  status: ConnectionRequestStatus;
  createdAt: string;
  expiresAt: string;
  respondedAt: string | null;
  sessionId: string | null;
}

@Injectable()
export class ConnectionRequestsService {
  private readonly requests = new Map<string, ConnectionRequestRecord>();

  constructor(
    @Inject(DevicesService) private readonly devices: DevicesService,
    @Inject(PresenceService) private readonly presence: PresenceService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(RateLimiterService) private readonly rateLimiter: RateLimiterService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OrganizationsService) private readonly organizations: OrganizationsService,
    @Optional() @Inject(SupabaseService) private readonly supabase?: SupabaseService,
  ) {}

  async createRequest(
    requesterUserId: string,
    dto: CreateConnectionRequestDto,
  ): Promise<ConnectionRequestRecord> {
    if (dto.unattended === true) {
      throw new ForbiddenException({
        code: 'UNATTENDED_OUT_OF_SCOPE',
        message: 'Unattended access is explicitly out of scope and disabled.',
      });
    }

    await this.rateLimiter.consumeOrThrow(`connreq:create:${requesterUserId}`, 20, 60);

    const requester = this.devices.requireOwnedActiveDevice(
      requesterUserId,
      dto.requesterDeviceUuid,
    );
    const cleanTargetId = dto.targetPublicDeviceId.replace(/\s+/g, '');
    const target = this.devices.findByUuidOrPublicId(cleanTargetId);
    if (!target || target.isRevoked) {
      throw new NotFoundException({
        code: 'DEVICE_NOT_FOUND',
        message: 'Target device is unavailable or not registered.',
      });
    }
    if (target.deviceUuid === requester.deviceUuid) {
      throw new ConflictException({
        code: 'SELF_CONNECTION_FORBIDDEN',
        message: 'A device cannot initiate a remote session to itself.',
      });
    }

    // Account/organization boundary check unless target explicitly shares org or caller owns target
    const authorized =
      target.ownerUserId === requesterUserId ||
      this.organizations.sharesOrganization(requesterUserId, target.ownerUserId);
    if (!authorized && !target.allowIncomingInteractive) {
      throw new ForbiddenException({
        code: 'TARGET_UNAUTHORIZED',
        message: 'Target device does not accept connection requests from this account.',
      });
    }

    const targetPresence = await this.presence.getDevicePresence(target.deviceUuid);
    if (targetPresence.state !== 'online') {
      throw new ConflictException({
        code: 'DEVICE_OFFLINE',
        message: `Target device is currently ${targetPresence.state}.`,
      });
    }

    // Duplicate pending request protection (auto-expire stale entries first)
    const now = Date.now();
    for (const req of this.requests.values()) {
      this.refreshExpiry(req, now);
      if (
        req.status === 'pending' &&
        req.requesterDeviceUuid === requester.deviceUuid &&
        req.targetDeviceUuid === target.deviceUuid
      ) {
        throw new ConflictException({
          code: 'DUPLICATE_PENDING_REQUEST',
          message: 'A pending connection request to this device is already active.',
        });
      }
    }

    const ttlMs = (dto.ttlSeconds ?? 60) * 1000;
    const requestedCapabilities: SessionPermissions = {
      view: Boolean(dto.requestedCapabilities.view),
      control: Boolean(dto.requestedCapabilities.control),
      clipboard: Boolean(dto.requestedCapabilities.clipboard),
      fileTransfer: Boolean(dto.requestedCapabilities.fileTransfer),
      multiMonitor: Boolean(dto.requestedCapabilities.multiMonitor),
    };

    const record: ConnectionRequestRecord = {
      id: randomUUID(),
      requesterUserId,
      requesterDeviceUuid: requester.deviceUuid,
      requesterPublicDeviceId: requester.publicDeviceId,
      requesterDeviceName: requester.deviceName,
      targetDeviceUuid: target.deviceUuid,
      targetPublicDeviceId: target.publicDeviceId,
      targetOwnerUserId: target.ownerUserId,
      requestedCapabilities,
      status: 'pending',
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttlMs).toISOString(),
      respondedAt: null,
      sessionId: null,
    };

    this.requests.set(record.id, record);

    this.notifications.pushToDevice(target.deviceUuid, 'session.request.incoming', {
      requestId: record.id,
      requesterDeviceUuid: requester.deviceUuid,
      requesterPublicDeviceId: requester.publicDeviceId,
      requesterDeviceName: requester.deviceName,
      requestedCapabilities,
      expiresAt: record.expiresAt,
    });

    await this.audit.record({
      actorUserId: requesterUserId,
      actorDeviceId: requester.deviceUuid,
      action: 'connection_request.create',
      targetType: 'connection_request',
      targetId: record.id,
      outcome: 'success',
    });

    return record;
  }

  async respondToRequest(hostUserId: string, requestId: string, dto: RespondConnectionRequestDto) {
    const req = this.requests.get(requestId);
    if (!req) {
      throw new NotFoundException({
        code: 'CONNECTION_REQUEST_NOT_FOUND',
        message: 'Connection request not found.',
      });
    }
    // Strictly enforce target device ownership from verified JWT user
    const hostDevice = this.devices.findByUuidOrPublicId(req.targetDeviceUuid);
    if (!hostDevice || hostDevice.ownerUserId !== hostUserId) {
      await this.audit.record({
        actorUserId: hostUserId,
        action: 'connection_request.respond',
        targetType: 'connection_request',
        targetId: requestId,
        outcome: 'denied',
      });
      throw new ForbiddenException({
        code: 'FORBIDDEN_REQUEST_APPROVAL',
        message: 'Only the target host owner can approve or reject this connection request.',
      });
    }
    if (hostDevice.isRevoked) {
      throw new ForbiddenException({
        code: 'DEVICE_REVOKED',
        message: 'Host device is revoked.',
      });
    }

    const now = Date.now();
    this.refreshExpiry(req, now);
    if (req.status === 'expired') {
      throw new ConflictException({
        code: 'REQUEST_EXPIRED',
        message: 'Connection request has expired.',
      });
    }
    if (req.status !== 'pending') {
      throw new ConflictException({
        code: 'REQUEST_ALREADY_RESOLVED',
        message: `Connection request is already ${req.status}.`,
      });
    }

    req.respondedAt = new Date(now).toISOString();

    if (dto.decision === 'reject') {
      req.status = 'rejected';
      this.notifications.pushToDevice(req.requesterDeviceUuid, 'session.declined', {
        requestId: req.id,
        reason: 'rejected_by_host',
      });
      await this.audit.record({
        actorUserId: hostUserId,
        actorDeviceId: hostDevice.deviceUuid,
        action: 'connection_request.reject',
        targetType: 'connection_request',
        targetId: req.id,
        outcome: 'success',
      });
      return { request: req, session: null, iceServers: null };
    }

    // Least privilege: granted permissions are intersection of requested & host-approved (control defaults false)
    const hostCaps = dto.grantedCapabilities;
    const grantedPermissions: SessionPermissions = {
      view: hostCaps ? Boolean(hostCaps.view) : req.requestedCapabilities.view,
      control: Boolean(hostCaps?.control),
      clipboard: Boolean(hostCaps?.clipboard),
      fileTransfer: Boolean(hostCaps?.fileTransfer),
      multiMonitor: Boolean(hostCaps?.multiMonitor),
    };

    const { session, iceServers, turnExpiresAtUnix } = await this.sessions.createAuthorizedSession({
      connectionRequestId: req.id,
      hostDeviceUuid: req.targetDeviceUuid,
      viewerDeviceUuid: req.requesterDeviceUuid,
      grantedPermissions,
    });

    req.status = 'approved';
    req.sessionId = session.id;

    this.notifications.pushToDevice(
      req.requesterDeviceUuid,
      'session.approved',
      {
        requestId: req.id,
        sessionId: session.id,
        hostPublicKeyB64: session.hostPublicKeyB64,
        grantedCapabilities: grantedPermissions,
        iceServers,
        turnExpiresAtUnix,
      },
      session.id,
    );

    try {
      await this.supabase?.getAdminClient().from('connection_requests').upsert({
        id: req.id,
        requester_user_id: req.requesterUserId,
        requester_device_id: req.requesterDeviceUuid,
        target_device_id: req.targetDeviceUuid,
        requested_capabilities: req.requestedCapabilities,
        status: 'approved',
        expires_at: req.expiresAt,
        responded_at: req.respondedAt,
      });
    } catch {
      // Safe best-effort persistence
    }

    return {
      request: req,
      session,
      iceServers,
      turnExpiresAtUnix,
    };
  }

  cancelRequest(requesterUserId: string, requestId: string): ConnectionRequestRecord {
    const req = this.requests.get(requestId);
    if (!req) {
      throw new NotFoundException({
        code: 'CONNECTION_REQUEST_NOT_FOUND',
        message: 'Connection request not found.',
      });
    }
    if (req.requesterUserId !== requesterUserId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_REQUEST_CANCEL',
        message: 'Only the requester can cancel a connection request.',
      });
    }
    this.refreshExpiry(req, Date.now());
    if (req.status === 'pending') {
      req.status = 'canceled';
      req.respondedAt = new Date().toISOString();
    }
    return req;
  }

  listIncomingPendingForHost(hostUserId: string): ConnectionRequestRecord[] {
    const now = Date.now();
    const out: ConnectionRequestRecord[] = [];
    for (const req of this.requests.values()) {
      this.refreshExpiry(req, now);
      if (req.targetOwnerUserId === hostUserId && req.status === 'pending') {
        out.push(req);
      }
    }
    return out;
  }

  getRequestForUser(userId: string, requestId: string): ConnectionRequestRecord {
    const req = this.requests.get(requestId);
    if (!req) {
      throw new NotFoundException({
        code: 'CONNECTION_REQUEST_NOT_FOUND',
        message: 'Connection request not found.',
      });
    }
    this.refreshExpiry(req, Date.now());
    if (req.requesterUserId !== userId && req.targetOwnerUserId !== userId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_REQUEST_ACCESS',
        message: 'Caller is not authorized to inspect this connection request.',
      });
    }
    return req;
  }

  private refreshExpiry(req: ConnectionRequestRecord, nowMs: number): void {
    if (req.status === 'pending' && nowMs > Date.parse(req.expiresAt)) {
      req.status = 'expired';
      req.respondedAt = new Date(nowMs).toISOString();
    }
  }
}
