import 'reflect-metadata';
import { createHmac, randomUUID } from 'node:crypto';
import { type ExecutionContext } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { AdminGuard } from '../modules/admin/admin.guard';
import { AdminModule } from '../modules/admin/admin.module';
import { AdminService } from '../modules/admin/admin.service';
import { AuditModule } from '../modules/audit/audit.module';
import { AuditService } from '../modules/audit/audit.service';
import { AuthModule } from '../modules/auth/auth.module';
import { BillingModule } from '../modules/billing/billing.module';
import { BillingService } from '../modules/billing/billing.service';
import { DevicesModule } from '../modules/devices/devices.module';
import { MetricsModule } from '../modules/metrics/metrics.module';
import { MetricsService } from '../modules/metrics/metrics.service';
import { NotificationsModule } from '../modules/notifications/notifications.module';
import { OrganizationsModule } from '../modules/organizations/organizations.module';
import { PresenceModule } from '../modules/presence/presence.module';
import { RelayModule } from '../modules/relay/relay.module';
import { SecurityModule } from '../common/security/security.module';
import { SupabaseModule } from '../modules/supabase/supabase.module';
import { SupabaseService } from '../modules/supabase/supabase.service';

describe('Phase 4 Billing (Razorpay + Stripe), Admin Guard/MFA & Prometheus Metrics', () => {
  const RAZORPAY_SECRET = 'test_rzp_webhook_secret_123';
  const STRIPE_SECRET = 'whsec_test_stripe_secret_456';

  async function buildTestingModule() {
    const mockSupabase = {
      checkHealth: async () => ({
        reachable: true,
        statusCode: 200,
        schemaApplied: true,
        detail: 'ok',
      }),
      getAdminClient: () => ({
        from: () => ({
          insert: async () => ({ error: null }),
          update: () => ({ eq: async () => ({ error: null }) }),
        }),
      }),
      getPublicClient: () => ({
        auth: {
          getUser: async () => ({ data: { user: null }, error: { message: 'mock' } }),
        },
      }),
    };

    return Test.createTestingModule({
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
              BILLING_RAZORPAY_WEBHOOK_SECRET: RAZORPAY_SECRET,
              BILLING_STRIPE_WEBHOOK_SECRET: STRIPE_SECRET,
              ADMIN_USER_EMAILS: ['ops-admin@remotex.io'],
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
        BillingModule,
        AdminModule,
      ],
    })
      .overrideProvider(SupabaseService)
      .useValue(mockSupabase)
      .compile();
  }

  it('keeps checkout unactivated until verified HMAC webhook and enforces idempotency across Razorpay & Stripe', async () => {
    const mod = await buildTestingModule();
    const billing = mod.get(BillingService);
    const userId = randomUUID();

    // Plan catalogue defaults to free entitlements
    expect(billing.listPlans().map((p) => p.code)).toEqual(['free', 'pro', 'business']);
    expect(billing.getSubscriptionForUser(userId).planCode).toBe('free');

    // Checkout never prematurely upgrades entitlements
    const chk = await billing.createCheckoutSession(userId, {
      planCode: 'pro',
      provider: 'razorpay',
      currency: 'INR',
    });
    expect(chk.entitlementsActivated).toBe(false);
    expect(billing.getSubscriptionForUser(userId).planCode).toBe('free');

    // Tampered Razorpay signature rejected
    const rzpBody = JSON.stringify({
      eventId: 'evt_rzp_1',
      eventType: 'subscription.activated',
      userId,
      planCode: 'pro',
      currency: 'INR',
    });
    await expect(billing.processWebhook('razorpay', rzpBody, 'deadbeef')).rejects.toThrow(
      /Invalid/i,
    );
    expect(billing.getSubscriptionForUser(userId).planCode).toBe('free');

    // Valid Razorpay HMAC activates entitlements + creates invoice metadata
    const validRzpSig = createHmac('sha256', RAZORPAY_SECRET).update(rzpBody).digest('hex');
    const rzpRes = await billing.processWebhook('razorpay', rzpBody, validRzpSig);
    expect(rzpRes.processed).toBe(true);
    expect(rzpRes.subscription?.planCode).toBe('pro');
    expect(billing.listInvoicesForUser(userId)).toHaveLength(1);

    // Replayed Razorpay event is idempotent and creates NO duplicate invoice
    const dupRes = await billing.processWebhook('razorpay', rzpBody, validRzpSig);
    expect(dupRes.duplicate).toBe(true);
    expect(dupRes.processed).toBe(false);
    expect(billing.listInvoicesForUser(userId)).toHaveLength(1);

    // Stripe webhook verification with `t=...,v1=...`
    const stripeBody = JSON.stringify({
      eventId: 'evt_str_2',
      eventType: 'invoice.paid',
      userId,
      planCode: 'business',
      currency: 'USD',
    });
    const ts = '1760000000';
    const v1 = createHmac('sha256', STRIPE_SECRET).update(`${ts}.${stripeBody}`).digest('hex');
    const strRes = await billing.processWebhook('stripe', stripeBody, `t=${ts},v1=${v1}`);
    expect(strRes.processed).toBe(true);
    expect(strRes.subscription?.planCode).toBe('business');
    expect(strRes.subscription?.entitlements.maxDevices).toBe(50);

    await mod.close();
  });

  it('AdminGuard enforces allowlist + verified MFA and records audit logs alongside Prometheus metrics', async () => {
    const mod = await buildTestingModule();
    const adminGuard = mod.get(AdminGuard);
    const adminService = mod.get(AdminService);
    const auditService = mod.get(AuditService);
    const metricsService = mod.get(MetricsService);

    const makeCtx = (user: { id: string; email: string; mfaEnabled: boolean } | undefined) =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({ user }),
        }),
      }) as unknown as ExecutionContext;

    await expect(adminGuard.canActivate(makeCtx(undefined))).rejects.toThrow(
      /admin user required/i,
    );
    await expect(
      adminGuard.canActivate(makeCtx({ id: 'u1', email: 'regular@remotex.io', mfaEnabled: true })),
    ).rejects.toThrow(/operator privileges/i);
    await expect(
      adminGuard.canActivate(
        makeCtx({ id: 'u2', email: 'ops-admin@remotex.io', mfaEnabled: false }),
      ),
    ).rejects.toThrow(/MFA factor/i);

    await expect(
      adminGuard.canActivate(
        makeCtx({ id: 'adm-1', email: 'ops-admin@remotex.io', mfaEnabled: true }),
      ),
    ).resolves.toBe(true);

    const overview = await adminService.getOverview('adm-1');
    expect(overview.apiStatus).toBe('ok');
    expect(auditService.listForUser('adm-1').some((e) => e.action === 'admin.overview.read')).toBe(
      true,
    );

    const prom = metricsService.renderPrometheusText();
    expect(prom).toContain('remotex_billing_webhooks_total');
    expect(prom).toContain('remotex_process_rss_bytes');
    await mod.close();
  });
});
