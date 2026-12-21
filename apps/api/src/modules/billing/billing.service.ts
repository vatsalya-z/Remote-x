import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../audit/audit.service';
import { MetricsService } from '../metrics/metrics.service';
import type {
  BillingCurrency,
  BillingProvider,
  CreateCheckoutDto,
  PlanCatalogItem,
  PlanCode,
  PlanEntitlements,
  WebhookEventBodyDto,
} from './billing.types';

export interface SubscriptionRecord {
  id: string;
  userId: string;
  planCode: PlanCode;
  status: 'trialing' | 'active' | 'past_due' | 'canceled';
  provider: BillingProvider | 'none';
  currency: BillingCurrency;
  providerSubId: string | null;
  entitlements: PlanEntitlements;
  cancelAtPeriodEnd: boolean;
  updatedAt: string;
}

export interface InvoiceMetadataRecord {
  id: string;
  subscriptionId: string;
  userId: string;
  provider: BillingProvider;
  providerInvoiceId: string;
  amountCents: number;
  currency: BillingCurrency;
  status: 'paid' | 'open' | 'void';
  issuedAt: string;
  paidAt: string | null;
}

const DEFAULT_PLANS: PlanCatalogItem[] = [
  {
    code: 'free',
    name: 'Starter Free',
    description: 'Single-user personal support across up to 2 registered devices.',
    monthlyPrices: { INR: 0, USD: 0 },
    entitlements: {
      maxDevices: 2,
      allowMultiMonitor: false,
      allowFileTransfer: false,
      priorityRelay: false,
      maxDeveloperApps: 1,
      maxWebhooks: 1,
      publicApiRequestsPerMinute: 30,
      publicApiMonthlyRequests: 1000,
    },
  },
  {
    code: 'pro',
    name: 'Pro Workstation',
    description: 'Multi-monitor, encrypted file transfer, and priority Coturn relay routing.',
    monthlyPrices: { INR: 79900, USD: 1200 },
    entitlements: {
      maxDevices: 10,
      allowMultiMonitor: true,
      allowFileTransfer: true,
      priorityRelay: true,
      maxDeveloperApps: 3,
      maxWebhooks: 5,
      publicApiRequestsPerMinute: 120,
      publicApiMonthlyRequests: 25_000,
    },
  },
  {
    code: 'business',
    name: 'Business Support',
    description: 'Team device management, expanded audit history, and priority support routing.',
    monthlyPrices: { INR: 249900, USD: 3500 },
    entitlements: {
      maxDevices: 50,
      allowMultiMonitor: true,
      allowFileTransfer: true,
      priorityRelay: true,
      maxDeveloperApps: 10,
      maxWebhooks: 25,
      publicApiRequestsPerMinute: 600,
      publicApiMonthlyRequests: 250_000,
    },
  },
];

@Injectable()
export class BillingService {
  private readonly subscriptionsByUser = new Map<string, SubscriptionRecord>();
  private readonly processedWebhookEvents = new Set<string>();
  private readonly invoices: InvoiceMetadataRecord[] = [];
  private readonly pendingCheckouts = new Map<
    string,
    {
      checkoutId: string;
      userId: string;
      planCode: PlanCode;
      provider: BillingProvider;
      currency: BillingCurrency;
    }
  >();

  private readonly razorpaySecret: string;
  private readonly stripeSecret: string;

  constructor(
    @Optional() @Inject(ConfigService) config?: ConfigService,
    @Optional() @Inject(AuditService) private readonly audit?: AuditService,
    @Optional() @Inject(MetricsService) private readonly metrics?: MetricsService,
  ) {
    this.razorpaySecret =
      config?.get<string>('BILLING_RAZORPAY_WEBHOOK_SECRET') ?? 'dev-only-razorpay-secret';
    this.stripeSecret =
      config?.get<string>('BILLING_STRIPE_WEBHOOK_SECRET') ?? 'whsec_dev_only_stripe_secret';
  }

  listPlans(): PlanCatalogItem[] {
    return DEFAULT_PLANS;
  }

  getPlan(code: PlanCode): PlanCatalogItem {
    return DEFAULT_PLANS.find((p) => p.code === code) ?? DEFAULT_PLANS[0];
  }

  getSubscriptionForUser(userId: string): SubscriptionRecord {
    const existing = this.subscriptionsByUser.get(userId);
    if (existing) return existing;
    const freePlan = this.getPlan('free');
    return {
      id: `sub-free-${userId}`,
      userId,
      planCode: 'free',
      status: 'active',
      provider: 'none',
      currency: 'USD',
      providerSubId: null,
      entitlements: freePlan.entitlements,
      cancelAtPeriodEnd: false,
      updatedAt: new Date().toISOString(),
    };
  }

  getEntitlementsForUser(userId: string): PlanEntitlements {
    const sub = this.getSubscriptionForUser(userId);
    if (sub.status !== 'active' && sub.status !== 'trialing') {
      return this.getPlan('free').entitlements;
    }
    return sub.entitlements;
  }

  /**
   * Creates a provider checkout session ONLY. Paid entitlements are NEVER activated here;
   * activation requires a cryptographically verified webhook from Razorpay or Stripe.
   */
  async createCheckoutSession(userId: string, dto: CreateCheckoutDto) {
    if (dto.provider === 'razorpay' && dto.currency !== 'INR') {
      throw new BadRequestException({
        code: 'PROVIDER_CURRENCY_MISMATCH',
        message: 'Razorpay checkout handles INR billing only; select Stripe for USD.',
      });
    }
    if (dto.provider === 'stripe' && dto.currency !== 'USD') {
      throw new BadRequestException({
        code: 'PROVIDER_CURRENCY_MISMATCH',
        message: 'Stripe checkout configured for USD billing; select Razorpay for INR.',
      });
    }

    const plan = this.getPlan(dto.planCode);
    const checkoutId = `chk_${randomUUID()}`;
    this.pendingCheckouts.set(checkoutId, {
      checkoutId,
      userId,
      planCode: dto.planCode,
      provider: dto.provider,
      currency: dto.currency,
    });

    await this.audit?.record({
      actorUserId: userId,
      action: 'billing.checkout.create',
      targetType: 'checkout',
      targetId: checkoutId,
      outcome: 'success',
      details: { provider: dto.provider, planCode: dto.planCode, currency: dto.currency },
    });

    return {
      checkoutId,
      provider: dto.provider,
      planCode: dto.planCode,
      currency: dto.currency,
      amountCents: plan.monthlyPrices[dto.currency],
      checkoutUrl:
        dto.provider === 'razorpay'
          ? `https://checkout.razorpay.com/v1/remotex/${checkoutId}`
          : `https://checkout.stripe.com/c/pay/${checkoutId}`,
      entitlementsActivated: false,
    };
  }

  async processWebhook(
    provider: BillingProvider,
    rawBody: string,
    signatureHeader: string | undefined,
  ): Promise<{ processed: boolean; duplicate: boolean; subscription?: SubscriptionRecord }> {
    if (!signatureHeader || !signatureHeader.trim()) {
      throw new UnauthorizedException({
        code: 'MISSING_WEBHOOK_SIGNATURE',
        message: 'Webhook signature header is required.',
      });
    }

    const validSig =
      provider === 'razorpay'
        ? this.verifyRazorpaySignature(rawBody, signatureHeader)
        : this.verifyStripeSignature(rawBody, signatureHeader);

    if (!validSig) {
      await this.audit?.record({
        action: `billing.webhook.${provider}`,
        outcome: 'denied',
        details: { reason: 'invalid_webhook_signature' },
      });
      throw new UnauthorizedException({
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: `Invalid ${provider} webhook signature.`,
      });
    }

    let evt: WebhookEventBodyDto;
    try {
      evt = JSON.parse(rawBody) as WebhookEventBodyDto;
    } catch {
      throw new BadRequestException({ code: 'MALFORMED_WEBHOOK_JSON', message: 'Invalid JSON.' });
    }

    const eventKey = `${provider}:${evt.eventId}`;
    if (this.processedWebhookEvents.has(eventKey)) {
      return { processed: false, duplicate: true };
    }
    this.processedWebhookEvents.add(eventKey);
    this.metrics?.incBillingWebhook();

    const current = this.getSubscriptionForUser(evt.userId);
    const targetPlan = this.getPlan(
      evt.planCode ?? (current.planCode === 'free' ? 'pro' : current.planCode),
    );
    const currency: BillingCurrency = evt.currency ?? (provider === 'razorpay' ? 'INR' : 'USD');

    let updated: SubscriptionRecord;
    if (evt.eventType === 'subscription.activated' || evt.eventType === 'invoice.paid') {
      updated = {
        id: current.provider === 'none' ? randomUUID() : current.id,
        userId: evt.userId,
        planCode: targetPlan.code,
        status: 'active',
        provider,
        currency,
        providerSubId:
          evt.providerSubId ?? current.providerSubId ?? `${provider}_sub_${evt.userId.slice(0, 8)}`,
        entitlements: targetPlan.entitlements,
        cancelAtPeriodEnd: false,
        updatedAt: new Date().toISOString(),
      };
      this.invoices.unshift({
        id: randomUUID(),
        subscriptionId: updated.id,
        userId: evt.userId,
        provider,
        providerInvoiceId: evt.providerInvoiceId ?? `inv_${evt.eventId}`,
        amountCents: evt.amountCents ?? targetPlan.monthlyPrices[currency],
        currency,
        status: 'paid',
        issuedAt: new Date().toISOString(),
        paidAt: new Date().toISOString(),
      });
    } else if (evt.eventType === 'payment.failed') {
      updated = {
        ...current,
        id: current.provider === 'none' ? randomUUID() : current.id,
        provider,
        status: 'past_due',
        updatedAt: new Date().toISOString(),
      };
    } else {
      const freePlan = this.getPlan('free');
      updated = {
        ...current,
        id: current.provider === 'none' ? randomUUID() : current.id,
        planCode: 'free',
        status: 'canceled',
        entitlements: freePlan.entitlements,
        cancelAtPeriodEnd: false,
        updatedAt: new Date().toISOString(),
      };
    }

    this.subscriptionsByUser.set(evt.userId, updated);

    await this.audit?.record({
      actorUserId: evt.userId,
      action: `billing.${evt.eventType}`,
      targetType: 'subscription',
      targetId: updated.id,
      outcome: 'success',
      details: { provider, planCode: updated.planCode, status: updated.status },
    });

    return { processed: true, duplicate: false, subscription: updated };
  }

  async cancelSubscription(userId: string): Promise<SubscriptionRecord> {
    const sub = this.getSubscriptionForUser(userId);
    const updated: SubscriptionRecord = {
      ...sub,
      cancelAtPeriodEnd: true,
      updatedAt: new Date().toISOString(),
    };
    this.subscriptionsByUser.set(userId, updated);
    await this.audit?.record({
      actorUserId: userId,
      action: 'billing.subscription.cancel_requested',
      targetType: 'subscription',
      targetId: updated.id,
      outcome: 'success',
    });
    return updated;
  }

  listInvoicesForUser(userId: string): InvoiceMetadataRecord[] {
    return this.invoices.filter((i) => i.userId === userId);
  }

  listAllSubscriptions(): SubscriptionRecord[] {
    return [...this.subscriptionsByUser.values()];
  }

  private verifyRazorpaySignature(rawBody: string, signatureHex: string): boolean {
    const expectedHex = createHmac('sha256', this.razorpaySecret).update(rawBody).digest('hex');
    return safeHexEqual(expectedHex, signatureHex.trim());
  }

  private verifyStripeSignature(rawBody: string, header: string): boolean {
    const pairs = header.split(',').map((p) => p.trim().split('='));
    const t = pairs.find(([k]) => k === 't')?.[1];
    const v1 = pairs.find(([k]) => k === 'v1')?.[1];
    if (!t || !v1) return false;
    const expectedHex = createHmac('sha256', this.stripeSecret)
      .update(`${t}.${rawBody}`)
      .digest('hex');
    return safeHexEqual(expectedHex, v1);
  }
}

function safeHexEqual(aHex: string, bHex: string): boolean {
  try {
    const a = Buffer.from(aHex, 'hex');
    const b = Buffer.from(bHex, 'hex');
    return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
