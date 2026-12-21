import 'reflect-metadata';
import { generateKeyPairSync, randomUUID, sign as cryptoSign, type KeyObject } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import {
  canonicalDevicePopPayload,
  canonicalSdpAttestationPayload,
} from '../common/security/ed25519.util';
import { SecurityModule } from '../common/security/security.module';
import { AddressBookModule } from '../modules/address-book/address-book.module';
import { AddressBookService } from '../modules/address-book/address-book.service';
import { AuditModule } from '../modules/audit/audit.module';
import { AuthModule } from '../modules/auth/auth.module';
import { AuthService } from '../modules/auth/auth.service';
import { ConnectionRequestsModule } from '../modules/connection-requests/connection-requests.module';
import { ConnectionRequestsService } from '../modules/connection-requests/connection-requests.service';
import { DevicesModule } from '../modules/devices/devices.module';
import { DevicesService } from '../modules/devices/devices.service';
import { NotificationsModule } from '../modules/notifications/notifications.module';
import { OrganizationsModule } from '../modules/organizations/organizations.module';
import { PresenceModule } from '../modules/presence/presence.module';
import { PresenceService } from '../modules/presence/presence.service';
import { RelayModule } from '../modules/relay/relay.module';
import { RelayService } from '../modules/relay/relay.service';
import { SessionsModule } from '../modules/sessions/sessions.module';
import { SessionsService } from '../modules/sessions/sessions.service';
import { SignalingGateway } from '../modules/signaling/signaling.gateway';
import { SignalingModule } from '../modules/signaling/signaling.module';
import { SupabaseModule } from '../modules/supabase/supabase.module';
import { SupabaseService } from '../modules/supabase/supabase.service';

interface TestKeyPair {
  publicKeyB64: string;
  privateKey: KeyObject;
}

function makeEd25519Pair(): TestKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' }) as Buffer;
  return { publicKeyB64: spki.subarray(spki.length - 32).toString('base64'), privateKey };
}

function signPop(
  kp: TestKeyPair,
  deviceId: string,
  keyId: string,
  purpose: string,
  timestampUnix: number,
  nonce: string,
): string {
  const payload = canonicalDevicePopPayload({
    deviceId,
    keyId,
    purpose,
    timestampUnix,
    nonce,
  });
  return cryptoSign(null, Buffer.from(payload, 'utf8'), kp.privateKey).toString('base64');
}

function createAuthMock() {
  const validTokens = new Map<string, { id: string; email: string }>();
  const expiredTokens = new Set<string>(['tok-expired']);
  return {
    setValid(token: string, id: string, email: string) {
      validTokens.set(token, { id, email });
    },
    getAdminClient() {
      return {
        from: () => ({
          insert: async () => ({ error: null }),
          upsert: async () => ({ error: null }),
          update: () => ({ eq: async () => ({ error: null }) }),
          delete: () => ({ eq: async () => ({ error: null }) }),
          select: () => ({ limit: async () => ({ data: [], error: null }) }),
        }),
      };
    },
    getPublicClient() {
      return {
        auth: {
          getUser: async (token: string) => {
            if (expiredTokens.has(token) || !validTokens.has(token)) {
              return { data: { user: null }, error: { message: 'Token invalid or expired' } };
            }
            const u = validTokens.get(token)!;
            return {
              data: {
                user: {
                  id: u.id,
                  email: u.email,
                  email_confirmed_at: new Date().toISOString(),
                  user_metadata: { display_name: u.email.split('@')[0] },
                },
              },
              error: null,
            };
          },
        },
      };
    },
    createUserScopedClient() {
      return { auth: { signOut: async () => ({ error: null }) } };
    },
  };
}

function wsChallenge(url: string): Promise<{ ws: WebSocket; nonce: string }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('error', reject);
    ws.once('message', (data) => {
      const msg = JSON.parse(data.toString()) as { payload: { nonce: string } };
      resolve({ ws, nonce: msg.payload.nonce });
    });
  });
}

function nextWsMsg(ws: WebSocket): Promise<{ type: string; payload: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    ws.once('message', (data) =>
      resolve(JSON.parse(data.toString()) as { type: string; payload: Record<string, unknown> }),
    );
    ws.once('error', reject);
  });
}

describe('Phase 3 Mandatory Security Boundary Suite (All 17 Threat Boundaries)', () => {
  const authMock = createAuthMock();
  let appPort = 0;
  let nestApp: { close: () => Promise<void> };
  let authService: AuthService;
  let devicesService: DevicesService;
  let presenceService: PresenceService;
  let connReqService: ConnectionRequestsService;
  let sessionsService: SessionsService;
  let addressBookService: AddressBookService;
  let relayService: RelayService;

  const userA = randomUUID();
  const userB = randomUUID();
  const userC = randomUUID();

  beforeAll(async () => {
    authMock.setValid('tok-a', userA, 'alice@remotex.test');
    authMock.setValid('tok-b', userB, 'bob@remotex.test');
    authMock.setValid('tok-c', userC, 'charlie@remotex.test');

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              APP_VERSION: '0.1.0',
              PORT: 0,
              SUPABASE_URL: 'https://example.supabase.co',
              SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
              SUPABASE_SECRET_KEY: 'sb_secret_test',
              TURN_SHARED_SECRET: 'sec-test-coturn-hmac',
              TURN_CREDENTIAL_TTL_SECONDS: 600,
              CORS_ORIGINS: ['http://localhost:1420'],
            }),
          ],
        }),
        SecurityModule,
        SupabaseModule,
        AuditModule,
        OrganizationsModule,
        NotificationsModule,
        PresenceModule,
        RelayModule,
        AuthModule,
        DevicesModule,
        SessionsModule,
        ConnectionRequestsModule,
        AddressBookModule,
        SignalingModule,
      ],
    })
      .overrideProvider(SupabaseService)
      .useValue(authMock)
      .compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.listen(0);
    const server = app.getHttpServer() as HttpServer;
    moduleRef.get(SignalingGateway).attachToServer(server);
    const addr = server.address();
    appPort = typeof addr === 'object' && addr ? addr.port : 0;
    nestApp = app;

    authService = moduleRef.get(AuthService);
    devicesService = moduleRef.get(DevicesService);
    presenceService = moduleRef.get(PresenceService);
    connReqService = moduleRef.get(ConnectionRequestsService);
    sessionsService = moduleRef.get(SessionsService);
    addressBookService = moduleRef.get(AddressBookService);
    relayService = moduleRef.get(RelayService);
  });

  afterAll(async () => {
    await nestApp?.close();
  });

  async function registerOnlineDevice(userId: string, name: string) {
    const kp = makeEd25519Pair();
    const now = Math.floor(Date.now() / 1000);
    const nonce = `n-${randomUUID()}`;
    const dev = await devicesService.registerDevice(userId, {
      publicKeyB64: kp.publicKeyB64,
      keyId: 'k1',
      deviceName: name,
      os: 'macos',
      osVersion: '26.6',
      arch: 'arm64',
      appVersion: '0.1.0',
      timestampUnix: now,
      nonce,
      signatureB64: signPop(kp, 'register', 'k1', 'device_register', now, nonce),
    });
    await presenceService.heartbeat({
      deviceUuid: dev.deviceUuid,
      publicDeviceId: dev.publicDeviceId,
      ownerUserId: userId,
      state: 'online',
    });
    return { kp, dev };
  }

  it('1 & 2. Rejects invalid authentication and expired tokens', async () => {
    await expect(authService.verifyAccessToken('')).rejects.toThrow(/required/i);
    await expect(authService.verifyAccessToken('completely-bogus-jwt')).rejects.toThrow(/invalid/i);
    await expect(authService.verifyAccessToken('tok-expired')).rejects.toThrow(/expired/i);
  });

  it('3, 4 & 5. Rejects revoked devices, invalid Ed25519 signatures, and replay nonces', async () => {
    const { kp, dev } = await registerOnlineDevice(userA, 'Alice Laptop');
    const now = Math.floor(Date.now() / 1000);
    const validNonce = `pop-${randomUUID()}`;
    const validSig = signPop(kp, dev.publicDeviceId, dev.keyId, 'ws', now, validNonce);

    // Invalid signature rejected
    await expect(
      devicesService.verifyActiveDevicePop({
        deviceIdentifier: dev.deviceUuid,
        purpose: 'ws',
        timestampUnix: now,
        nonce: `bad-${randomUUID()}`,
        signatureB64: Buffer.alloc(64, 1).toString('base64'),
        replayScope: 'test',
      }),
    ).rejects.toThrow(/signature/i);

    // First use of nonce succeeds; immediate replay fails
    await expect(
      devicesService.verifyActiveDevicePop({
        deviceIdentifier: dev.deviceUuid,
        purpose: 'ws',
        timestampUnix: now,
        nonce: validNonce,
        signatureB64: validSig,
        replayScope: 'test',
      }),
    ).resolves.toBeDefined();
    await expect(
      devicesService.verifyActiveDevicePop({
        deviceIdentifier: dev.deviceUuid,
        purpose: 'ws',
        timestampUnix: now,
        nonce: validNonce,
        signatureB64: validSig,
        replayScope: 'test',
      }),
    ).rejects.toThrow(/replay/i);

    // Revoked device is immediately blocked from PoP & lookup
    await devicesService.revokeDevice(userA, dev.deviceUuid);
    const n2 = `postrev-${randomUUID()}`;
    await expect(
      devicesService.verifyActiveDevicePop({
        deviceIdentifier: dev.deviceUuid,
        purpose: 'ws',
        timestampUnix: now,
        nonce: n2,
        signatureB64: signPop(kp, dev.publicDeviceId, dev.keyId, 'ws', now, n2),
        replayScope: 'test',
      }),
    ).rejects.toThrow(/revoked/i);
  });

  it('6, 7 & 8. Rejects unauthorized connection requests, unauthorized session joins, and cross-tenant access', async () => {
    const a = await registerOnlineDevice(userA, 'Alice Desk');
    const b = await registerOnlineDevice(userB, 'Bob Desk');

    // Cross-tenant private device cannot be saved in Charlie's address book or mutated by Bob
    await expect(
      addressBookService.createEntry(userC, {
        targetPublicDeviceId: a.dev.publicDeviceId,
        alias: 'Sneaky',
      }),
    ).rejects.toThrow(/shared authorization/i);

    await expect(
      devicesService.updateDevice(userB, a.dev.deviceUuid, { deviceName: 'Hijacked' }),
    ).rejects.toThrow(/does not own/i);

    // Unattended connection request is strictly forbidden in Phase 3
    await expect(
      connReqService.createRequest(userB, {
        requesterDeviceUuid: b.dev.deviceUuid,
        targetPublicDeviceId: a.dev.publicDeviceId,
        unattended: true,
        requestedCapabilities: { view: true },
      }),
    ).rejects.toThrow(/out of scope/i);

    // Self-connection rejected
    await expect(
      connReqService.createRequest(userA, {
        requesterDeviceUuid: a.dev.deviceUuid,
        targetPublicDeviceId: a.dev.publicDeviceId,
        requestedCapabilities: { view: true },
      }),
    ).rejects.toThrow(/itself/i);

    // Cross-tenant approval spoof: Bob cannot approve Alice's incoming request
    const req = await connReqService.createRequest(userB, {
      requesterDeviceUuid: b.dev.deviceUuid,
      targetPublicDeviceId: a.dev.publicDeviceId,
      requestedCapabilities: { view: true },
    });
    await expect(
      connReqService.respondToRequest(userB, req.id, { decision: 'approve' }),
    ).rejects.toThrow(/target host owner/i);

    // Cleanly approve by Alice so Charlie's unauthorized join can be tested
    const approved = await connReqService.respondToRequest(userA, req.id, { decision: 'approve' });
    const c = await registerOnlineDevice(userC, 'Charlie Intruder');
    expect(() =>
      sessionsService.assertParticipantAuthorized(approved.session!.id, c.dev.deviceUuid),
    ).toThrow(/not an authorized participant/i);
    await expect(async () =>
      sessionsService.getSessionForUser(approved.session!.id, userC),
    ).rejects.toThrow(/not authorized/i);
  });

  it('9, 10, 11, 12, 13 & 14. Blocks signaling injection, expired TURN creds, and permission bypasses (control/file/clipboard)', async () => {
    const host = await registerOnlineDevice(userA, 'Host Guarded');
    const viewer = await registerOnlineDevice(userB, 'Viewer Guarded');
    const attacker = await registerOnlineDevice(userC, 'Attacker');

    const req = await connReqService.createRequest(userB, {
      requesterDeviceUuid: viewer.dev.deviceUuid,
      targetPublicDeviceId: host.dev.publicDeviceId,
      requestedCapabilities: { view: true, control: true, clipboard: true, fileTransfer: true },
    });
    // Host approves VIEW-ONLY (least privilege denies control, clipboard, fileTransfer)
    const approved = await connReqService.respondToRequest(userA, req.id, {
      decision: 'approve',
      grantedCapabilities: {
        view: true,
        control: false,
        clipboard: false,
        fileTransfer: false,
        multiMonitor: false,
      },
    });
    const sessionId = approved.session!.id;

    // Boundaries 12, 13, 14: independent permission checks fail loudly for denied capabilities
    expect(() =>
      sessionsService.assertParticipantAuthorized(sessionId, viewer.dev.deviceUuid, 'view'),
    ).not.toThrow();
    expect(() =>
      sessionsService.assertParticipantAuthorized(sessionId, viewer.dev.deviceUuid, 'control'),
    ).toThrow(/control/i);
    expect(() =>
      sessionsService.assertParticipantAuthorized(sessionId, viewer.dev.deviceUuid, 'clipboard'),
    ).toThrow(/clipboard/i);
    expect(() =>
      sessionsService.assertParticipantAuthorized(sessionId, viewer.dev.deviceUuid, 'fileTransfer'),
    ).toThrow(/fileTransfer/i);

    // Boundary 10: TURN credential expiry rejected + non-participant TURN refresh rejected
    const expiredTurn = relayService.issueSessionTurnCredentials(
      sessionId,
      10,
      Math.floor(Date.now() / 1000) - 60,
    );
    const turnUser = expiredTurn.iceServers.find((i) => i.username)!;
    expect(relayService.verifyTurnCredential(turnUser.username!, turnUser.credential!)).toBe(false);
    expect(() =>
      sessionsService.refreshTurnForParticipant(sessionId, userC, attacker.dev.deviceUuid),
    ).toThrow(/not an authorized participant/i);

    // Boundary 9 & 11: Live WebSocket checks for signaling session hijack, SDP tamper, and media proxy rejection
    const wsUrl = `ws://127.0.0.1:${appPort}/v1/ws`;
    const attWs = await wsChallenge(wsUrl);
    const now = Math.floor(Date.now() / 1000);
    attWs.ws.send(
      JSON.stringify({
        type: 'auth.verify',
        payload: {
          deviceUuid: attacker.dev.deviceUuid,
          timestampUnix: now,
          nonce: attWs.nonce,
          signatureB64: signPop(
            attacker.kp,
            attacker.dev.publicDeviceId,
            attacker.dev.keyId,
            'websocket_connect',
            now,
            attWs.nonce,
          ),
        },
      }),
    );
    const attOk = await nextWsMsg(attWs.ws);
    expect(attOk.type).toBe('auth.ok');

    // Attacker tries joining/injecting ICE candidate into Alice<->Bob session
    const injectErrPromise = nextWsMsg(attWs.ws);
    attWs.ws.send(
      JSON.stringify({
        type: 'signal.ice.candidate',
        sessionId,
        payload: { candidate: 'candidate:fake' },
      }),
    );
    const injectErr = await injectErrPromise;
    expect(injectErr.type).toBe('signal.error');
    expect(injectErr.payload.code).toBe('UNAUTHORIZED_SESSION_ACTION');

    // Attacker attempts sending desktop video frames over signaling socket -> blocked
    const mediaErrPromise = nextWsMsg(attWs.ws);
    attWs.ws.send(JSON.stringify({ type: 'video.frame', sessionId, payload: { bytes: 'abc' } }));
    const mediaErr = await mediaErrPromise;
    expect(mediaErr.payload.code).toBe('MEDIA_PROXY_FORBIDDEN');
    attWs.ws.close();

    // Tampered SDP signature over valid participant socket is rejected (ADR-007)
    const viewerWs = await wsChallenge(wsUrl);
    viewerWs.ws.send(
      JSON.stringify({
        type: 'auth.verify',
        payload: {
          deviceUuid: viewer.dev.deviceUuid,
          timestampUnix: now,
          nonce: viewerWs.nonce,
          signatureB64: signPop(
            viewer.kp,
            viewer.dev.publicDeviceId,
            viewer.dev.keyId,
            'websocket_connect',
            now,
            viewerWs.nonce,
          ),
        },
      }),
    );
    await nextWsMsg(viewerWs.ws);

    const fp = 'AA:BB:CC:DD:EE:FF';
    const goodSdpCanon = canonicalSdpAttestationPayload({
      sessionId,
      role: 'viewer',
      dtlsFingerprintSha256: fp,
      sigNonce: 's1',
    });
    const goodSig = cryptoSign(
      null,
      Buffer.from(goodSdpCanon, 'utf8'),
      viewer.kp.privateKey,
    ).toString('base64');
    const sdpErrPromise = nextWsMsg(viewerWs.ws);
    viewerWs.ws.send(
      JSON.stringify({
        type: 'signal.sdp.offer',
        sessionId,
        payload: {
          sdp: 'v=0\r\na=fingerprint:sha-256 AB:BB:CC:DD:EE:FF\r\n', // 1-char MITM mutation!
          dtlsFingerprintSha256: fp,
          sigNonce: 's1',
          ed25519Sig: goodSig,
        },
      }),
    );
    const sdpErr = await sdpErrPromise;
    expect(sdpErr.payload.code).toBe('INVALID_SDP_ATTESTATION');
    viewerWs.ws.close();
  });

  it('15, 16 & 17. Enforces session teardown, host disconnect, and active-session revocation kick', async () => {
    const host = await registerOnlineDevice(userA, 'Host Session');
    const viewer = await registerOnlineDevice(userB, 'Viewer Session');

    // Session #1: Host immediate disconnect revokes temporary authorization immediately
    const r1 = await connReqService.createRequest(userB, {
      requesterDeviceUuid: viewer.dev.deviceUuid,
      targetPublicDeviceId: host.dev.publicDeviceId,
      requestedCapabilities: { view: true },
    });
    const a1 = await connReqService.respondToRequest(userA, r1.id, {
      decision: 'approve',
      grantedCapabilities: { view: true },
    });
    const s1Id = a1.session!.id;
    await sessionsService.terminateSessionByUser(s1Id, userA, 'host_kill_switch');
    expect(() => sessionsService.assertParticipantAuthorized(s1Id, viewer.dev.deviceUuid)).toThrow(
      /ended or been terminated/i,
    );

    // Session #2: Revoking a device mid-session auto-terminates active session & kicks live WebSocket (close 4003)
    const wsUrl = `ws://127.0.0.1:${appPort}/v1/ws`;
    const viewerWs = await wsChallenge(wsUrl);
    const now = Math.floor(Date.now() / 1000);
    viewerWs.ws.send(
      JSON.stringify({
        type: 'auth.verify',
        payload: {
          deviceUuid: viewer.dev.deviceUuid,
          timestampUnix: now,
          nonce: viewerWs.nonce,
          signatureB64: signPop(
            viewer.kp,
            viewer.dev.publicDeviceId,
            viewer.dev.keyId,
            'websocket_connect',
            now,
            viewerWs.nonce,
          ),
        },
      }),
    );
    await nextWsMsg(viewerWs.ws);

    const r2 = await connReqService.createRequest(userB, {
      requesterDeviceUuid: viewer.dev.deviceUuid,
      targetPublicDeviceId: host.dev.publicDeviceId,
      requestedCapabilities: { view: true },
    });
    const a2 = await connReqService.respondToRequest(userA, r2.id, {
      decision: 'approve',
      grantedCapabilities: { view: true },
    });
    const s2Id = a2.session!.id;

    const closeCodePromise = new Promise<number>((resolve) => {
      viewerWs.ws.once('close', (code) => resolve(code));
    });
    await devicesService.revokeDevice(userB, viewer.dev.deviceUuid);

    const closeCode = await closeCodePromise;
    expect(closeCode).toBe(4003);
    const endedS2 = sessionsService.getSessionForUser(s2Id, userA);
    expect(endedS2.status).toBe('force_terminated');
    expect(endedS2.terminationReason).toBe('device_revoked');
  });
});
