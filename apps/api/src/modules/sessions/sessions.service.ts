import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  type OnModuleInit,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { DevicesService } from '../devices/devices.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { RelayService } from '../relay/relay.service';
import { SupabaseService } from '../supabase/supabase.service';

export interface SessionPermissions {
  view: boolean;
  control: boolean;
  clipboard: boolean;
  fileTransfer: boolean;
  multiMonitor: boolean;
}

export type SessionStatus = 'negotiating' | 'active' | 'ended' | 'failed' | 'force_terminated';
export type TransportMode = 'p2p_host' | 'p2p_srflx' | 'turn_relay' | 'unknown';

export interface SessionRecord {
  id: string;
  connectionRequestId: string | null;
  hostDeviceUuid: string;
  viewerDeviceUuid: string;
  hostPublicDeviceId: string;
  viewerPublicDeviceId: string;
  hostUserId: string;
  viewerUserId: string;
  hostPublicKeyB64: string;
  viewerPublicKeyB64: string;
  grantedPermissions: SessionPermissions;
  status: SessionStatus;
  transportMode: TransportMode;
  startedAt: string;
  expiresAt: string;
  connectedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  terminationReason: string | null;
  events: Array<{ type: string; actorDeviceUuid: string | null; at: string; detail?: string }>;
}

@Injectable()
export class SessionsService implements OnModuleInit {
  private readonly sessions = new Map<string, SessionRecord>();

  constructor(
    @Inject(DevicesService) private readonly devices: DevicesService,
    @Inject(RelayService) private readonly relay: RelayService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OrganizationsService) private readonly organizations: OrganizationsService,
    @Optional() @Inject(SupabaseService) private readonly supabase?: SupabaseService,
  ) {}

  onModuleInit(): void {
    this.devices.onDeviceRevoked(async (deviceUuid, reason) => {
      await this.terminateAllForDevice(deviceUuid, reason);
    });
  }

  async createAuthorizedSession(params: {
    connectionRequestId: string | null;
    hostDeviceUuid: string;
    viewerDeviceUuid: string;
    grantedPermissions: SessionPermissions;
    sessionTtlSeconds?: number;
  }) {
    const host = this.devices.requireActiveDeviceByUuid(params.hostDeviceUuid);
    const viewer = this.devices.requireActiveDeviceByUuid(params.viewerDeviceUuid);
    const sessionId = randomUUID();
    const now = Date.now();
    const ttlMs = (params.sessionTtlSeconds ?? 4 * 3600) * 1000;

    // Least privilege: view must be enabled, all elevated permissions reflect explicit host decision
    const grantedPermissions: SessionPermissions = {
      view: Boolean(params.grantedPermissions.view),
      control: Boolean(params.grantedPermissions.control),
      clipboard: Boolean(params.grantedPermissions.clipboard),
      fileTransfer: Boolean(params.grantedPermissions.fileTransfer),
      multiMonitor: Boolean(params.grantedPermissions.multiMonitor),
    };

    const record: SessionRecord = {
      id: sessionId,
      connectionRequestId: params.connectionRequestId,
      hostDeviceUuid: host.deviceUuid,
      viewerDeviceUuid: viewer.deviceUuid,
      hostPublicDeviceId: host.publicDeviceId,
      viewerPublicDeviceId: viewer.publicDeviceId,
      hostUserId: host.ownerUserId,
      viewerUserId: viewer.ownerUserId,
      hostPublicKeyB64: host.publicKeyB64,
      viewerPublicKeyB64: viewer.publicKeyB64,
      grantedPermissions,
      status: 'negotiating',
      transportMode: 'unknown',
      startedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttlMs).toISOString(),
      connectedAt: null,
      endedAt: null,
      durationMs: null,
      terminationReason: null,
      events: [
        {
          type: 'session.authorized',
          actorDeviceUuid: host.deviceUuid,
          at: new Date(now).toISOString(),
        },
      ],
    };

    this.sessions.set(sessionId, record);

    const turn = this.relay.issueSessionTurnCredentials(sessionId);

    try {
      await this.supabase?.getAdminClient().from('sessions').insert({
        id: sessionId,
        connection_request_id: params.connectionRequestId,
        host_device_id: host.deviceUuid,
        viewer_device_id: viewer.deviceUuid,
        host_user_id: host.ownerUserId,
        viewer_user_id: viewer.ownerUserId,
        granted_capabilities: grantedPermissions,
        status: 'negotiating',
      });
    } catch {
      // Best-effort sync
    }

    await this.audit.record({
      actorUserId: host.ownerUserId,
      actorDeviceId: host.deviceUuid,
      action: 'session.authorize',
      targetType: 'session',
      targetId: sessionId,
      outcome: 'success',
      details: { grantedPermissions },
    });

    return {
      session: record,
      iceServers: turn.iceServers,
      turnExpiresAtUnix: turn.expiresAtUnix,
    };
  }

  assertParticipantAuthorized(
    sessionId: string,
    actorDeviceUuid: string,
    requiredPermission?: keyof SessionPermissions,
  ): { session: SessionRecord; role: 'host' | 'viewer'; peerDeviceUuid: string } {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Session not found.' });
    }
    if (session.status !== 'negotiating' && session.status !== 'active') {
      throw new ForbiddenException({
        code: 'SESSION_NOT_ACTIVE',
        message: 'Session has already ended or been terminated.',
      });
    }
    if (Date.now() > Date.parse(session.expiresAt)) {
      void this.terminateSessionBySystem(session.id, 'session_expired');
      throw new ForbiddenException({
        code: 'SESSION_EXPIRED',
        message: 'Session authorization expired.',
      });
    }

    const host = this.devices.findByUuidOrPublicId(session.hostDeviceUuid);
    const viewer = this.devices.findByUuidOrPublicId(session.viewerDeviceUuid);
    if (!host || host.isRevoked || !viewer || viewer.isRevoked) {
      void this.terminateSessionBySystem(session.id, 'device_revoked');
      throw new ForbiddenException({
        code: 'DEVICE_REVOKED',
        message: 'One or more session devices have been revoked.',
      });
    }

    let role: 'host' | 'viewer';
    let peerDeviceUuid: string;
    if (actorDeviceUuid === session.hostDeviceUuid) {
      role = 'host';
      peerDeviceUuid = session.viewerDeviceUuid;
    } else if (actorDeviceUuid === session.viewerDeviceUuid) {
      role = 'viewer';
      peerDeviceUuid = session.hostDeviceUuid;
    } else {
      throw new ForbiddenException({
        code: 'FORBIDDEN_SESSION_JOIN',
        message: 'Device is not an authorized participant of this session.',
      });
    }

    if (requiredPermission && !session.grantedPermissions[requiredPermission]) {
      throw new ForbiddenException({
        code: 'PERMISSION_DENIED',
        message: `Session capability '${requiredPermission}' was not granted by host.`,
      });
    }

    return { session, role, peerDeviceUuid };
  }

  markConnected(sessionId: string, transportMode: TransportMode = 'p2p_host'): void {
    const session = this.sessions.get(sessionId);
    if (!session || (session.status !== 'negotiating' && session.status !== 'active')) return;
    if (!session.connectedAt) {
      session.connectedAt = new Date().toISOString();
    }
    session.status = 'active';
    session.transportMode = transportMode;
    session.events.push({
      type: 'session.connected',
      actorDeviceUuid: null,
      at: new Date().toISOString(),
      detail: transportMode,
    });
  }

  refreshTurnForParticipant(sessionId: string, userId: string, deviceUuid?: string) {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Session not found.' });
    }
    const actorDevice =
      deviceUuid ??
      (session.hostUserId === userId
        ? session.hostDeviceUuid
        : session.viewerUserId === userId
          ? session.viewerDeviceUuid
          : '');
    this.assertParticipantAuthorized(sessionId, actorDevice);
    return this.relay.issueSessionTurnCredentials(sessionId);
  }

  async terminateSessionByUser(
    sessionId: string,
    userId: string,
    reason = 'user_disconnect',
  ): Promise<SessionRecord> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Session not found.' });
    }
    const isAuthorized =
      session.hostUserId === userId ||
      session.viewerUserId === userId ||
      this.organizations.sharesOrganization(session.hostUserId, userId);

    if (!isAuthorized) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_SESSION_ACCESS',
        message: 'Caller cannot terminate another user session.',
      });
    }

    const isHostKill = session.hostUserId === userId && reason === 'host_kill_switch';
    return this.finalizeTermination(
      session,
      isHostKill ? 'force_terminated' : 'ended',
      reason,
      userId,
    );
  }

  async terminateAllForDevice(deviceUuid: string, reason: string): Promise<void> {
    for (const session of this.sessions.values()) {
      if (
        (session.hostDeviceUuid === deviceUuid || session.viewerDeviceUuid === deviceUuid) &&
        (session.status === 'negotiating' || session.status === 'active')
      ) {
        await this.finalizeTermination(session, 'force_terminated', reason, null);
      }
    }
  }

  async terminateSessionsBetweenDevices(
    hostDeviceUuid: string,
    viewerDeviceUuid: string,
    reason: string,
  ): Promise<void> {
    for (const session of this.sessions.values()) {
      if (
        session.hostDeviceUuid === hostDeviceUuid &&
        session.viewerDeviceUuid === viewerDeviceUuid &&
        (session.status === 'negotiating' || session.status === 'active')
      ) {
        await this.finalizeTermination(session, 'force_terminated', reason, null);
      }
    }
  }

  private async terminateSessionBySystem(sessionId: string, reason: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    if (session.status === 'negotiating' || session.status === 'active') {
      await this.finalizeTermination(session, 'force_terminated', reason, null);
    }
  }

  private async finalizeTermination(
    session: SessionRecord,
    finalStatus: Extract<SessionStatus, 'ended' | 'force_terminated'>,
    reason: string,
    actorUserId: string | null,
  ): Promise<SessionRecord> {
    if (session.status !== 'negotiating' && session.status !== 'active') {
      return session;
    }
    const now = Date.now();
    session.status = finalStatus;
    session.endedAt = new Date(now).toISOString();
    session.durationMs = Math.max(0, now - Date.parse(session.startedAt));
    session.terminationReason = reason;
    session.events.push({
      type: 'session.terminated',
      actorDeviceUuid: null,
      at: session.endedAt,
      detail: reason,
    });

    this.notifications.pushToDevice(
      session.hostDeviceUuid,
      'session.terminated',
      { sessionId: session.id, reason, status: finalStatus },
      session.id,
    );
    this.notifications.pushToDevice(
      session.viewerDeviceUuid,
      'session.terminated',
      { sessionId: session.id, reason, status: finalStatus },
      session.id,
    );

    try {
      await this.supabase
        ?.getAdminClient()
        .from('sessions')
        .update({
          status: finalStatus,
          ended_at: session.endedAt,
          termination_reason: reason,
        })
        .eq('id', session.id);
    } catch {
      // Safe best-effort
    }

    await this.audit.record({
      actorUserId,
      action: 'session.terminate',
      targetType: 'session',
      targetId: session.id,
      outcome: 'success',
      details: { finalStatus, reason, durationMs: session.durationMs },
    });

    return session;
  }

  listHistoryForUser(
    userId: string,
    options?: { limit?: number; offset?: number; status?: SessionStatus },
  ) {
    const limit = Math.max(1, Math.min(100, options?.limit ?? 25));
    const offset = Math.max(0, options?.offset ?? 0);
    const filtered = [...this.sessions.values()]
      .filter((s) => s.hostUserId === userId || s.viewerUserId === userId)
      .filter((s) => (!options?.status ? true : s.status === options.status))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));

    return {
      total: filtered.length,
      limit,
      offset,
      items: filtered.slice(offset, offset + limit).map((s) => ({
        sessionId: s.id,
        hostDeviceUuid: s.hostDeviceUuid,
        viewerDeviceUuid: s.viewerDeviceUuid,
        hostPublicDeviceId: s.hostPublicDeviceId,
        viewerPublicDeviceId: s.viewerPublicDeviceId,
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        durationMs: s.durationMs,
        status: s.status,
        transportMode: s.transportMode,
        grantedPermissions: s.grantedPermissions,
        terminationReason: s.terminationReason,
      })),
    };
  }

  getSessionForUser(sessionId: string, userId: string): SessionRecord {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Session not found.' });
    }
    if (session.hostUserId !== userId && session.viewerUserId !== userId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_SESSION_ACCESS',
        message: 'Caller is not authorized to view this session.',
      });
    }
    return session;
  }

  lastEndedConnectionBetween(userId: string, targetDeviceUuid: string): string | null {
    const matches = [...this.sessions.values()]
      .filter(
        (s) =>
          (s.hostUserId === userId || s.viewerUserId === userId) &&
          (s.hostDeviceUuid === targetDeviceUuid || s.viewerDeviceUuid === targetDeviceUuid),
      )
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return matches[0]?.endedAt ?? matches[0]?.startedAt ?? null;
  }
}
