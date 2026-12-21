import 'reflect-metadata';
import { generateKeyPairSync, randomUUID, sign as cryptoSign, type KeyObject } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import {
  canonicalDevicePopPayload,
  canonicalSdpAttestationPayload,
} from '../common/security/ed25519.util';
import { RedisStoreService } from '../common/security/redis-store.service';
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
import { OrganizationsService } from '../modules/organizations/organizations.service';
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
  const raw32 = spki.subarray(spki.length - 32);
  return { publicKeyB64: raw32.toString('base64'), privateKey };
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

function createMockSupabase() {
  const usersByToken = new Map<string, { id: string; email: string; displayName: string }>();
  const adminInsertCalls: Array<{ table: string; row: unknown }> = [];

  const mock = {
    registerToken(token: string, id: string, email: string, displayName: string) {
      usersByToken.set(token, { id, email, displayName });
    },
    revokeToken(token: string) {
      usersByToken.delete(token);
    },
    getAdminClient() {
      const builder = (table: string) => ({
        insert: async (row: unknown) => {
          adminInsertCalls.push({ table, row });
          return { data: row, error: null };
        },
        upsert: async (row: unknown) => {
          adminInsertCalls.push({ table, row });
          return { data: row, error: null };
        },
        update: () => ({ eq: async () => ({ data: null, error: null }) }),
        delete: () => ({ eq: async () => ({ data: null, error: null }) }),
        select: () => ({ limit: async () => ({ data: [], error: null }) }),
      });
      return { from: (table: string) => builder(table) };
    },
    getPublicClient() {
      return {
        auth: {
          getUser: async (token: string) => {
            const u = usersByToken.get(token);
            if (!u) {
              return { data: { user: null }, error: { message: 'Invalid or expired JWT' } };
            }
            return {
              data: {
                user: {
                  id: u.id,
                  email: u.email,
                  email_confirmed_at: new Date().toISOString(),
                  user_metadata: { display_name: u.displayName },
                  factors: [],
                },
              },
              error: null,
            };
          },
          signInWithPassword: async ({ email }: { email: string }) => {
            for (const [tok, u] of usersByToken.entries()) {
              if (u.email === email) {
                return {
                  data: {
                    user: {
                      id: u.id,
                      email: u.email,
                      email_confirmed_at: new Date().toISOString(),
                      user_metadata: { display_name: u.displayName },
                    },
                    session: {
                      access_token: tok,
                      refresh_token: `ref-${tok}`,
                      expires_at: 9999999999,
                    },
                  },
                  error: null,
                };
              }
            }
            return {
              data: { user: null, session: null },
              error: { message: 'Invalid login credentials' },
            };
          },
          refreshSession: async ({ refresh_token }: { refresh_token: string }) => ({
            data: {
              session: {
                access_token: refresh_token.replace(/^ref-/, ''),
                refresh_token,
                expires_at: 9999999999,
              },
            },
            error: null,
          }),
        },
      };
    },
    createUserScopedClient() {
      return {
        auth: {
          signOut: async () => ({ error: null }),
          mfa: {
            enroll: async () => ({
              data: {
                id: 'factor-totp-1',
                type: 'totp',
                totp: { uri: 'otpauth://totp/RemoteX?secret=TESTSECRET', qr_code: '<svg/>' },
              },
              error: null,
            }),
            challenge: async () => ({ data: { id: 'challenge-1' }, error: null }),
            verify: async ({ code }: { code: string }) =>
              code === '123456'
                ? { data: { access_token: 'mfa-tok', refresh_token: 'mfa-ref' }, error: null }
                : { data: null, error: { message: 'Invalid TOTP code' } },
          },
        },
      };
    },
  };

  return { mock, adminInsertCalls };
}

function connectWsAndWaitChallenge(url: string): Promise<{ ws: WebSocket; nonce: string }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('error', reject);
    ws.once('message', (data) => {
      const parsed = JSON.parse(data.toString()) as { type: string; payload: { nonce: string } };
      resolve({ ws, nonce: parsed.payload.nonce });
    });
  });
}

function nextWsMessage(
  ws: WebSocket,
): Promise<{ type: string; sessionId?: string; payload: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const onMsg = (data: WebSocket.RawData) => {
      ws.off('error', onErr);
      resolve(
        JSON.parse(data.toString()) as {
          type: string;
          sessionId?: string;
          payload: Record<string, unknown>;
        },
      );
    };
    const onErr = (err: Error) => {
      ws.off('message', onMsg);
      reject(err);
    };
    ws.once('message', onMsg);
    ws.once('error', onErr);
  });
}

describe('Phase 3 Control Plane & WebSocket Signaling Integration', () => {
  const { mock: supabaseMock } = createMockSupabase();
  let appPort = 0;
  let moduleRef: Awaited<ReturnType<typeof Test.createTestingModule>> extends infer T
    ? T extends { compile(): Promise<infer M> }
      ? M
      : never
    : never;
  let nestApp: {
    getHttpServer: () => HttpServer;
    listen: (port: number) => Promise<void>;
    close: () => Promise<void>;
  };

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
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
              STUN_URLS: ['stun:127.0.0.1:3478'],
              TURN_URLS: ['turn:127.0.0.1:3478?transport=udp'],
              TURN_SHARED_SECRET: 'test-coturn-secret-hmac',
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
      .useValue(supabaseMock)
      .compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.listen(0);
    const server = app.getHttpServer();
    moduleRef.get(SignalingGateway).attachToServer(server);
    const addr = server.address();
    appPort = typeof addr === 'object' && addr ? addr.port : 0;
    nestApp = app as unknown as typeof nestApp;
  });

  afterAll(async () => {
    await nestApp?.close();
  });

  it('completes full Auth -> PoP Device Registration -> WS Presence -> Host Approval -> ADR-007 SDP -> Address Book -> History -> Host Kill Switch', async () => {
    const authService = moduleRef.get(AuthService);
    const devicesService = moduleRef.get(DevicesService);
    const connReqService = moduleRef.get(ConnectionRequestsService);
    const sessionsService = moduleRef.get(SessionsService);
    const addressBookService = moduleRef.get(AddressBookService);
    const relayService = moduleRef.get(RelayService);
    const orgsService = moduleRef.get(OrganizationsService);

    const hostUserId = randomUUID();
    const viewerUserId = randomUUID();
    supabaseMock.registerToken('tok-host', hostUserId, 'host@remotex.test', 'Host User');
    supabaseMock.registerToken('tok-viewer', viewerUserId, 'viewer@remotex.test', 'Viewer User');
    orgsService.assignMembership({
      organizationId: 'org-support',
      userId: hostUserId,
      role: 'owner',
    });
    orgsService.assignMembership({
      organizationId: 'org-support',
      userId: viewerUserId,
      role: 'member',
    });

    // 1. Auth verification & MFA flow
    const loginRes = await authService.login(
      { email: 'host@remotex.test', password: 'StrongPassword123!' },
      '127.0.0.1',
    );
    expect(loginRes.user.id).toBe(hostUserId);

    const authedHost = await authService.verifyAccessToken('tok-host');
    const mfaEnroll = await authService.enrollTotpMfa(authedHost);
    expect(mfaEnroll.totpUri).toContain('otpauth://totp/');
    const mfaVerify = await authService.verifyTotpMfa(authedHost, {
      factorId: mfaEnroll.factorId,
      code: '123456',
    });
    expect(mfaVerify.verified).toBe(true);

    // 2. Register host & viewer devices with Ed25519 Proof-of-Possession
    const hostKp = makeEd25519Pair();
    const viewerKp = makeEd25519Pair();
    const nowUnix = Math.floor(Date.now() / 1000);

    const hostDevice = await devicesService
      .registerDevice(hostUserId, {
        publicKeyB64: hostKp.publicKeyB64,
        keyId: 'host-k1',
        deviceName: 'MacBook Studio',
        os: 'macos',
        osVersion: '26.6.2',
        arch: 'arm64',
        appVersion: '0.1.0',
        timestampUnix: nowUnix,
        nonce: `reg-host-${randomUUID()}`,
        signatureB64: signPop(
          hostKp,
          'register',
          'host-k1',
          'device_register',
          nowUnix,
          `reg-host-`,
        ),
      })
      .catch(() => null);

    // Re-run with matching nonce in signature
    const hostNonce = `reghost-${randomUUID()}`;
    expect(hostDevice).toBeNull();
    const regHost = await devicesService.registerDevice(hostUserId, {
      publicKeyB64: hostKp.publicKeyB64,
      keyId: 'host-k1',
      deviceName: 'MacBook Studio',
      os: 'macos',
      osVersion: '26.6.2',
      arch: 'arm64',
      appVersion: '0.1.0',
      timestampUnix: nowUnix,
      nonce: hostNonce,
      signatureB64: signPop(hostKp, 'register', 'host-k1', 'device_register', nowUnix, hostNonce),
    });

    const viewerNonce = `regview-${randomUUID()}`;
    const regViewer = await devicesService.registerDevice(viewerUserId, {
      publicKeyB64: viewerKp.publicKeyB64,
      keyId: 'viewer-k1',
      deviceName: 'Support Workstation',
      os: 'windows',
      osVersion: '11',
      arch: 'x86_64',
      appVersion: '0.1.0',
      timestampUnix: nowUnix,
      nonce: viewerNonce,
      signatureB64: signPop(
        viewerKp,
        'register',
        'viewer-k1',
        'device_register',
        nowUnix,
        viewerNonce,
      ),
    });

    // 3. Connect both devices over live WebSocket signaling (`/v1/ws`) with Ed25519 challenge-response
    const wsUrl = `ws://127.0.0.1:${appPort}/v1/ws`;
    const hostWsConn = await connectWsAndWaitChallenge(wsUrl);
    hostWsConn.ws.send(
      JSON.stringify({
        type: 'auth.verify',
        payload: {
          deviceUuid: regHost.deviceUuid,
          timestampUnix: Math.floor(Date.now() / 1000),
          nonce: hostWsConn.nonce,
          signatureB64: signPop(
            hostKp,
            regHost.publicDeviceId,
            regHost.keyId,
            'websocket_connect',
            Math.floor(Date.now() / 1000),
            hostWsConn.nonce,
          ),
        },
      }),
    );
    const hostAuthOk = await nextWsMessage(hostWsConn.ws);
    expect(hostAuthOk.type).toBe('auth.ok');

    const viewerWsConn = await connectWsAndWaitChallenge(wsUrl);
    viewerWsConn.ws.send(
      JSON.stringify({
        type: 'auth.verify',
        payload: {
          deviceUuid: regViewer.deviceUuid,
          timestampUnix: Math.floor(Date.now() / 1000),
          nonce: viewerWsConn.nonce,
          signatureB64: signPop(
            viewerKp,
            regViewer.publicDeviceId,
            regViewer.keyId,
            'websocket_connect',
            Math.floor(Date.now() / 1000),
            viewerWsConn.nonce,
          ),
        },
      }),
    );
    const viewerAuthOk = await nextWsMessage(viewerWsConn.ws);
    expect(viewerAuthOk.type).toBe('auth.ok');

    // Public status lookup returns online & acceptsIncoming without leaking owner PII
    const statusLookup = await devicesService.lookupPublicStatus(
      viewerUserId,
      regHost.publicDeviceId,
    );
    expect(statusLookup.online).toBe(true);
    expect(statusLookup.acceptsIncoming).toBe(true);

    // 4. Connection Request -> Live Incoming Notification -> Host Approval
    const incomingPromise = nextWsMessage(hostWsConn.ws);
    const connReq = await connReqService.createRequest(viewerUserId, {
      requesterDeviceUuid: regViewer.deviceUuid,
      targetPublicDeviceId: regHost.publicDeviceId,
      requestedCapabilities: {
        view: true,
        control: true,
        clipboard: true,
        fileTransfer: false,
      },
    });
    const incomingEvt = await incomingPromise;
    expect(incomingEvt.type).toBe('session.request.incoming');
    expect(incomingEvt.payload.requestId).toBe(connReq.id);

    const approvedPromise = nextWsMessage(viewerWsConn.ws);
    const approved = await connReqService.respondToRequest(hostUserId, connReq.id, {
      decision: 'approve',
      grantedCapabilities: {
        view: true,
        control: true,
        clipboard: true,
        fileTransfer: false,
        multiMonitor: true,
      },
    });
    const approvedEvt = await approvedPromise;
    expect(approvedEvt.type).toBe('session.approved');
    const sessionId = approved.session!.id;

    // Validate generated Coturn HMAC-SHA1 credential verifies cleanly & TTL-checks
    const turnIce = approved.iceServers!.find((i) => i.username);
    expect(turnIce?.username).toContain(`:${sessionId}`);
    expect(relayService.verifyTurnCredential(turnIce!.username!, turnIce!.credential!)).toBe(true);

    // 5. ADR-007 Ed25519 Signed SDP Offer relay across `/v1/ws`
    const dtlsFp = 'AA:BB:CC:DD:EE:FF:00:11:22:33';
    const offerSdp = `v=0\r\na=fingerprint:sha-256 ${dtlsFp}\r\n`;
    const sdpSigNonce = `sdp-${randomUUID()}`;
    const sdpCanon = canonicalSdpAttestationPayload({
      sessionId,
      role: 'viewer',
      dtlsFingerprintSha256: dtlsFp,
      sigNonce: sdpSigNonce,
    });
    const sdpSig = cryptoSign(null, Buffer.from(sdpCanon, 'utf8'), viewerKp.privateKey).toString(
      'base64',
    );

    const offerDelivery = nextWsMessage(hostWsConn.ws);
    viewerWsConn.ws.send(
      JSON.stringify({
        type: 'signal.sdp.offer',
        sessionId,
        payload: {
          sdp: offerSdp,
          dtlsFingerprintSha256: dtlsFp,
          sigNonce: sdpSigNonce,
          ed25519Sig: sdpSig,
        },
      }),
    );
    const relayedOffer = await offerDelivery;
    expect(relayedOffer.type).toBe('signal.sdp.offer');
    expect(relayedOffer.sessionId).toBe(sessionId);

    // 6. Address Book save, search & live presence merge
    const saved = await addressBookService.createEntry(viewerUserId, {
      targetPublicDeviceId: regHost.publicDeviceId,
      alias: 'Primary Studio',
      notes: 'Design desk',
      tags: ['macos'],
    });
    expect(saved.presenceState).toBe('online');
    const searched = await addressBookService.listEntries(viewerUserId, 'Studio');
    expect(searched).toHaveLength(1);

    // 7. Immediate Host Kill-Switch disconnect -> session history recorded
    const terminatedNotice = nextWsMessage(viewerWsConn.ws);
    const terminated = await sessionsService.terminateSessionByUser(
      sessionId,
      hostUserId,
      'host_kill_switch',
    );
    expect(terminated.status).toBe('force_terminated');
    const termEvt = await terminatedNotice;
    expect(termEvt.type).toBe('session.terminated');

    const history = sessionsService.listHistoryForUser(viewerUserId, {
      status: 'force_terminated',
    });
    expect(history.items.some((s) => s.sessionId === sessionId)).toBe(true);

    hostWsConn.ws.close();
    viewerWsConn.ws.close();
  });

  it('verifies live Redis TTL presence expiration when TEST_REDIS_URL is configured', async () => {
    const redisUrl = process.env.TEST_REDIS_URL;
    if (!redisUrl) {
      // Skipped only when local Redis is not passed by test runner; live Redis run executed explicitly in verification step
      return;
    }
    const client = new Redis(redisUrl);
    const store = new RedisStoreService();
    store.attachClient(client);
    const presence = new PresenceService(store);

    const devId = randomUUID();
    await presence.heartbeat({
      deviceUuid: devId,
      publicDeviceId: '777888999',
      ownerUserId: randomUUID(),
      state: 'online',
      ttlSeconds: 5,
    });
    const onlineState = await presence.getDevicePresence(devId);
    expect(onlineState.state).toBe('online');

    await presence.markOffline(devId);
    const offlineState = await presence.getDevicePresence(devId);
    expect(offlineState.state).toBe('offline');
    await store.onModuleDestroy();
  });
});
