import { randomBytes, randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { Inject, Injectable, Optional, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WebSocket, WebSocketServer } from 'ws';
import { verifySdpFingerprintAttestation } from '../../common/security/ed25519.util';
import { RateLimiterService } from '../../common/security/rate-limiter.service';
import { RedisStoreService } from '../../common/security/redis-store.service';
import { ReplayGuardService } from '../../common/security/replay-guard.service';
import { AuditService } from '../audit/audit.service';
import { DevicesService } from '../devices/devices.service';
import { MetricsService } from '../metrics/metrics.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PresenceService } from '../presence/presence.service';
import { SessionsService } from '../sessions/sessions.service';

export const MAX_SIGNALING_PAYLOAD_BYTES = 64 * 1024;

interface SocketSessionContext {
  socketId: string;
  ownerToken: string;
  challengeNonce: string;
  authenticated: boolean;
  deviceUuid: string | null;
  publicDeviceId: string | null;
  ownerUserId: string | null;
}

interface SignalingEnvelope {
  v?: number;
  type: string;
  sessionId?: string;
  payload?: Record<string, unknown>;
}

@Injectable()
export class SignalingGateway implements OnModuleDestroy {
  private wss: WebSocketServer | null = null;
  private readonly deviceSockets = new Map<string, WebSocket>();
  private readonly contexts = new WeakMap<WebSocket, SocketSessionContext>();
  private unsubscribeNotifications: (() => void) | null = null;
  private unsubscribeWakeup: (() => void) | null = null;
  private readonly instanceId: string;

  constructor(
    @Inject(DevicesService) private readonly devices: DevicesService,
    @Inject(PresenceService) private readonly presence: PresenceService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(RateLimiterService) private readonly rateLimiter: RateLimiterService,
    @Inject(ReplayGuardService) private readonly replayGuard: ReplayGuardService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional() @Inject(RedisStoreService) private readonly redisStore?: RedisStoreService,
    @Optional() @Inject(MetricsService) private readonly metrics?: MetricsService,
    @Optional() @Inject(ConfigService) config?: ConfigService,
  ) {
    this.instanceId =
      config?.get<string>('REMOTEX_INSTANCE_ID') ?? `ws-${process.pid}-${randomUUID().slice(0, 6)}`;
  }

  getInstanceId(): string {
    return this.instanceId;
  }

  attachToServer(server: HttpServer): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({
      server,
      path: '/v1/ws',
      maxPayload: MAX_SIGNALING_PAYLOAD_BYTES,
    });

    if (this.redisStore) {
      this.unsubscribeWakeup = this.redisStore.onMailboxWakeup((targetDeviceUuid) => {
        void this.flushMailboxIfLocal(targetDeviceUuid);
      });
    }

    this.unsubscribeNotifications = this.notifications.registerSink((evt) => {
      const sock = this.deviceSockets.get(evt.targetDeviceUuid);
      if (sock && sock.readyState === WebSocket.OPEN) {
        this.sendEnvelope(sock, evt.type, evt.payload, evt.sessionId);
        if (evt.closeCode) {
          sock.close(evt.closeCode, evt.closeReason ?? 'closed');
        }
        return;
      }
      // Route cross-instance notification via bounded Redis TTL mailbox
      if (this.redisStore && !evt.closeCode) {
        const serialized = this.buildEnvelopeJson(evt.type, evt.payload, evt.sessionId);
        void this.redisStore.enqueueDeviceMailbox(evt.targetDeviceUuid, serialized);
        this.metrics?.incWsCrossInstanceRoute();
      }
    });

    this.wss.on('connection', (ws) => {
      const socketId = randomUUID();
      const ctx: SocketSessionContext = {
        socketId,
        ownerToken: `${this.instanceId}:${socketId}`,
        challengeNonce: randomBytes(24).toString('hex'),
        authenticated: false,
        deviceUuid: null,
        publicDeviceId: null,
        ownerUserId: null,
      };
      this.contexts.set(ws, ctx);

      // Issue initial Ed25519 challenge per REMOTE_CONNECTION_PROTOCOL.md
      this.sendEnvelope(ws, 'auth.challenge', {
        nonce: ctx.challengeNonce,
        ttlSeconds: 60,
        instanceId: this.instanceId,
      });

      ws.on('message', (raw) => {
        void this.handleMessage(ws, ctx, raw).catch(() => {
          this.metrics?.incWsFailure();
          this.sendError(ws, 'SIGNALING_INTERNAL_ERROR', 'Message processing error.');
        });
      });

      ws.on('close', () => {
        void this.handleClose(ws, ctx);
      });
    });
  }

  /** Gracefully notify connected peers to reconnect to another healthy instance. */
  drainConnections(reconnectAfterMs = 200): void {
    for (const sock of this.deviceSockets.values()) {
      if (sock.readyState === WebSocket.OPEN) {
        this.sendEnvelope(sock, 'server.draining', {
          reconnectAfterMs,
          drainingInstanceId: this.instanceId,
        });
        sock.close(1012, 'service_restart');
      }
    }
  }

  private async handleClose(ws: WebSocket, ctx: SocketSessionContext): Promise<void> {
    if (!ctx.deviceUuid) return;
    const deviceUuid = ctx.deviceUuid;
    const current = this.deviceSockets.get(deviceUuid);
    if (current === ws) {
      this.deviceSockets.delete(deviceUuid);
      this.metrics?.setActiveWsConnections(this.deviceSockets.size);
      // Socket ownership fencing: only mark offline if this socket still holds distributed ownership
      const released = this.redisStore
        ? await this.redisStore.releaseSocketOwnerIfMatch(deviceUuid, ctx.ownerToken)
        : true;
      if (released) {
        await this.presence.markOffline(deviceUuid);
      }
    }
  }

  private async flushMailboxIfLocal(targetDeviceUuid: string): Promise<void> {
    if (!this.redisStore) return;
    const sock = this.deviceSockets.get(targetDeviceUuid);
    if (!sock || sock.readyState !== WebSocket.OPEN) return;
    const queued = await this.redisStore.drainDeviceMailbox(targetDeviceUuid);
    for (const rawJson of queued) {
      if (sock.readyState !== WebSocket.OPEN) break;
      sock.send(rawJson);
    }
  }

  private async handleMessage(
    ws: WebSocket,
    ctx: SocketSessionContext,
    raw: unknown,
  ): Promise<void> {
    const rawStr = typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : '';
    if (Buffer.byteLength(rawStr, 'utf8') > MAX_SIGNALING_PAYLOAD_BYTES) {
      this.metrics?.incWsFailure();
      this.sendError(ws, 'PAYLOAD_TOO_LARGE', 'Signaling payload exceeds 64 KiB limit.');
      ws.close(1009, 'payload_too_large');
      return;
    }

    let msg: SignalingEnvelope;
    try {
      msg = JSON.parse(rawStr) as SignalingEnvelope;
    } catch {
      this.metrics?.incWsFailure();
      this.sendError(ws, 'MALFORMED_JSON', 'Signaling frame must be valid JSON.');
      return;
    }

    if (!msg || typeof msg.type !== 'string') {
      this.metrics?.incWsFailure();
      this.sendError(ws, 'INVALID_ENVELOPE', 'Missing signaling event type.');
      return;
    }

    // Never permit media frame transport over signaling WebSocket
    if (msg.type.startsWith('video.') || msg.type.startsWith('media.frame')) {
      this.metrics?.incWsFailure();
      this.sendError(
        ws,
        'MEDIA_PROXY_FORBIDDEN',
        'WebSocket signaling must never carry desktop video frames.',
      );
      ws.close(1008, 'media_proxy_forbidden');
      return;
    }

    if (!ctx.authenticated) {
      if (msg.type !== 'auth.verify') {
        this.metrics?.incWsFailure();
        this.sendError(ws, 'UNAUTHENTICATED_SOCKET', 'Authenticate via auth.verify first.');
        ws.close(4001, 'unauthenticated');
        return;
      }
      await this.handleAuthVerify(ws, ctx, msg.payload ?? {});
      return;
    }

    this.metrics?.incWsMessage();
    const deviceUuid = ctx.deviceUuid!;
    const rl = await this.rateLimiter.check(`ws:msg:${deviceUuid}`, 120, 10);
    if (!rl.allowed) {
      this.metrics?.incWsFailure();
      this.sendError(ws, 'RATE_LIMIT_EXCEEDED', 'Signaling message rate limit exceeded.');
      return;
    }

    if (msg.type === 'presence.heartbeat') {
      const count =
        typeof msg.payload?.activeSessionCount === 'number' ? msg.payload.activeSessionCount : 0;
      await this.presence.heartbeat({
        deviceUuid,
        publicDeviceId: ctx.publicDeviceId!,
        ownerUserId: ctx.ownerUserId!,
        activeSessionCount: count,
      });
      await this.redisStore?.claimSocketOwner(deviceUuid, ctx.ownerToken, 45);
      this.sendEnvelope(ws, 'presence.heartbeat.ack', { ok: true, instanceId: this.instanceId });
      return;
    }

    const sessionId = msg.sessionId;
    if (!sessionId) {
      this.metrics?.incWsFailure();
      this.sendError(ws, 'MISSING_SESSION_ID', 'Session-scoped signaling requires sessionId.');
      return;
    }

    let authResult: ReturnType<SessionsService['assertParticipantAuthorized']>;
    try {
      authResult = this.sessions.assertParticipantAuthorized(sessionId, deviceUuid);
    } catch (err) {
      this.metrics?.incWsFailure();
      await this.audit.record({
        actorUserId: ctx.ownerUserId,
        actorDeviceId: deviceUuid,
        action: `signaling.${msg.type}`,
        targetType: 'session',
        targetId: sessionId,
        outcome: 'denied',
      });
      this.sendError(
        ws,
        'UNAUTHORIZED_SESSION_ACTION',
        err instanceof Error ? err.message : 'Not authorized for session.',
      );
      return;
    }

    const { session, role, peerDeviceUuid } = authResult;
    const payload = msg.payload ?? {};

    if (msg.type === 'signal.sdp.offer' || msg.type === 'signal.sdp.answer') {
      const sdp = typeof payload.sdp === 'string' ? payload.sdp : '';
      const dtlsFp =
        typeof payload.dtlsFingerprintSha256 === 'string' ? payload.dtlsFingerprintSha256 : '';
      const sigNonce = typeof payload.sigNonce === 'string' ? payload.sigNonce : '';
      const ed25519Sig = typeof payload.ed25519Sig === 'string' ? payload.ed25519Sig : '';

      const senderPubKey = role === 'host' ? session.hostPublicKeyB64 : session.viewerPublicKeyB64;
      const attCheck = verifySdpFingerprintAttestation({
        publicKeyB64: senderPubKey,
        sessionId,
        role,
        sdp,
        dtlsFingerprintSha256: dtlsFp,
        sigNonce,
        signatureB64: ed25519Sig,
      });

      if (!attCheck.valid) {
        this.metrics?.incWsFailure();
        this.sendError(
          ws,
          'INVALID_SDP_ATTESTATION',
          attCheck.reason ?? 'ADR-007 Ed25519 SDP signature verification failed.',
        );
        return;
      }
      const nonceFresh = await this.replayGuard.acceptNonce(
        `sdp:${sessionId}:${deviceUuid}`,
        sigNonce,
      );
      if (!nonceFresh) {
        this.metrics?.incWsFailure();
        this.sendError(ws, 'SDP_REPLAY_DETECTED', 'SDP attestation nonce replay detected.');
        return;
      }
    }

    if (msg.type === 'session.terminate') {
      const reason =
        typeof payload.reason === 'string' ? payload.reason : 'peer_signaling_disconnect';
      await this.sessions.terminateSessionByUser(sessionId, ctx.ownerUserId!, reason);
      return;
    }

    if (
      msg.type === 'signal.sdp.offer' ||
      msg.type === 'signal.sdp.answer' ||
      msg.type === 'signal.ice.candidate' ||
      msg.type === 'signal.ice.restart'
    ) {
      const peerPayload = { ...payload, fromDeviceUuid: deviceUuid };
      const peerSocket = this.deviceSockets.get(peerDeviceUuid);
      if (peerSocket && peerSocket.readyState === WebSocket.OPEN) {
        this.sendEnvelope(peerSocket, msg.type, peerPayload, sessionId);
        return;
      }
      // Cross-instance or reconnect-buffered routing via Redis TTL mailbox + wakeup
      if (this.redisStore) {
        const serialized = this.buildEnvelopeJson(msg.type, peerPayload, sessionId);
        await this.redisStore.enqueueDeviceMailbox(peerDeviceUuid, serialized);
        this.metrics?.incWsCrossInstanceRoute();
      }
      return;
    }

    this.metrics?.incWsFailure();
    this.sendError(ws, 'UNSUPPORTED_SIGNAL_TYPE', `Unsupported signaling message '${msg.type}'.`);
  }

  private async handleAuthVerify(
    ws: WebSocket,
    ctx: SocketSessionContext,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const deviceIdentifier =
      typeof payload.deviceUuid === 'string'
        ? payload.deviceUuid
        : typeof payload.publicDeviceId === 'string'
          ? payload.publicDeviceId
          : '';
    const timestampUnix = typeof payload.timestampUnix === 'number' ? payload.timestampUnix : 0;
    const signatureB64 = typeof payload.signatureB64 === 'string' ? payload.signatureB64 : '';
    const nonce = typeof payload.nonce === 'string' ? payload.nonce : '';

    if (nonce !== ctx.challengeNonce) {
      this.metrics?.incAuthFailure();
      this.sendError(ws, 'CHALLENGE_MISMATCH', 'Challenge nonce mismatch.');
      ws.close(4001, 'challenge_mismatch');
      return;
    }

    try {
      const device = await this.devices.verifyActiveDevicePop({
        deviceIdentifier,
        purpose: 'websocket_connect',
        timestampUnix,
        nonce,
        signatureB64,
        replayScope: 'ws_connect',
      });

      ctx.authenticated = true;
      ctx.deviceUuid = device.deviceUuid;
      ctx.publicDeviceId = device.publicDeviceId;
      ctx.ownerUserId = device.ownerUserId;

      const prev = this.deviceSockets.get(device.deviceUuid);
      if (prev && prev !== ws) {
        this.metrics?.incWsReconnect();
        prev.close(4009, 'superseded_by_new_connection');
      }
      this.deviceSockets.set(device.deviceUuid, ws);
      this.metrics?.setActiveWsConnections(this.deviceSockets.size);

      // Claim distributed ownership BEFORE flushing buffered mailbox messages
      await this.redisStore?.claimSocketOwner(device.deviceUuid, ctx.ownerToken, 45);

      await this.presence.heartbeat({
        deviceUuid: device.deviceUuid,
        publicDeviceId: device.publicDeviceId,
        ownerUserId: device.ownerUserId,
        state: 'online',
      });

      this.sendEnvelope(ws, 'auth.ok', {
        deviceUuid: device.deviceUuid,
        publicDeviceId: device.publicDeviceId,
        instanceId: this.instanceId,
      });

      await this.flushMailboxIfLocal(device.deviceUuid);
    } catch (err) {
      this.metrics?.incAuthFailure();
      this.sendError(
        ws,
        'WS_AUTH_FAILED',
        err instanceof Error ? err.message : 'Device authentication failed.',
      );
      ws.close(4003, 'auth_failed');
    }
  }

  private buildEnvelopeJson(
    type: string,
    payload: Record<string, unknown>,
    sessionId?: string,
  ): string {
    return JSON.stringify({
      v: 1,
      type,
      msgId: randomUUID(),
      ts: new Date().toISOString(),
      ...(sessionId ? { sessionId } : {}),
      payload,
    });
  }

  private sendEnvelope(
    ws: WebSocket,
    type: string,
    payload: Record<string, unknown>,
    sessionId?: string,
  ): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(this.buildEnvelopeJson(type, payload, sessionId));
  }

  private sendError(ws: WebSocket, code: string, message: string): void {
    this.sendEnvelope(ws, 'signal.error', { code, message });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.unsubscribeWakeup) {
      this.unsubscribeWakeup();
      this.unsubscribeWakeup = null;
    }
    if (this.unsubscribeNotifications) {
      this.unsubscribeNotifications();
      this.unsubscribeNotifications = null;
    }
    this.drainConnections(200);
    if (this.wss) {
      await new Promise<void>((resolve) => {
        this.wss?.close(() => resolve());
      });
      this.wss = null;
    }
    this.deviceSockets.clear();
    this.metrics?.setActiveWsConnections(0);
  }
}
