import 'reflect-metadata';
import {
  createHmac,
  generateKeyPairSync,
  randomUUID,
  sign as cryptoSign,
  type KeyObject,
} from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { createPkcePair, RemoteXClient, verifyWebhookSignature } from '@remotex/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canonicalDevicePopPayload } from '../common/security/ed25519.util';
import { SecurityModule } from '../common/security/security.module';
import { AddressBookModule } from '../modules/address-book/address-book.module';
import { AiModule } from '../modules/ai/ai.module';
import { AuditModule } from '../modules/audit/audit.module';
import { AuthModule } from '../modules/auth/auth.module';
import { BillingModule } from '../modules/billing/billing.module';
import { BillingService } from '../modules/billing/billing.service';
import { ConnectionRequestsModule } from '../modules/connection-requests/connection-requests.module';
import { DeveloperPlatformModule } from '../modules/developer-platform/developer-platform.module';
import {
  WEBHOOK_DNS_LOOKUP,
  WEBHOOK_HTTP_TRANSPORT,
  type WebhookHttpRequest,
} from '../modules/developer-platform/webhooks.service';
import { isBlockedIpAddress } from '../modules/developer-platform/webhook-ssrf.util';
import { DevicesModule } from '../modules/devices/devices.module';
import { DevicesService } from '../modules/devices/devices.service';
import { MetricsModule } from '../modules/metrics/metrics.module';
import { NotificationsModule } from '../modules/notifications/notifications.module';
import { OrganizationsModule } from '../modules/organizations/organizations.module';
import {
  OrganizationsService,
  type OrgActor,
} from '../modules/organizations/organizations.service';
import { PresenceModule } from '../modules/presence/presence.module';
import { PresenceService } from '../modules/presence/presence.service';
import { RelayModule } from '../modules/relay/relay.module';
import { SessionsModule } from '../modules/sessions/sessions.module';
import { SessionsService } from '../modules/sessions/sessions.service';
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
  const payload = canonicalDevicePopPayload({ deviceId, keyId, purpose, timestampUnix, nonce });
  return cryptoSign(null, Buffer.from(payload, 'utf8'), kp.privateKey).toString('base64');
}

function createSupabaseMock() {
  const tokens = new Map<string, { id: string; email: string; mfa: boolean }>();
  return {
    registerUser(token: string, id: string, email: string, mfa: boolean) {
      tokens.set(token, { id, email, mfa });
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
            const u = tokens.get(token);
            if (!u) return { data: { user: null }, error: { message: 'Invalid' } };
            return {
              data: {
                user: {
                  id: u.id,
                  email: u.email,
                  email_confirmed_at: new Date().toISOString(),
                  factors: u.mfa ? [{ id: 'f1', status: 'verified', factor_type: 'totp' }] : [],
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

describe('Phase 7 Developer Platform, OAuth 2.0, Public API, Anti-SSRF Webhooks & @remotex/sdk', () => {
  const supabaseMock = createSupabaseMock();
  const STRIPE_SECRET = 'whsec_phase7_stripe_secret';

  const dnsOverrides = new Map<string, Array<{ address: string; family: number }>>();
  const transportRequests: WebhookHttpRequest[] = [];
  let nextHttpStatus = 200;

  let app: INestApplication;
  let baseUrl = '';
  let orgsService: OrganizationsService;
  let devicesService: DevicesService;
  let presenceService: PresenceService;
  let billingService: BillingService;
  let sessionsService: SessionsService;

  const ownerA: OrgActor = { id: randomUUID(), email: 'dev-a@org-a.test', mfaEnabled: true };
  const ownerB: OrgActor = { id: randomUUID(), email: 'dev-b@org-b.test', mfaEnabled: true };

  beforeAll(async () => {
    supabaseMock.registerUser('tok-a', ownerA.id, ownerA.email!, true);
    supabaseMock.registerUser('tok-b', ownerB.id, ownerB.email!, true);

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
              TURN_SHARED_SECRET: 'sec-test-coturn',
              BILLING_STRIPE_WEBHOOK_SECRET: STRIPE_SECRET,
              CORS_ORIGINS: ['http://localhost:1420'],
            }),
          ],
        }),
        SecurityModule,
        MetricsModule,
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
        BillingModule,
        AiModule,
        DeveloperPlatformModule,
      ],
    })
      .overrideProvider(SupabaseService)
      .useValue(supabaseMock)
      .overrideProvider(WEBHOOK_DNS_LOOKUP)
      .useValue(async (host: string) => {
        return dnsOverrides.get(host) ?? [{ address: '93.184.216.34', family: 4 }];
      })
      .overrideProvider(WEBHOOK_HTTP_TRANSPORT)
      .useValue(async (req: WebhookHttpRequest) => {
        transportRequests.push(req);
        return { status: nextHttpStatus };
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.listen(0);
    const server = app.getHttpServer() as HttpServer;
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}/api/v1`;

    orgsService = moduleRef.get(OrganizationsService);
    devicesService = moduleRef.get(DevicesService);
    presenceService = moduleRef.get(PresenceService);
    billingService = moduleRef.get(BillingService);
    sessionsService = moduleRef.get(SessionsService);
  });

  afterAll(async () => {
    await app?.close();
  });

  async function portalCall(token: string, method: string, path: string, body?: unknown) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json, headers: res.headers };
  }

  async function registerDevice(userId: string, orgId: string, name: string) {
    const kp = makeEd25519Pair();
    const ts = Math.floor(Date.now() / 1000);
    const nonce = `reg-${randomUUID()}`;
    const dev = await devicesService.registerDevice(userId, {
      publicKeyB64: kp.publicKeyB64,
      keyId: 'k1',
      deviceName: name,
      os: 'macos',
      osVersion: '26.6',
      arch: 'arm64',
      appVersion: '0.1.0',
      organizationId: orgId,
      timestampUnix: ts,
      nonce,
      signatureB64: signPop(kp, 'register', 'k1', 'device_register', ts, nonce),
    });
    await presenceService.heartbeat({
      deviceUuid: dev.deviceUuid,
      publicDeviceId: dev.publicDeviceId,
      ownerUserId: userId,
      state: 'online',
    });
    return dev;
  }

  it('7.1 & 7.10: enforces one-time secret visibility and billing-verified app entitlements', async () => {
    const orgA = await orgsService.createOrganization(ownerA, {
      name: 'Dev Platform Org',
      slug: `devorg-${randomUUID().slice(0, 8)}`,
    });

    // Free plan allows 1 app -> first creation succeeds & returns secret once
    const app1 = await portalCall('tok-a', 'POST', '/developer/applications', {
      name: 'Acme Prod Connector',
      environment: 'production',
      organizationId: orgA.id,
      redirectUris: ['https://app.acme.test/oauth/cb'],
      allowedScopes: ['devices:read', 'organizations:read'],
    });
    expect(app1.status).toBe(201);
    expect(typeof app1.json!.clientSecret).toBe('string');
    const createdApp = app1.json!.application as { clientId: string; id: string };
    expect(createdApp.clientId.startsWith('rx_cid_prd_')).toBe(true);

    // Listing never returns plaintext secret or scrypt hash
    const listRes = await portalCall('tok-a', 'GET', '/developer/applications');
    expect(listRes.status).toBe(200);
    expect(JSON.stringify(listRes.json)).not.toContain(app1.json!.clientSecret as string);
    expect(JSON.stringify(listRes.json)).not.toContain('scrypt$');

    // Free plan blocks 2nd app creation
    const blockedApp2 = await portalCall('tok-a', 'POST', '/developer/applications', {
      name: 'Acme Sandbox Connector',
      environment: 'sandbox',
      redirectUris: ['http://127.0.0.1:4321/cb'],
      allowedScopes: ['devices:read', 'devices:write', 'webhooks:manage', 'diagnostics:read'],
    });
    expect(blockedApp2.status).toBe(403);

    // Upgrade ownerA to 'pro' via verified Stripe HMAC webhook => maxDeveloperApps=3 unlocked!
    const ts = '1760000100';
    const stripeBody = JSON.stringify({
      eventId: `evt_${randomUUID()}`,
      eventType: 'subscription.activated',
      userId: ownerA.id,
      planCode: 'pro',
      currency: 'USD',
    });
    const sig = createHmac('sha256', STRIPE_SECRET).update(`${ts}.${stripeBody}`).digest('hex');
    await billingService.processWebhook('stripe', stripeBody, `t=${ts},v1=${sig}`);

    const okApp2 = await portalCall('tok-a', 'POST', '/developer/applications', {
      name: 'Acme Sandbox Connector',
      environment: 'sandbox',
      redirectUris: ['http://127.0.0.1:4321/cb'],
      allowedScopes: ['devices:read', 'devices:write', 'webhooks:manage', 'diagnostics:read'],
    });
    expect(okApp2.status).toBe(201);
  });

  it('7.3 & 7.5: validates OAuth PKCE S256, Client Credentials, refresh-token reuse revocation, suspension & ROPC block via @remotex/sdk', async () => {
    const orgB = await orgsService.createOrganization(ownerB, {
      name: 'SDK Test Org',
      slug: `sdkorg-${randomUUID().slice(0, 8)}`,
    });
    const devB = await registerDevice(ownerB.id, orgB.id, 'Bob-MacBook');

    const appRes = await portalCall('tok-b', 'POST', '/developer/applications', {
      name: 'Bob Pro App',
      environment: 'production',
      organizationId: orgB.id,
      redirectUris: ['https://bob.test/callback'],
      allowedScopes: ['devices:read', 'devices:write', 'organizations:read'],
    });
    expect(appRes.status).toBe(201);
    const clientSecret = appRes.json!.clientSecret as string;
    const appObj = appRes.json!.application as { id: string; clientId: string };

    const sdkNoAuth = new RemoteXClient({ baseUrl });

    // OpenAPI document omits internal/admin/ws endpoints
    const openapi = await sdkNoAuth.getOpenApiSpec();
    expect(openapi.openapi).toBe('3.1.0');
    expect(JSON.stringify(openapi.paths)).not.toContain('/admin');
    expect(JSON.stringify(openapi.paths)).not.toContain('/v1/ws');

    // Rejects ROPC grant_type=password
    const ropcRes = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ grantType: 'password', clientId: appObj.clientId }),
    });
    expect(ropcRes.status).toBe(400);

    // Authorization Code + S256 PKCE
    const pkce = createPkcePair();
    // Unregistered redirectUri rejected
    const badRedir = await portalCall('tok-b', 'POST', '/developer/oauth/authorize', {
      clientId: appObj.clientId,
      redirectUri: 'https://evil.test/callback',
      scopes: ['devices:read'],
      codeChallenge: pkce.codeChallenge,
      codeChallengeMethod: 'S256',
    });
    expect(badRedir.status).toBe(400);

    const authCodeRes = await portalCall('tok-b', 'POST', '/developer/oauth/authorize', {
      clientId: appObj.clientId,
      redirectUri: 'https://bob.test/callback',
      scopes: ['devices:read'],
      codeChallenge: pkce.codeChallenge,
      codeChallengeMethod: 'S256',
    });
    expect(authCodeRes.status).toBe(200);
    const code = authCodeRes.json!.code as string;

    // Wrong PKCE verifier rejected
    await expect(
      sdkNoAuth.exchangeAuthorizationCode({
        clientId: appObj.clientId,
        code,
        redirectUri: 'https://bob.test/callback',
        codeVerifier: 'wrong-verifier-that-does-not-match-challenge-12345',
      }),
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_PKCE_VERIFIER' });

    // Valid PKCE exchange returns accessToken + refreshToken
    const pair1 = await sdkNoAuth.exchangeAuthorizationCode({
      clientId: appObj.clientId,
      code,
      redirectUri: 'https://bob.test/callback',
      codeVerifier: pkce.codeVerifier,
    });
    expect(pair1.accessToken.startsWith('rx_at_')).toBe(true);
    expect(pair1.refreshToken?.startsWith('rx_rt_')).toBe(true);

    // Scope enforcement via SDK: devices:read works, devices:write rejected (403)
    const pkceClient = new RemoteXClient({ baseUrl, accessToken: pair1.accessToken });
    const listOut = await pkceClient.listDevices();
    expect(listOut.items.some((d) => d.deviceUuid === devB.deviceUuid)).toBe(true);
    await expect(pkceClient.renameDevice(devB.deviceUuid, 'Blocked')).rejects.toMatchObject({
      status: 403,
      code: 'INSUFFICIENT_SCOPE',
    });

    // Authorization code replay rejected AND revokes tokens previously minted from that code
    await expect(
      sdkNoAuth.exchangeAuthorizationCode({
        clientId: appObj.clientId,
        code,
        redirectUri: 'https://bob.test/callback',
        codeVerifier: pkce.codeVerifier,
      }),
    ).rejects.toMatchObject({ status: 400, code: 'AUTHORIZATION_CODE_REPLAYED' });
    await expect(pkceClient.listDevices()).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_OR_REVOKED_TOKEN',
    });

    // Fresh PKCE flow -> refresh token rotation + reuse detection
    const pkce2 = createPkcePair();
    const authCode2 = await portalCall('tok-b', 'POST', '/developer/oauth/authorize', {
      clientId: appObj.clientId,
      redirectUri: 'https://bob.test/callback',
      scopes: ['devices:read'],
      codeChallenge: pkce2.codeChallenge,
      codeChallengeMethod: 'S256',
    });
    const rot1 = await sdkNoAuth.exchangeAuthorizationCode({
      clientId: appObj.clientId,
      code: authCode2.json!.code as string,
      redirectUri: 'https://bob.test/callback',
      codeVerifier: pkce2.codeVerifier,
    });
    const rot2 = await sdkNoAuth.refreshAccessToken({
      refreshToken: rot1.refreshToken!,
      clientId: appObj.clientId,
    });
    expect(rot2.refreshToken).not.toBe(rot1.refreshToken);

    // Replaying consumed rot1.refreshToken revokes entire token family including rot2!
    await expect(
      sdkNoAuth.refreshAccessToken({
        refreshToken: rot1.refreshToken!,
        clientId: appObj.clientId,
      }),
    ).rejects.toMatchObject({ status: 401, code: 'REFRESH_TOKEN_REUSE_DETECTED' });

    const invalidatedRot2Client = new RemoteXClient({ baseUrl, accessToken: rot2.accessToken });
    await expect(invalidatedRot2Client.listDevices()).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_OR_REVOKED_TOKEN',
    });

    // Client Credentials grant via SDK + rename + org metadata + revocation & suspension
    const serverSdk = new RemoteXClient({
      baseUrl,
      clientCredentials: {
        clientId: appObj.clientId,
        clientSecret,
        scopes: ['devices:read', 'devices:write', 'organizations:read'],
      },
    });
    const renamed = await serverSdk.renameDevice(devB.deviceUuid, 'Bob-Renamed-SDK');
    expect(renamed.deviceName).toBe('Bob-Renamed-SDK');

    const orgInfo = await serverSdk.getOrganization(orgB.id);
    expect(orgInfo.organization.id).toBe(orgB.id);

    // Suspending app revokes its tokens immediately
    await portalCall('tok-b', 'POST', `/developer/applications/${appObj.id}/suspend`, {
      status: 'suspended',
    });
    await expect(serverSdk.listDevices()).rejects.toMatchObject({ status: 401 });
  });

  it('7.2 & 7.7: enforces strict sandbox vs production environment isolation and cross-tenant boundaries', async () => {
    const orgA = await orgsService.createOrganization(ownerA, {
      name: 'Tenant A Prod',
      slug: `tnta-${randomUUID().slice(0, 8)}`,
    });
    const devA = await registerDevice(ownerA.id, orgA.id, 'Prod-Alice-Host');

    // Upgrade ownerA to pro so more apps/webhooks fit
    const sbxApp = await portalCall('tok-a', 'POST', '/developer/applications', {
      name: 'Isolated Sandbox App',
      environment: 'sandbox',
      redirectUris: ['http://127.0.0.1:9000/cb'],
      allowedScopes: [
        'devices:read',
        'devices:write',
        'organizations:read',
        'diagnostics:read',
        'webhooks:manage',
      ],
    });
    expect(sbxApp.status).toBe(201);
    const sbxSdk = new RemoteXClient({
      baseUrl,
      clientCredentials: {
        clientId: (sbxApp.json!.application as { clientId: string }).clientId,
        clientSecret: sbxApp.json!.clientSecret as string,
      },
    });

    // Sandbox sees simulated devices only
    const sbxDevices = await sbxSdk.listDevices();
    expect(sbxDevices.environment).toBe('sandbox');
    expect(sbxDevices.items.length).toBeGreaterThan(0);
    expect(sbxDevices.items.every((d) => d.isSimulatedSandboxData === true)).toBe(true);

    // Sandbox token cannot inspect or rename production devices or production orgs
    await expect(sbxSdk.getDevice(devA.deviceUuid)).rejects.toMatchObject({
      status: 403,
      code: 'SANDBOX_ENVIRONMENT_ISOLATION',
    });
    await expect(sbxSdk.getOrganization(orgA.id)).rejects.toMatchObject({
      status: 403,
      code: 'SANDBOX_ENVIRONMENT_ISOLATION',
    });

    // Cross-tenant isolation between Org A and Org B production apps & active session privacy
    const orgB = await orgsService.createOrganization(ownerB, {
      name: 'Tenant B Prod',
      slug: `tntb-${randomUUID().slice(0, 8)}`,
    });
    const devB = await registerDevice(ownerB.id, orgB.id, 'Prod-Bob-Host');
    const sessB = await sessionsService.createAuthorizedSession({
      connectionRequestId: null,
      hostDeviceUuid: devB.deviceUuid,
      viewerDeviceUuid: devB.deviceUuid,
      grantedPermissions: {
        view: true,
        control: false,
        clipboard: false,
        fileTransfer: false,
        multiMonitor: false,
      },
    });

    // Ensure ownerA's production client cannot read devB, orgB, or sessB
    const ts = '1760000200';
    const stripeBody = JSON.stringify({
      eventId: `evt_${randomUUID()}`,
      eventType: 'subscription.activated',
      userId: ownerA.id,
      planCode: 'business',
      currency: 'USD',
    });
    await billingService.processWebhook(
      'stripe',
      stripeBody,
      `t=${ts},v1=${createHmac('sha256', STRIPE_SECRET).update(`${ts}.${stripeBody}`).digest('hex')}`,
    );

    const prdAppA = await portalCall('tok-a', 'POST', '/developer/applications', {
      name: 'Prod App A',
      environment: 'production',
      organizationId: orgA.id,
      redirectUris: ['https://a.test/cb'],
      allowedScopes: ['devices:read', 'organizations:read', 'sessions:read', 'webhooks:manage'],
    });
    expect(prdAppA.status).toBe(201);
    const prdSdkA = new RemoteXClient({
      baseUrl,
      clientCredentials: {
        clientId: (prdAppA.json!.application as { clientId: string }).clientId,
        clientSecret: prdAppA.json!.clientSecret as string,
      },
    });

    await expect(prdSdkA.getDevice(devB.deviceUuid)).rejects.toMatchObject({ status: 403 });
    await expect(prdSdkA.getOrganization(orgB.id)).rejects.toMatchObject({ status: 403 });
    await expect(prdSdkA.getSession(sessB.session.id)).rejects.toMatchObject({ status: 403 });
    // Production app cannot invoke sandbox event simulator
    await expect(
      prdSdkA.simulateSandboxEvent({ eventType: 'device.online' }),
    ).rejects.toMatchObject({
      status: 403,
      code: 'SANDBOX_ENVIRONMENT_ISOLATION',
    });
  });

  it('7.4 & 7.11: blocks SSRF IPs & DNS rebinding, enforces webhook idempotency, verifies HMAC via @remotex/sdk, and trips circuit breaker on 5 failures', async () => {
    expect(isBlockedIpAddress('169.254.169.254')).toBe(true);
    expect(isBlockedIpAddress('::ffff:169.254.169.254')).toBe(true);
    expect(isBlockedIpAddress('::ffff:a9fe:a9fe')).toBe(true);
    expect(isBlockedIpAddress('::1')).toBe(true);
    expect(isBlockedIpAddress('10.12.0.1')).toBe(true);
    expect(isBlockedIpAddress('93.184.216.34')).toBe(false);

    const sbxApp = await portalCall('tok-a', 'POST', '/developer/applications', {
      name: 'Webhook Sandbox App',
      environment: 'sandbox',
      redirectUris: ['http://127.0.0.1:9001/cb'],
      allowedScopes: ['webhooks:manage'],
    });
    expect(sbxApp.status).toBe(201);
    const sdk = new RemoteXClient({
      baseUrl,
      clientCredentials: {
        clientId: (sbxApp.json!.application as { clientId: string }).clientId,
        clientSecret: sbxApp.json!.clientSecret as string,
        scopes: ['webhooks:manage'],
      },
    });

    // Rejects HTTP & private SSRF URLs
    await expect(
      sdk.createWebhook({ targetUrl: 'http://example.com/hook', events: ['device.online'] }),
    ).rejects.toMatchObject({ status: 400, code: 'WEBHOOK_HTTPS_REQUIRED' });
    await expect(
      sdk.createWebhook({
        targetUrl: 'https://169.254.169.254/latest/meta-data',
        events: ['device.online'],
      }),
    ).rejects.toMatchObject({ status: 403, code: 'WEBHOOK_SSRF_BLOCKED_IP' });
    await expect(
      sdk.createWebhook({ targetUrl: 'https://[::1]/hook', events: ['device.online'] }),
    ).rejects.toMatchObject({ status: 403, code: 'WEBHOOK_SSRF_BLOCKED_IP' });
    await expect(
      sdk.createWebhook({
        targetUrl: 'https://[::ffff:169.254.169.254]/hook',
        events: ['device.online'],
      }),
    ).rejects.toMatchObject({ status: 403, code: 'WEBHOOK_SSRF_BLOCKED_IP' });

    // DNS rebinding defense: resolves public IP during create, then rebinds to 169.254.169.254 during dispatch!
    dnsOverrides.set('rebind.hook.test', [{ address: '93.184.216.34', family: 4 }]);
    const reboundHook = await sdk.createWebhook(
      { targetUrl: 'https://rebind.hook.test/events', events: ['device.online'] },
      'idemp-rebind-1',
    );
    // Idempotency returns identical webhook ID without creating a second endpoint
    const reboundDup = await sdk.createWebhook(
      { targetUrl: 'https://rebind.hook.test/events', events: ['device.online'] },
      'idemp-rebind-1',
    );
    expect(reboundDup.webhook.id).toBe(reboundHook.webhook.id);

    const beforeTransportCount = transportRequests.length;
    dnsOverrides.set('rebind.hook.test', [{ address: '169.254.169.254', family: 4 }]);
    const rebindDispatch = await sdk.simulateSandboxEvent({ eventType: 'device.online' });
    // Transport was NOT invoked when DNS rebound to metadata IP!
    expect(transportRequests.length).toBe(beforeTransportCount);
    expect(rebindDispatch.deliveries[0]!.lastError).toContain('WEBHOOK_SSRF_BLOCKED_IP');
    await sdk.deleteWebhook(reboundHook.webhook.id);

    // Valid delivery verifies cleanly with @remotex/sdk verifyWebhookSignature
    nextHttpStatus = 200;
    dnsOverrides.set('good.hook.test', [{ address: '93.184.216.34', family: 4 }]);
    const validHook = await sdk.createWebhook({
      targetUrl: 'https://good.hook.test/webhook',
      events: ['device.updated'],
    });
    const okDispatch = await sdk.simulateSandboxEvent({ eventType: 'device.updated' });
    expect(okDispatch.deliveries[0]!.status).toBe('delivered');
    const sentReq = transportRequests[transportRequests.length - 1]!;
    expect(
      verifyWebhookSignature({
        payload: sentReq.body,
        signatureHeader: sentReq.headers['x-remotex-signature']!,
        deliveryId: sentReq.headers['x-remotex-delivery-id']!,
        secret: validHook.signingSecret,
      }).valid,
    ).toBe(true);

    // 5 consecutive 500 responses disable failing webhook cleanly
    nextHttpStatus = 500;
    for (let i = 0; i < 5; i += 1) {
      await sdk.simulateSandboxEvent({ eventType: 'device.updated' });
    }
    const hooksAfter = (await sdk.listWebhooks()).items.find((w) => w.id === validHook.webhook.id)!;
    expect(hooksAfter.status).toBe('disabled_failing');
    expect(hooksAfter.consecutiveFailures).toBe(5);
  });
});
