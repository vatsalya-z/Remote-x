import 'reflect-metadata';
import { execFile } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign as cryptoSign, type KeyObject } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { RequestContextMiddleware } from '../common/middleware/request-context.middleware';
import {
  canonicalDevicePopPayload,
  canonicalSdpAttestationPayload,
} from '../common/security/ed25519.util';
import { RateLimiterService } from '../common/security/rate-limiter.service';
import { RedisStoreService } from '../common/security/redis-store.service';
import { SecurityModule } from '../common/security/security.module';
import { AuditModule } from '../modules/audit/audit.module';
import { AuditService } from '../modules/audit/audit.service';
import { AuthModule } from '../modules/auth/auth.module';
import { ConnectionRequestsModule } from '../modules/connection-requests/connection-requests.module';
import { ConnectionRequestsService } from '../modules/connection-requests/connection-requests.service';
import { DevicesModule } from '../modules/devices/devices.module';
import { DevicesService } from '../modules/devices/devices.service';
import { HealthModule } from '../modules/health/health.module';
import { HealthService } from '../modules/health/health.service';
import { MetricsModule } from '../modules/metrics/metrics.module';
import { MetricsService } from '../modules/metrics/metrics.service';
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

const execFileAsync = promisify(execFile);

const REDIS_BIN = existsSync('/opt/homebrew/bin/redis-server')
  ? '/opt/homebrew/bin/redis-server'
  : 'redis-server';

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
  const payload = canonicalDevicePopPayload({ deviceId, keyId, purpose, timestampUnix, nonce });
  return cryptoSign(null, Buffer.from(payload, 'utf8'), kp.privateKey).toString('base64');
}

function signSdp(
  kp: TestKeyPair,
  sessionId: string,
  role: 'host' | 'viewer',
  dtlsFingerprintSha256: string,
  sigNonce: string,
): string {
  const payload = canonicalSdpAttestationPayload({
    sessionId,
    role,
    dtlsFingerprintSha256,
    sigNonce,
  });
  return cryptoSign(null, Buffer.from(payload, 'utf8'), kp.privateKey).toString('base64');
}

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error('Could not bind free port')));
      }
    });
    srv.on('error', reject);
  });
}

async function startEphemeralRedis(port: number): Promise<ChildProcess> {
  const proc = spawn(REDIS_BIN, [
    '--port',
    String(port),
    '--bind',
    '127.0.0.1',
    '--save',
    '',
    '--appendonly',
    'no',
    '--loglevel',
    'warning',
  ]);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Redis failed to start in time')), 5000);
    const probe = () => {
      const sock = createServer();
      sock.close();
      import('node:net').then(({ createConnection }) => {
        const conn = createConnection({ host: '127.0.0.1', port }, () => {
          conn.end();
          clearTimeout(timer);
          resolve();
        });
        conn.on('error', () => {
          conn.destroy();
          setTimeout(probe, 50);
        });
      });
    };
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`redis-server exited early with code ${code}`));
    });
    probe();
  });
  return proc;
}

async function stopRedis(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    const killTimer = setTimeout(() => {
      proc.kill('SIGKILL');
      resolve();
    }, 2000);
    proc.once('exit', () => {
      clearTimeout(killTimer);
      resolve();
    });
    proc.kill('SIGTERM');
  });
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

function waitForMessageType(
  ws: WebSocket,
  expectedType: string,
  timeoutMs = 3000,
): Promise<{ type: string; sessionId?: string; payload: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for WS message type=${expectedType}`)),
      timeoutMs,
    );
    const onMsg = (data: WebSocket.RawData) => {
      const parsed = JSON.parse(data.toString()) as {
        type: string;
        sessionId?: string;
        payload: Record<string, unknown>;
      };
      if (parsed.type === expectedType) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(parsed);
      }
    };
    ws.on('message', onMsg);
  });
}

function createSharedMockSupabase() {
  return {
    checkHealth: async () => ({
      reachable: true,
      statusCode: 200,
      schemaApplied: true,
      detail: 'Mock Supabase healthy for Phase 8 HA suite.',
    }),
    getAdminClient() {
      return {
        from: () => ({
          insert: async (row: unknown) => ({ data: row, error: null }),
          upsert: async (row: unknown) => ({ data: row, error: null }),
          update: () => ({ eq: async () => ({ data: null, error: null }) }),
          delete: () => ({ eq: async () => ({ data: null, error: null }) }),
          select: () => ({ limit: async () => ({ data: [], error: null }) }),
        }),
      };
    },
    getPublicClient() {
      return { auth: { getUser: async () => ({ data: { user: null }, error: null }) } };
    },
    createUserScopedClient() {
      return { auth: { signOut: async () => ({ error: null }) } };
    },
  };
}

interface ApiInstance {
  moduleRef: TestingModule;
  port: number;
  close: () => Promise<void>;
  gateway: SignalingGateway;
  healthService: HealthService;
  redisStore: RedisStoreService;
  relayService: RelayService;
  metricsService: MetricsService;
  presenceService: PresenceService;
}

async function createApiInstance(params: {
  instanceId: string;
  region: 'ap-south-1' | 'ap-southeast-1';
  redisUrl: string;
  supabaseMock: ReturnType<typeof createSharedMockSupabase>;
  sharedDb?: {
    devices: DevicesService;
    sessions: SessionsService;
    audit: AuditService;
    orgs: OrganizationsService;
    connReqs: ConnectionRequestsService;
  };
}): Promise<ApiInstance> {
  const builder = Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [
          () => ({
            NODE_ENV: 'test',
            APP_VERSION: '0.1.0',
            PORT: 0,
            REMOTEX_REGION: params.region,
            REMOTEX_INSTANCE_ID: params.instanceId,
            REDIS_URL: params.redisUrl,
            SUPABASE_URL: 'https://example.supabase.co',
            SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
            SUPABASE_SECRET_KEY: 'sb_secret_test',
            STUN_URLS: ['stun:127.0.0.1:3478'],
            TURN_URLS: [],
            TURN_SHARED_SECRET: 'phase8-test-turn-hmac-secret',
            TURN_CREDENTIAL_TTL_SECONDS: 600,
            CORS_ORIGINS: ['http://localhost:1420'],
          }),
        ],
      }),
      SecurityModule,
      SupabaseModule,
      AuditModule,
      MetricsModule,
      OrganizationsModule,
      NotificationsModule,
      PresenceModule,
      RelayModule,
      HealthModule,
      AuthModule,
      DevicesModule,
      SessionsModule,
      ConnectionRequestsModule,
      SignalingModule,
    ],
  })
    .overrideProvider(SupabaseService)
    .useValue(params.supabaseMock);

  // Simulate shared durable PostgreSQL state across separate API/WS containers
  if (params.sharedDb) {
    builder
      .overrideProvider(DevicesService)
      .useValue(params.sharedDb.devices)
      .overrideProvider(SessionsService)
      .useValue(params.sharedDb.sessions)
      .overrideProvider(AuditService)
      .useValue(params.sharedDb.audit)
      .overrideProvider(OrganizationsService)
      .useValue(params.sharedDb.orgs)
      .overrideProvider(ConnectionRequestsService)
      .useValue(params.sharedDb.connReqs);
  }

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api/v1');
  const mw = new RequestContextMiddleware(
    moduleRef.get(ConfigService),
    moduleRef.get(MetricsService),
  );
  app.use(mw.use.bind(mw));
  await app.listen(0);
  const server = app.getHttpServer() as HttpServer;
  const gateway = moduleRef.get(SignalingGateway);
  gateway.attachToServer(server);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    moduleRef,
    port,
    gateway,
    healthService: moduleRef.get(HealthService),
    redisStore: moduleRef.get(RedisStoreService),
    relayService: moduleRef.get(RelayService),
    metricsService: moduleRef.get(MetricsService),
    presenceService: moduleRef.get(PresenceService),
    close: async () => {
      await app.close();
    },
  };
}

describe('Phase 8 HA, Multi-Instance Signaling, TURN Failover, Outage Degradation & DR Drill', () => {
  let redisPort = 0;
  let redisProc: ChildProcess | null = null;
  let inst1: ApiInstance;
  let inst2: ApiInstance;
  const supabaseMock = createSharedMockSupabase();

  beforeAll(async () => {
    redisPort = await findFreePort();
    redisProc = await startEphemeralRedis(redisPort);
    const redisUrl = `redis://127.0.0.1:${redisPort}`;

    inst1 = await createApiInstance({
      instanceId: 'ap-south-1-api-1',
      region: 'ap-south-1',
      redisUrl,
      supabaseMock,
    });

    inst2 = await createApiInstance({
      instanceId: 'ap-south-1-api-2',
      region: 'ap-south-1',
      redisUrl,
      supabaseMock,
      sharedDb: {
        devices: inst1.moduleRef.get(DevicesService),
        sessions: inst1.moduleRef.get(SessionsService),
        audit: inst1.moduleRef.get(AuditService),
        orgs: inst1.moduleRef.get(OrganizationsService),
        connReqs: inst1.moduleRef.get(ConnectionRequestsService),
      },
    });

    // Ensure both Redis subscriber clients finished SUBSCRIBE on `remotex:ws:wakeup`
    await new Promise((r) => setTimeout(r, 150));
  });

  afterAll(async () => {
    await inst1?.close();
    await inst2?.close();
    await stopRedis(redisProc);
  });

  it('serves /health/live, /health/ready (200 -> 503 on draining), request headers, and Prometheus latency histogram', async () => {
    const liveRes = await fetch(`http://127.0.0.1:${inst1.port}/api/v1/health/live`, {
      headers: { 'X-Request-Id': 'req-phase8-test-1' },
    });
    expect(liveRes.status).toBe(200);
    expect(liveRes.headers.get('x-request-id')).toBe('req-phase8-test-1');
    expect(liveRes.headers.get('x-remotex-region')).toBe('ap-south-1');
    expect(liveRes.headers.get('x-remotex-instance')).toBe('ap-south-1-api-1');
    const liveBody = (await liveRes.json()) as { status: string; instanceId: string };
    expect(liveBody.status).toBe('alive');
    expect(liveBody.instanceId).toBe('ap-south-1-api-1');

    const readyOkRes = await fetch(`http://127.0.0.1:${inst1.port}/api/v1/health/ready`);
    expect(readyOkRes.status).toBe(200);
    const readyOkBody = (await readyOkRes.json()) as {
      status: string;
      checks: { redis: { connected: boolean; mode: string } };
    };
    expect(readyOkBody.status).toBe('ready');
    expect(readyOkBody.checks.redis.connected).toBe(true);
    expect(readyOkBody.checks.redis.mode).toBe('redis');

    inst1.healthService.setDraining(true);
    const readyDrainRes = await fetch(`http://127.0.0.1:${inst1.port}/api/v1/health/ready`);
    expect(readyDrainRes.status).toBe(503);
    const readyDrainBody = (await readyDrainRes.json()) as { status: string };
    expect(readyDrainBody.status).toBe('draining');
    inst1.healthService.setDraining(false);

    const prom = inst1.metricsService.renderPrometheusText();
    expect(prom).toContain('remotex_http_request_duration_ms_bucket{le="25"}');
    expect(prom).toContain('remotex_redis_connected 1');
    expect(prom).toContain('remotex_turn_region_healthy{region="ap-south-1"} 1');
  });

  it('routes ADR-007 SDP/ICE across 2 separate NestJS instances via Redis mailbox, handles drain (1012), reconnect buffer, and ownership fencing', async () => {
    const devices = inst1.moduleRef.get(DevicesService);
    const connReqs = inst1.moduleRef.get(ConnectionRequestsService);
    const orgs = inst1.moduleRef.get(OrganizationsService);

    const hostUserId = randomUUID();
    const viewerUserId = randomUUID();
    orgs.assignMembership({ organizationId: 'org-ha', userId: hostUserId, role: 'owner' });
    orgs.assignMembership({ organizationId: 'org-ha', userId: viewerUserId, role: 'member' });

    const hostKp = makeEd25519Pair();
    const viewerKp = makeEd25519Pair();
    const now = Math.floor(Date.now() / 1000);

    const hostNonce = `regh-${randomUUID()}`;
    const regHost = await devices.registerDevice(hostUserId, {
      publicKeyB64: hostKp.publicKeyB64,
      keyId: 'hk1',
      deviceName: 'HA Host',
      os: 'macos',
      osVersion: '26.6.2',
      arch: 'arm64',
      appVersion: '0.1.0',
      timestampUnix: now,
      nonce: hostNonce,
      signatureB64: signPop(hostKp, 'register', 'hk1', 'device_register', now, hostNonce),
    });

    const viewerNonce = `regv-${randomUUID()}`;
    const regViewer = await devices.registerDevice(viewerUserId, {
      publicKeyB64: viewerKp.publicKeyB64,
      keyId: 'vk1',
      deviceName: 'HA Viewer',
      os: 'linux',
      osVersion: '24.04',
      arch: 'x86_64',
      appVersion: '0.1.0',
      timestampUnix: now,
      nonce: viewerNonce,
      signatureB64: signPop(viewerKp, 'register', 'vk1', 'device_register', now, viewerNonce),
    });

    // Connect Host -> Instance #1, Viewer -> Instance #2
    const hostConn1 = await connectWsAndWaitChallenge(`ws://127.0.0.1:${inst1.port}/v1/ws`);
    const t1 = Math.floor(Date.now() / 1000);
    hostConn1.ws.send(
      JSON.stringify({
        type: 'auth.verify',
        payload: {
          deviceUuid: regHost.deviceUuid,
          timestampUnix: t1,
          nonce: hostConn1.nonce,
          signatureB64: signPop(
            hostKp,
            regHost.publicDeviceId,
            regHost.keyId,
            'websocket_connect',
            t1,
            hostConn1.nonce,
          ),
        },
      }),
    );
    const hostAuth1 = await waitForMessageType(hostConn1.ws, 'auth.ok');
    expect(hostAuth1.payload.instanceId).toBe('ap-south-1-api-1');

    const viewerConn2 = await connectWsAndWaitChallenge(`ws://127.0.0.1:${inst2.port}/v1/ws`);
    const t2 = Math.floor(Date.now() / 1000);
    viewerConn2.ws.send(
      JSON.stringify({
        type: 'auth.verify',
        payload: {
          deviceUuid: regViewer.deviceUuid,
          timestampUnix: t2,
          nonce: viewerConn2.nonce,
          signatureB64: signPop(
            viewerKp,
            regViewer.publicDeviceId,
            regViewer.keyId,
            'websocket_connect',
            t2,
            viewerConn2.nonce,
          ),
        },
      }),
    );
    const viewerAuth2 = await waitForMessageType(viewerConn2.ws, 'auth.ok');
    expect(viewerAuth2.payload.instanceId).toBe('ap-south-1-api-2');

    // Create & approve authorized session
    const req = await connReqs.createRequest(viewerUserId, {
      requesterDeviceUuid: regViewer.deviceUuid,
      targetPublicDeviceId: regHost.publicDeviceId,
      requestedCapabilities: {
        view: true,
        control: false,
        clipboard: false,
        fileTransfer: false,
      },
    });
    const approval = await connReqs.respondToRequest(hostUserId, req.id, {
      decision: 'approve',
      grantedCapabilities: {
        view: true,
        control: false,
        clipboard: false,
        fileTransfer: false,
        multiMonitor: true,
      },
    });
    const sessionId = approval.session!.id;

    // Cross-instance ADR-007 SDP offer: Host (inst1) -> Redis mailbox+wakeup -> Viewer (inst2)
    const fp = 'AA:BB:CC:DD:EE:FF:00:11:22:33';
    const sdp = `v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=RemoteX\r\na=fingerprint:sha-256 ${fp}\r\n`;
    const sigNonce = `sdp-${randomUUID()}`;
    const offerWaiter = waitForMessageType(viewerConn2.ws, 'signal.sdp.offer');
    hostConn1.ws.send(
      JSON.stringify({
        type: 'signal.sdp.offer',
        sessionId,
        payload: {
          sdp,
          dtlsFingerprintSha256: fp,
          sigNonce,
          ed25519Sig: signSdp(hostKp, sessionId, 'host', fp, sigNonce),
        },
      }),
    );
    const deliveredOffer = await offerWaiter;
    expect(deliveredOffer.sessionId).toBe(sessionId);
    expect(deliveredOffer.payload.fromDeviceUuid).toBe(regHost.deviceUuid);

    // Graceful drain on Instance #1 -> Host receives server.draining + WS close 1012
    const drainNotice = waitForMessageType(hostConn1.ws, 'server.draining');
    const closeCodePromise = new Promise<number>((resolve) => {
      hostConn1.ws.once('close', (code) => resolve(code));
    });
    inst1.gateway.drainConnections(50);
    await drainNotice;
    expect(await closeCodePromise).toBe(1012);

    // While Host is reconnecting, Viewer sends an ICE candidate -> buffered in Redis TTL mailbox
    viewerConn2.ws.send(
      JSON.stringify({
        type: 'signal.ice.candidate',
        sessionId,
        payload: { candidate: 'candidate:1 1 UDP 2130706431 127.0.0.1 50000 typ host' },
      }),
    );
    await new Promise((r) => setTimeout(r, 80));

    // Host reconnects to Instance #2 -> receives buffered ICE candidate immediately
    const hostConn2 = await connectWsAndWaitChallenge(`ws://127.0.0.1:${inst2.port}/v1/ws`);
    const bufferedIceWaiter = waitForMessageType(hostConn2.ws, 'signal.ice.candidate');
    const t3 = Math.floor(Date.now() / 1000);
    hostConn2.ws.send(
      JSON.stringify({
        type: 'auth.verify',
        payload: {
          deviceUuid: regHost.deviceUuid,
          timestampUnix: t3,
          nonce: hostConn2.nonce,
          signatureB64: signPop(
            hostKp,
            regHost.publicDeviceId,
            regHost.keyId,
            'websocket_connect',
            t3,
            hostConn2.nonce,
          ),
        },
      }),
    );
    const bufferedIce = await bufferedIceWaiter;
    expect(String(bufferedIce.payload.candidate)).toContain('typ host');

    // Ownership fencing check: simulate stale Instance #1 socket close AFTER Instance #2 owns host
    const inst1OldToken = `ap-south-1-api-1:stale-${randomUUID()}`;
    const released = await inst1.redisStore.releaseSocketOwnerIfMatch(
      regHost.deviceUuid,
      inst1OldToken,
    );
    expect(released).toBe(false);
    const presence = await inst2.presenceService.getDevicePresence(regHost.deviceUuid);
    expect(presence.state).toBe('online');

    // 1x session.approved notification + 1x ADR-007 signal.sdp.offer routed via Redis mailbox
    expect(inst1.metricsService.renderPrometheusText()).toContain(
      'remotex_ws_cross_instance_routes_total 2',
    );

    hostConn2.ws.close();
    viewerConn2.ws.close();
  });

  it('degrades gracefully when Redis is unavailable without failing rate-limited operations', async () => {
    const deadPort = await findFreePort();
    const deadModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ REDIS_URL: `redis://127.0.0.1:${deadPort}` })],
        }),
        SecurityModule,
      ],
    }).compile();

    const store = deadModule.get(RedisStoreService);
    const limiter = deadModule.get(RateLimiterService);
    const health = await store.pingHealth();
    expect(health.connected).toBe(false);
    expect(health.mode).toBe('degraded_memory_fallback');

    // Must fall back cleanly to in-memory limiter and still enforce limits
    const r1 = await limiter.check('outage:test', 2, 30);
    const r2 = await limiter.check('outage:test', 2, 30);
    const r3 = await limiter.check('outage:test', 2, 30);
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);

    await deadModule.close();
  });

  it('fails over regional TURN allocations when primary is unhealthy/saturated and returns 503 when all exhausted', () => {
    const relay = inst1.relayService;
    relay.setRegionHealth('ap-south-1', { healthy: false });
    const fallbackBundle = relay.issueRegionalTurnCredentials({
      sessionId: 'sess-failover-1',
      preferredRegion: 'ap-south-1',
    });
    expect(fallbackBundle.region).toBe('ap-southeast-1');
    expect(fallbackBundle.failoverUsed).toBe(true);
    expect(inst1.metricsService.renderPrometheusText()).toContain('remotex_turn_failovers_total 1');

    // Saturate remaining regions
    relay.setRegionHealth('ap-southeast-1', { activeAllocations: 2000, maxAllocations: 2000 });
    relay.setRegionHealth('eu-central-1', { healthy: false });
    relay.setRegionHealth('us-east-1', { bandwidthMbps: 500, maxBandwidthMbps: 500 });
    expect(relay.hasHealthyRegion()).toBe(false);
    expect(() =>
      relay.issueRegionalTurnCredentials({
        sessionId: 'sess-exhausted',
        preferredRegion: 'ap-south-1',
      }),
    ).toThrow(ServiceUnavailableException);

    // Restore healthy state for any subsequent probes
    relay.setRegionHealth('ap-south-1', { healthy: true, activeAllocations: 0, bandwidthMbps: 0 });
    relay.setRegionHealth('ap-southeast-1', {
      healthy: true,
      activeAllocations: 0,
      bandwidthMbps: 0,
    });
    relay.setRegionHealth('eu-central-1', {
      healthy: true,
      activeAllocations: 0,
      bandwidthMbps: 0,
    });
    relay.setRegionHealth('us-east-1', { healthy: true, activeAllocations: 0, bandwidthMbps: 0 });
  });

  it('passes local backup/checksum/wipe/restore DR drill script', async () => {
    const workDir = mkdtempSync(join(tmpdir(), 'remotex-dr-drill-'));
    try {
      const scriptPath = join(process.cwd(), '../../infrastructure/scripts/backup-and-verify.sh');
      const { stdout } = await execFileAsync('bash', [scriptPath, '--local-drill', workDir]);
      const parsed = JSON.parse(stdout.trim()) as {
        mode: string;
        checksumVerified: boolean;
        rpoSeconds: number;
        rtoMs: number;
      };
      expect(parsed.mode).toBe('local_drill');
      expect(parsed.checksumVerified).toBe(true);
      expect(parsed.rpoSeconds).toBeGreaterThanOrEqual(0);
      expect(parsed.rtoMs).toBeGreaterThanOrEqual(0);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });
});
