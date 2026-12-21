import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { Controller, Inject, Post, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { GlobalHttpExceptionFilter } from '../common/filters/http-exception.filter';
import { SecurityModule } from '../common/security/security.module';
import { validateEnv } from '../config/env.validation';
import { AuditModule } from '../modules/audit/audit.module';
import { AuthModule } from '../modules/auth/auth.module';
import { ConnectionRequestsModule } from '../modules/connection-requests/connection-requests.module';
import { DevicesModule } from '../modules/devices/devices.module';
import { NotificationsModule } from '../modules/notifications/notifications.module';
import { OrganizationsModule } from '../modules/organizations/organizations.module';
import { PresenceModule } from '../modules/presence/presence.module';
import { RelayModule } from '../modules/relay/relay.module';
import { SessionsModule } from '../modules/sessions/sessions.module';
import { SignalingGateway } from '../modules/signaling/signaling.gateway';
import { SignalingModule } from '../modules/signaling/signaling.module';
import { SupabaseModule } from '../modules/supabase/supabase.module';
import { SupabaseService } from '../modules/supabase/supabase.service';

@Controller('__test__')
class TestControlController {
  constructor(@Inject(SignalingGateway) private readonly signaling: SignalingGateway) {}

  @Post('drain-ws')
  drainWs() {
    this.signaling.drainConnections(120);
    return { drained: true, instanceId: this.signaling.getInstanceId() };
  }
}

function createInMemorySupabaseStub() {
  const users = new Map<string, { id: string; email: string; displayName: string }>([
    [
      'host-access-token',
      {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'host@remotex.test',
        displayName: 'Host',
      },
    ],
    [
      'viewer-access-token',
      {
        id: '22222222-2222-4222-8222-222222222222',
        email: 'viewer@remotex.test',
        displayName: 'Viewer',
      },
    ],
  ]);

  return {
    getAdminClient() {
      const builder = () => ({
        insert: async (row: unknown) => ({ data: row, error: null }),
        upsert: async (row: unknown) => ({ data: row, error: null }),
        update: () => ({ eq: async () => ({ data: null, error: null }) }),
        delete: () => ({ eq: async () => ({ data: null, error: null }) }),
        select: () => ({ limit: async () => ({ data: [], error: null }) }),
      });
      return { from: () => builder() };
    },
    getPublicClient() {
      return {
        auth: {
          getUser: async (token: string) => {
            const u = users.get(token);
            if (!u) {
              return { data: { user: null }, error: { message: 'Invalid token' } };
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
        },
      };
    },
    createUserScopedClient() {
      return this.getAdminClient();
    },
    async checkHealth() {
      return { reachable: true, statusCode: 200, schemaApplied: true, detail: 'e2e-mock' };
    },
  };
}

async function main(): Promise<void> {
  const turnSecret = process.env.TURN_SHARED_SECRET || 'remotex-e2e-turn-secret';
  const turnUrls = process.env.TURN_URLS || 'turn:127.0.0.1:3478?transport=udp';

  process.env.SUPABASE_URL = 'https://e2e-stub.local.invalid';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_e2e_stub';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_e2e_stub';
  process.env.TURN_SHARED_SECRET = turnSecret;
  process.env.TURN_URLS = turnUrls;
  process.env.STUN_URLS = process.env.STUN_URLS || '';
  process.env.REDIS_URL = '';

  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
      SecurityModule,
      SupabaseModule,
      AuditModule,
      OrganizationsModule,
      NotificationsModule,
      PresenceModule,
      RelayModule,
      AuthModule,
      DevicesModule,
      ConnectionRequestsModule,
      SessionsModule,
      SignalingModule,
    ],
    controllers: [TestControlController],
  })
    .overrideProvider(SupabaseService)
    .useValue(createInMemorySupabaseStub())
    .compile();

  const app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new GlobalHttpExceptionFilter());

  await app.listen(0, '127.0.0.1');
  const httpServer = app.getHttpServer() as HttpServer;
  const addr = httpServer.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  const signalingGateway = app.get(SignalingGateway);
  signalingGateway.attachToServer(httpServer);

  const ready = JSON.stringify({
    port,
    instanceId: signalingGateway.getInstanceId(),
    runId: randomUUID(),
    apiBaseUrl: `http://127.0.0.1:${port}/api/v1`,
    wsUrl: `ws://127.0.0.1:${port}/v1/ws`,
  });
  process.stdout.write(`${ready}\n`);

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

void main();
