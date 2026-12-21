/**
 * Reproducible local Phase 8 load & scalability benchmark harness.
 * Runs 3 synthetic workloads on loopback against 2 NestJS API/WS instances + ephemeral redis-server:
 *   A: 500 concurrent HTTP requests (concurrency 25) against /api/v1/health/live
 *   B: 40 concurrent Ed25519 WS devices (20 cross-instance sessions) exchanging ICE candidates + drain/reconnect recovery
 *   C: Redis coordination primitives (setNxEx, incrWithWindow, mailbox enqueue/drain) & TURN HMAC credential generation
 *
 * NOTE: Control-plane & signaling ONLY — does NOT measure live WebRTC video media bandwidth or multi-region WAN RTT.
 *
 * Usage: npx tsx scripts/phase8-load-benchmark.ts
 */
import 'reflect-metadata';
import { spawn, type ChildProcess } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign as cryptoSign, type KeyObject } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { createConnection, createServer } from 'node:net';
import { createRequire } from 'node:module';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';

// Resolve NestJS/ws packages from apps/api workspace node_modules
const apiRequire = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { ConfigModule, ConfigService } = apiRequire('@nestjs/config');
const { Test } = apiRequire('@nestjs/testing');
const WebSocket = apiRequire('ws');

import { RequestContextMiddleware } from '../apps/api/src/common/middleware/request-context.middleware';
import { canonicalDevicePopPayload } from '../apps/api/src/common/security/ed25519.util';
import { RedisStoreService } from '../apps/api/src/common/security/redis-store.service';
import { SecurityModule } from '../apps/api/src/common/security/security.module';
import { AuditModule } from '../apps/api/src/modules/audit/audit.module';
import { AuditService } from '../apps/api/src/modules/audit/audit.service';
import { AuthModule } from '../apps/api/src/modules/auth/auth.module';
import { ConnectionRequestsModule } from '../apps/api/src/modules/connection-requests/connection-requests.module';
import { ConnectionRequestsService } from '../apps/api/src/modules/connection-requests/connection-requests.service';
import { DevicesModule } from '../apps/api/src/modules/devices/devices.module';
import { DevicesService } from '../apps/api/src/modules/devices/devices.service';
import { HealthModule } from '../apps/api/src/modules/health/health.module';
import { MetricsModule } from '../apps/api/src/modules/metrics/metrics.module';
import { MetricsService } from '../apps/api/src/modules/metrics/metrics.service';
import { NotificationsModule } from '../apps/api/src/modules/notifications/notifications.module';
import { OrganizationsModule } from '../apps/api/src/modules/organizations/organizations.module';
import { OrganizationsService } from '../apps/api/src/modules/organizations/organizations.service';
import { PresenceModule } from '../apps/api/src/modules/presence/presence.module';
import { RelayModule } from '../apps/api/src/modules/relay/relay.module';
import { RelayService } from '../apps/api/src/modules/relay/relay.service';
import { SessionsModule } from '../apps/api/src/modules/sessions/sessions.module';
import { SessionsService } from '../apps/api/src/modules/sessions/sessions.service';
import { SignalingGateway } from '../apps/api/src/modules/signaling/signaling.gateway';
import { SignalingModule } from '../apps/api/src/modules/signaling/signaling.module';
import { SupabaseModule } from '../apps/api/src/modules/supabase/supabase.module';
import { SupabaseService } from '../apps/api/src/modules/supabase/supabase.service';

const REDIS_BIN = '/opt/homebrew/bin/redis-server';

function percentiles(samples: number[]): { p50: number; p95: number; p99: number; max: number } {
  if (samples.length === 0) return { p50: 0, p95: 0, p99: 0, max: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (p: number) =>
    Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!.toFixed(2));
  return {
    p50: pick(0.5),
    p95: pick(0.95),
    p99: pick(0.99),
    max: Number(sorted[sorted.length - 1]!.toFixed(2)),
  };
}

function makeEd25519(): { publicKeyB64: string; privateKey: KeyObject } {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' }) as Buffer;
  return { publicKeyB64: spki.subarray(spki.length - 32).toString('base64'), privateKey };
}

function signPop(
  kp: { privateKey: KeyObject },
  deviceId: string,
  keyId: string,
  purpose: string,
  timestampUnix: number,
  nonce: string,
): string {
  const payload = canonicalDevicePopPayload({ deviceId, keyId, purpose, timestampUnix, nonce });
  return cryptoSign(null, Buffer.from(payload, 'utf8'), kp.privateKey).toString('base64');
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const a = s.address();
      if (a && typeof a === 'object') {
        const port = a.port;
        s.close(() => resolve(port));
      } else {
        s.close(() => reject(new Error('Failed to get free port')));
      }
    });
    s.on('error', reject);
  });
}

async function startRedis(port: number): Promise<ChildProcess> {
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
    const timer = setTimeout(() => reject(new Error('Redis startup timeout')), 5000);
    const probe = () => {
      const c = createConnection({ host: '127.0.0.1', port }, () => {
        c.end();
        clearTimeout(timer);
        resolve();
      });
      c.on('error', () => {
        c.destroy();
        setTimeout(probe, 40);
      });
    };
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`redis-server exited code=${code}`));
    });
    probe();
  });
  return proc;
}

async function stopRedis(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    const t = setTimeout(() => {
      proc.kill('SIGKILL');
      resolve();
    }, 2000);
    proc.once('exit', () => {
      clearTimeout(t);
      resolve();
    });
    proc.kill('SIGTERM');
  });
}

const mockSupabase = {
  checkHealth: async () => ({
    reachable: true,
    statusCode: 200,
    schemaApplied: true,
    detail: 'Benchmark mock',
  }),
  getAdminClient: () => ({
    from: () => ({
      insert: async (r: unknown) => ({ data: r, error: null }),
      upsert: async (r: unknown) => ({ data: r, error: null }),
      update: () => ({ eq: async () => ({ data: null, error: null }) }),
      delete: () => ({ eq: async () => ({ data: null, error: null }) }),
      select: () => ({ limit: async () => ({ data: [], error: null }) }),
    }),
  }),
  getPublicClient: () => ({
    auth: { getUser: async () => ({ data: { user: null }, error: null }) },
  }),
  createUserScopedClient: () => ({ auth: { signOut: async () => ({ error: null }) } }),
};

async function createNode(
  instanceId: string,
  redisUrl: string,
  shared?: {
    devices: DevicesService;
    sessions: SessionsService;
    audit: AuditService;
    orgs: OrganizationsService;
    connReqs: ConnectionRequestsService;
  },
) {
  let builder = Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [
          () => ({
            NODE_ENV: 'test',
            APP_VERSION: '0.1.0',
            PORT: 0,
            REMOTEX_REGION: 'ap-south-1',
            REMOTEX_INSTANCE_ID: instanceId,
            REDIS_URL: redisUrl,
            SUPABASE_URL: 'https://example.supabase.co',
            SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_bench',
            SUPABASE_SECRET_KEY: 'sb_secret_bench',
            STUN_URLS: ['stun:127.0.0.1:3478'],
            TURN_URLS: [],
            TURN_SHARED_SECRET: 'bench-turn-hmac-secret',
            TURN_CREDENTIAL_TTL_SECONDS: 600,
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
    .useValue(mockSupabase);

  if (shared) {
    builder = builder
      .overrideProvider(DevicesService)
      .useValue(shared.devices)
      .overrideProvider(SessionsService)
      .useValue(shared.sessions)
      .overrideProvider(AuditService)
      .useValue(shared.audit)
      .overrideProvider(OrganizationsService)
      .useValue(shared.orgs)
      .overrideProvider(ConnectionRequestsService)
      .useValue(shared.connReqs);
  }

  const ref = await builder.compile();
  const app = ref.createNestApplication({ logger: false });
  app.setGlobalPrefix('api/v1');
  const mw = new RequestContextMiddleware(ref.get(ConfigService), ref.get(MetricsService));
  app.use(mw.use.bind(mw));
  await app.listen(0);
  const server = app.getHttpServer() as HttpServer;
  const gateway = ref.get(SignalingGateway) as SignalingGateway;
  gateway.attachToServer(server);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return { ref, app, gateway, port };
}

function connectAuthedWs(
  port: number,
  deviceUuid: string,
  publicDeviceId: string,
  keyId: string,
  kp: { privateKey: KeyObject },
): Promise<{ ws: InstanceType<typeof WebSocket>; connectMs: number }> {
  const start = performance.now();
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/ws`);
    ws.once('error', reject);
    const onMsg = (raw: Buffer) => {
      const msg = JSON.parse(raw.toString()) as { type: string; payload: { nonce?: string } };
      if (msg.type === 'auth.challenge' && msg.payload.nonce) {
        const now = Math.floor(Date.now() / 1000);
        ws.send(
          JSON.stringify({
            type: 'auth.verify',
            payload: {
              deviceUuid,
              timestampUnix: now,
              nonce: msg.payload.nonce,
              signatureB64: signPop(
                kp,
                publicDeviceId,
                keyId,
                'websocket_connect',
                now,
                msg.payload.nonce,
              ),
            },
          }),
        );
      } else if (msg.type === 'auth.ok') {
        ws.off('message', onMsg);
        resolve({ ws, connectMs: performance.now() - start });
      }
    };
    ws.on('message', onMsg);
  });
}

async function main() {
  const redisPort = await freePort();
  let redisProc: ChildProcess | null = null;
  let n1: Awaited<ReturnType<typeof createNode>> | null = null;
  let n2: Awaited<ReturnType<typeof createNode>> | null = null;

  try {
    redisProc = await startRedis(redisPort);
    const redisUrl = `redis://127.0.0.1:${redisPort}`;
    n1 = await createNode('bench-api-1', redisUrl);
    n2 = await createNode('bench-api-2', redisUrl, {
      devices: n1.ref.get(DevicesService),
      sessions: n1.ref.get(SessionsService),
      audit: n1.ref.get(AuditService),
      orgs: n1.ref.get(OrganizationsService),
      connReqs: n1.ref.get(ConnectionRequestsService),
    });
    await new Promise((r) => setTimeout(r, 150));

    // ---- Workload A: 500 HTTP requests (concurrency 25) across 2 instances ----
    const totalHttp = 500;
    const concurrency = 25;
    const httpLatencies: number[] = [];
    let httpErrors = 0;
    let nextIdx = 0;
    const httpStart = performance.now();
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (true) {
          const i = nextIdx;
          nextIdx += 1;
          if (i >= totalHttp) break;
          const targetPort = i % 2 === 0 ? n1!.port : n2!.port;
          const t0 = performance.now();
          try {
            const res = await fetch(`http://127.0.0.1:${targetPort}/api/v1/health/live`);
            await res.arrayBuffer();
            if (res.status >= 400) httpErrors += 1;
          } catch {
            httpErrors += 1;
          }
          httpLatencies.push(performance.now() - t0);
        }
      }),
    );
    const httpDurationSec = (performance.now() - httpStart) / 1000;
    const rssAfterHttpMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(2));

    // ---- Workload B: 40 Ed25519 WS devices (20 cross-instance sessions) + drain recovery ----
    const devices = n1.ref.get(DevicesService) as DevicesService;
    const connReqs = n1.ref.get(ConnectionRequestsService) as ConnectionRequestsService;
    const orgs = n1.ref.get(OrganizationsService) as OrganizationsService;
    const pairs = 20;
    const connectLatencies: number[] = [];
    const routeLatencies: number[] = [];
    const allSockets: Array<InstanceType<typeof WebSocket>> = [];
    const pairMeta: Array<{
      hostUuid: string;
      hostPubId: string;
      hostKp: { publicKeyB64: string; privateKey: KeyObject };
      viewerWs: InstanceType<typeof WebSocket>;
      hostWs: InstanceType<typeof WebSocket>;
      sessionId: string;
    }> = [];

    for (let i = 0; i < pairs; i += 1) {
      const hostUid = randomUUID();
      const viewerUid = randomUUID();
      orgs.assignMembership({ organizationId: 'org-bench', userId: hostUid, role: 'owner' });
      orgs.assignMembership({ organizationId: 'org-bench', userId: viewerUid, role: 'member' });
      const hostKp = makeEd25519();
      const viewerKp = makeEd25519();
      const now = Math.floor(Date.now() / 1000);
      const hn = `bh-${i}-${randomUUID()}`;
      const vn = `bv-${i}-${randomUUID()}`;
      const regH = await devices.registerDevice(hostUid, {
        publicKeyB64: hostKp.publicKeyB64,
        keyId: 'k1',
        deviceName: `Host-${i}`,
        os: 'macos',
        osVersion: '26.6.2',
        arch: 'arm64',
        appVersion: '0.1.0',
        timestampUnix: now,
        nonce: hn,
        signatureB64: signPop(hostKp, 'register', 'k1', 'device_register', now, hn),
      });
      const regV = await devices.registerDevice(viewerUid, {
        publicKeyB64: viewerKp.publicKeyB64,
        keyId: 'k1',
        deviceName: `Viewer-${i}`,
        os: 'linux',
        osVersion: '24.04',
        arch: 'x86_64',
        appVersion: '0.1.0',
        timestampUnix: now,
        nonce: vn,
        signatureB64: signPop(viewerKp, 'register', 'k1', 'device_register', now, vn),
      });

      const [hConn, vConn] = await Promise.all([
        connectAuthedWs(n1.port, regH.deviceUuid, regH.publicDeviceId, 'k1', hostKp),
        connectAuthedWs(n2.port, regV.deviceUuid, regV.publicDeviceId, 'k1', viewerKp),
      ]);

      const req = await connReqs.createRequest(viewerUid, {
        requesterDeviceUuid: regV.deviceUuid,
        targetPublicDeviceId: regH.publicDeviceId,
        requestedCapabilities: {
          view: true,
          control: false,
          clipboard: false,
          fileTransfer: false,
        },
      });
      const approved = await connReqs.respondToRequest(hostUid, req.id, {
        decision: 'approve',
        grantedCapabilities: {
          view: true,
          control: false,
          clipboard: false,
          fileTransfer: false,
          multiMonitor: true,
        },
      });
      const sessionId = approved.session!.id;
      connectLatencies.push(hConn.connectMs, vConn.connectMs);
      allSockets.push(hConn.ws, vConn.ws);
      pairMeta.push({
        hostUuid: regH.deviceUuid,
        hostPubId: regH.publicDeviceId,
        hostKp,
        hostWs: hConn.ws,
        viewerWs: vConn.ws,
        sessionId,
      });
    }

    // Measure cross-instance ICE routing latency across all 20 pairs
    await Promise.all(
      pairMeta.map(async (p, idx) => {
        const t0 = performance.now();
        const delivered = new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`Route timeout pair ${idx}`)), 4000);
          const onMsg = (raw: Buffer) => {
            const msg = JSON.parse(raw.toString()) as { type: string };
            if (msg.type === 'signal.ice.candidate') {
              clearTimeout(timer);
              p.viewerWs.off('message', onMsg);
              resolve();
            }
          };
          p.viewerWs.on('message', onMsg);
        });
        p.hostWs.send(
          JSON.stringify({
            type: 'signal.ice.candidate',
            sessionId: p.sessionId,
            payload: { candidate: `candidate:${idx} 1 UDP 2130706431 127.0.0.1 51000 typ host` },
          }),
        );
        await delivered;
        routeLatencies.push(performance.now() - t0);
      }),
    );

    // Measure Instance #1 drain -> Instance #2 reconnect recovery time for pair 0
    const drainStart = performance.now();
    n1.gateway.drainConnections(20);
    const reconnected = await connectAuthedWs(
      n2.port,
      pairMeta[0]!.hostUuid,
      pairMeta[0]!.hostPubId,
      'k1',
      pairMeta[0]!.hostKp,
    );
    const drainReconnectMs = Number((performance.now() - drainStart).toFixed(2));
    allSockets.push(reconnected.ws);
    for (const s of allSockets) {
      if (s.readyState === WebSocket.OPEN) s.close();
    }

    // ---- Workload C: Redis primitives & TURN HMAC credential throughput ----
    const store = n1.ref.get(RedisStoreService) as RedisStoreService;
    const relay = n1.ref.get(RelayService) as RelayService;
    const ops = 500;
    const redisStart = performance.now();
    for (let i = 0; i < ops; i += 1) {
      await store.setNxEx(`bench:nx:${i}`, 10, '1');
      await store.incrWithWindow(`bench:rl:${i % 20}`, 10);
    }
    for (let i = 0; i < 100; i += 1) {
      await store.enqueueDeviceMailbox('bench-dev', `{"i":${i}}`, 10, 128);
    }
    await store.drainDeviceMailbox('bench-dev');
    const redisDurationSec = (performance.now() - redisStart) / 1000;

    const turnOps = 1000;
    const turnStart = performance.now();
    for (let i = 0; i < turnOps; i += 1) {
      relay.issueRegionalTurnCredentials({
        sessionId: `sess-bench-${i}`,
        preferredRegion: 'ap-south-1',
      });
    }
    const turnDurationSec = (performance.now() - turnStart) / 1000;

    const result = {
      timestamp: new Date().toISOString(),
      environment: {
        os: `${platform()} ${release()}`,
        arch: arch(),
        cpuModel: cpus()[0]?.model ?? 'unknown',
        cpuCores: cpus().length,
        memoryGiB: Number((totalmem() / 1024 ** 3).toFixed(2)),
        nodeVersion: process.version,
        redisMode: 'local-loopback-ephemeral',
        cloudRegionsDeployed: 0,
        webrtcVideoMediaTested: false,
      },
      workloadA_http: {
        instances: 2,
        totalRequests: totalHttp,
        concurrency,
        rps: Number((totalHttp / httpDurationSec).toFixed(1)),
        errorRatePct: Number(((httpErrors / totalHttp) * 100).toFixed(2)),
        latencyMs: percentiles(httpLatencies),
        processRssMb: rssAfterHttpMb,
      },
      workloadB_ws_signaling: {
        devices: pairs * 2,
        crossInstanceSessions: pairs,
        connectLatencyMs: percentiles(connectLatencies),
        crossInstanceIceRouteMs: percentiles(routeLatencies),
        instanceDrainReconnectMs: drainReconnectMs,
      },
      workloadC_redis_and_turn: {
        redisOpsTotal: ops * 2 + 101,
        redisOpsPerSec: Number(((ops * 2 + 101) / redisDurationSec).toFixed(1)),
        turnCredentialsIssued: turnOps,
        turnCredentialsPerSec: Number((turnOps / turnDurationSec).toFixed(1)),
      },
    };

    console.log(JSON.stringify(result, null, 2));
  } finally {
    await n1?.app.close();
    await n2?.app.close();
    await stopRedis(redisProc);
  }
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
