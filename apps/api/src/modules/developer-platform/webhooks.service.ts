import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { assertNoForbiddenDiagnosticKeys } from '../ai/ai-privacy.util';
import { AuditService } from '../audit/audit.service';
import { BillingService } from '../billing/billing.service';
import { SupabaseService } from '../supabase/supabase.service';
import type { CreateWebhookDto, UpdateWebhookDto } from './developer-platform.dto';
import type {
  DeveloperEnvironment,
  PublicApiPrincipal,
  WebhookEventType,
} from './developer-platform.types';
import { defaultDnsLookup, validateWebhookTargetUrl, type DnsLookupFn } from './webhook-ssrf.util';

export const WEBHOOK_HTTP_TRANSPORT = Symbol('WEBHOOK_HTTP_TRANSPORT');
export const WEBHOOK_DNS_LOOKUP = Symbol('WEBHOOK_DNS_LOOKUP');

export interface WebhookHttpRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}

export interface WebhookHttpResponse {
  status: number;
}

export type WebhookHttpTransport = (req: WebhookHttpRequest) => Promise<WebhookHttpResponse>;

export const defaultWebhookHttpTransport: WebhookHttpTransport = async (req) => {
  const res = await fetch(req.url, {
    method: 'POST',
    headers: req.headers,
    body: req.body,
    redirect: 'error',
    signal: AbortSignal.timeout(req.timeoutMs),
  });
  return { status: res.status };
};

interface WebhookRecord {
  id: string;
  applicationId: string;
  organizationId: string | null;
  ownerUserId: string;
  environment: DeveloperEnvironment;
  targetUrl: string;
  events: WebhookEventType[];
  /** Used by backend to sign outgoing webhook envelopes. Never exposed after creation. */
  signingSecret: string;
  signingSecretSha256Hex: string;
  secretPrefix: string;
  status: 'active' | 'disabled' | 'disabled_failing';
  consecutiveFailures: number;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookPublicView {
  id: string;
  applicationId: string;
  organizationId: string | null;
  environment: DeveloperEnvironment;
  targetUrl: string;
  events: WebhookEventType[];
  secretPrefix: string;
  status: 'active' | 'disabled' | 'disabled_failing';
  consecutiveFailures: number;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDeliveryRecord {
  id: string;
  webhookId: string;
  eventType: WebhookEventType;
  payload: Record<string, unknown>;
  status: 'delivered' | 'retrying' | 'failed';
  httpStatus: number | null;
  attemptCount: number;
  nextRetryAt: string | null;
  lastError: string | null;
  createdAt: string;
  deliveredAt: string | null;
}

const MAX_CONSECUTIVE_FAILURES = 5;
const DELIVERY_TIMEOUT_MS = 5000;

@Injectable()
export class WebhooksService {
  private readonly webhooks = new Map<string, WebhookRecord>();
  private readonly deliveries = new Map<string, WebhookDeliveryRecord>();

  constructor(
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional() @Inject(WEBHOOK_HTTP_TRANSPORT) private readonly transport?: WebhookHttpTransport,
    @Optional() @Inject(WEBHOOK_DNS_LOOKUP) private readonly dnsLookup?: DnsLookupFn,
    @Optional() @Inject(SupabaseService) private readonly supabase?: SupabaseService,
  ) {}

  async createWebhook(
    principal: PublicApiPrincipal,
    dto: CreateWebhookDto,
  ): Promise<{ webhook: WebhookPublicView; signingSecret: string }> {
    const appWebhooks = [...this.webhooks.values()].filter(
      (w) => w.applicationId === principal.applicationId,
    ).length;
    const entitlements = this.billing.getEntitlementsForUser(principal.ownerUserId);
    if (appWebhooks >= entitlements.maxWebhooks) {
      throw new ForbiddenException({
        code: 'WEBHOOK_QUOTA_EXCEEDED',
        message: `Current plan permits up to ${entitlements.maxWebhooks} webhook endpoint(s).`,
      });
    }

    const { normalizedUrl } = await validateWebhookTargetUrl(
      dto.targetUrl,
      this.dnsLookup ?? defaultDnsLookup,
    );

    const id = randomUUID();
    const signingSecret = `rx_whsec_${randomBytes(24).toString('base64url')}`;
    const secretPrefix = signingSecret.slice(0, 15);
    const signingSecretSha256Hex = createHash('sha256').update(signingSecret, 'utf8').digest('hex');
    const now = new Date().toISOString();

    const record: WebhookRecord = {
      id,
      applicationId: principal.applicationId,
      organizationId: principal.organizationId,
      ownerUserId: principal.ownerUserId,
      environment: principal.environment,
      targetUrl: normalizedUrl,
      events: [...new Set(dto.events)],
      signingSecret,
      signingSecretSha256Hex,
      secretPrefix,
      status: 'active',
      consecutiveFailures: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.webhooks.set(id, record);

    try {
      await this.supabase
        ?.getAdminClient()
        .from('webhook_endpoints')
        .insert({
          id,
          application_id: record.applicationId,
          organization_id: record.organizationId,
          owner_user_id: record.ownerUserId,
          environment: record.environment,
          target_url: record.targetUrl,
          events: record.events,
          signing_secret_sha256: Buffer.from(signingSecretSha256Hex, 'hex'),
          secret_prefix: secretPrefix,
          status: 'active',
        });
    } catch {
      // Best-effort
    }

    await this.audit.record({
      actorUserId: principal.userId,
      organizationId: principal.organizationId,
      action: 'webhook.create',
      targetType: 'webhook_endpoint',
      targetId: id,
      outcome: 'success',
      details: { environment: principal.environment, events: record.events },
    });

    return { webhook: toPublicWebhookView(record), signingSecret };
  }

  listWebhooks(principal: PublicApiPrincipal): WebhookPublicView[] {
    return [...this.webhooks.values()]
      .filter((w) => w.applicationId === principal.applicationId)
      .map(toPublicWebhookView);
  }

  async updateWebhook(
    principal: PublicApiPrincipal,
    webhookId: string,
    dto: UpdateWebhookDto,
  ): Promise<WebhookPublicView> {
    const hook = this.requireAppWebhook(principal, webhookId);
    if (dto.targetUrl !== undefined) {
      const { normalizedUrl } = await validateWebhookTargetUrl(
        dto.targetUrl,
        this.dnsLookup ?? defaultDnsLookup,
      );
      hook.targetUrl = normalizedUrl;
    }
    if (dto.events !== undefined) {
      hook.events = [...new Set(dto.events)];
    }
    if (dto.status !== undefined) {
      hook.status = dto.status;
      if (dto.status === 'active') hook.consecutiveFailures = 0;
    }
    hook.updatedAt = new Date().toISOString();
    return toPublicWebhookView(hook);
  }

  async deleteWebhook(
    principal: PublicApiPrincipal,
    webhookId: string,
  ): Promise<{ deleted: true }> {
    const hook = this.requireAppWebhook(principal, webhookId);
    this.webhooks.delete(hook.id);
    await this.audit.record({
      actorUserId: principal.userId,
      organizationId: principal.organizationId,
      action: 'webhook.delete',
      targetType: 'webhook_endpoint',
      targetId: hook.id,
      outcome: 'success',
    });
    return { deleted: true };
  }

  listDeliveries(principal: PublicApiPrincipal, webhookId: string): WebhookDeliveryRecord[] {
    this.requireAppWebhook(principal, webhookId);
    return [...this.deliveries.values()]
      .filter((d) => d.webhookId === webhookId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async dispatchEvent(params: {
    environment: DeveloperEnvironment;
    organizationId: string | null;
    applicationId?: string;
    eventType: WebhookEventType;
    data: Record<string, unknown>;
  }): Promise<WebhookDeliveryRecord[]> {
    assertNoForbiddenDiagnosticKeys(params.data);

    const targets = [...this.webhooks.values()].filter(
      (w) =>
        w.status === 'active' &&
        w.environment === params.environment &&
        (params.applicationId ? w.applicationId === params.applicationId : true) &&
        (params.organizationId ? w.organizationId === params.organizationId : true) &&
        w.events.includes(params.eventType),
    );

    const results: WebhookDeliveryRecord[] = [];
    for (const hook of targets) {
      const delivery = await this.deliverToEndpoint(hook, params.eventType, params.data, 1);
      results.push(delivery);
    }
    return results;
  }

  async retryDelivery(
    principal: PublicApiPrincipal,
    webhookId: string,
    deliveryId: string,
  ): Promise<WebhookDeliveryRecord> {
    const hook = this.requireAppWebhook(principal, webhookId);
    const existing = this.deliveries.get(deliveryId);
    if (!existing || existing.webhookId !== hook.id) {
      throw new NotFoundException({
        code: 'WEBHOOK_DELIVERY_NOT_FOUND',
        message: 'Webhook delivery record not found.',
      });
    }
    return this.deliverToEndpoint(
      hook,
      existing.eventType,
      existing.payload,
      existing.attemptCount + 1,
      existing,
    );
  }

  // ----------------------------------------------------------------- helpers

  private async deliverToEndpoint(
    hook: WebhookRecord,
    eventType: WebhookEventType,
    data: Record<string, unknown>,
    attemptCount: number,
    existing?: WebhookDeliveryRecord,
  ): Promise<WebhookDeliveryRecord> {
    const deliveryId = existing?.id ?? randomUUID();
    const timestampUnix = Math.floor(Date.now() / 1000);
    const envelope = {
      id: deliveryId,
      event: eventType,
      environment: hook.environment,
      timestamp: new Date(timestampUnix * 1000).toISOString(),
      data,
    };
    const rawBody = JSON.stringify(envelope);
    const signature = createHmac('sha256', hook.signingSecret)
      .update(`${timestampUnix}.${deliveryId}.${rawBody}`, 'utf8')
      .digest('hex');

    let status: WebhookDeliveryRecord['status'] = 'failed';
    let httpStatus: number | null = null;
    let lastError: string | null = null;
    let nextRetryAt: string | null = null;
    let deliveredAt: string | null = null;

    // Anti-DNS-rebinding: re-validate DNS and blocked IP ranges immediately before outbound fetch
    try {
      await validateWebhookTargetUrl(hook.targetUrl, this.dnsLookup ?? defaultDnsLookup);
      const transport = this.transport ?? defaultWebhookHttpTransport;
      const res = await transport({
        url: hook.targetUrl,
        headers: {
          'content-type': 'application/json',
          'x-remotex-delivery-id': deliveryId,
          'x-remotex-event': eventType,
          'x-remotex-signature': `t=${timestampUnix},v1=${signature}`,
        },
        body: rawBody,
        timeoutMs: DELIVERY_TIMEOUT_MS,
      });
      httpStatus = res.status;
      if (res.status >= 200 && res.status < 300) {
        status = 'delivered';
        deliveredAt = new Date().toISOString();
        hook.consecutiveFailures = 0;
        if (hook.status === 'disabled_failing') hook.status = 'active';
      } else {
        throw new Error(`HTTP ${res.status}`);
      }
    } catch (err) {
      lastError = extractSafeError(err);
      hook.consecutiveFailures += 1;
      if (hook.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        hook.status = 'disabled_failing';
        status = 'failed';
      } else {
        status = 'retrying';
        const backoffMs = Math.min(3600_000, 30_000 * 2 ** (attemptCount - 1));
        nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
      }
    }

    hook.updatedAt = new Date().toISOString();

    const record: WebhookDeliveryRecord = {
      id: deliveryId,
      webhookId: hook.id,
      eventType,
      payload: data,
      status,
      httpStatus,
      attemptCount,
      nextRetryAt,
      lastError,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      deliveredAt,
    };
    this.deliveries.set(deliveryId, record);

    await this.audit.record({
      actorUserId: hook.ownerUserId,
      organizationId: hook.organizationId,
      action: status === 'delivered' ? 'webhook.delivery.succeeded' : 'webhook.delivery.failed',
      targetType: 'webhook_delivery',
      targetId: deliveryId,
      outcome: status === 'delivered' ? 'success' : 'error',
      details: {
        webhookId: hook.id,
        eventType,
        httpStatus,
        consecutiveFailures: hook.consecutiveFailures,
      },
    });

    return record;
  }

  private requireAppWebhook(principal: PublicApiPrincipal, webhookId: string): WebhookRecord {
    const hook = this.webhooks.get(webhookId);
    if (!hook || hook.applicationId !== principal.applicationId) {
      throw new NotFoundException({
        code: 'WEBHOOK_NOT_FOUND',
        message: 'Webhook endpoint not found for this application.',
      });
    }
    return hook;
  }
}

function toPublicWebhookView(hook: WebhookRecord): WebhookPublicView {
  return {
    id: hook.id,
    applicationId: hook.applicationId,
    organizationId: hook.organizationId,
    environment: hook.environment,
    targetUrl: hook.targetUrl,
    events: [...hook.events],
    secretPrefix: hook.secretPrefix,
    status: hook.status,
    consecutiveFailures: hook.consecutiveFailures,
    createdAt: hook.createdAt,
    updatedAt: hook.updatedAt,
  };
}

function extractSafeError(err: unknown): string {
  if (
    err &&
    typeof err === 'object' &&
    'getResponse' in err &&
    typeof err.getResponse === 'function'
  ) {
    const resp = err.getResponse() as { code?: string; message?: string } | undefined;
    if (resp?.code) return `${resp.code}: ${resp.message ?? 'Blocked'}`;
  }
  if (err instanceof Error) return err.message.slice(0, 200);
  return 'Unknown webhook delivery failure.';
}
