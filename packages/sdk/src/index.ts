import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const PUBLIC_API_SCOPES = [
  'devices:read',
  'devices:write',
  'organizations:read',
  'sessions:read',
  'sessions:write',
  'diagnostics:read',
  'webhooks:manage',
] as const;

export type PublicApiScope = (typeof PUBLIC_API_SCOPES)[number];

export class RemoteXApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;

  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.name = 'RemoteXApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

export interface RemoteXClientOptions {
  /** Base API URL including `/api/v1`, e.g. `https://api.remotex.io/api/v1` or local loopback. */
  baseUrl: string;
  accessToken?: string;
  clientCredentials?: {
    clientId: string;
    clientSecret: string;
    scopes?: PublicApiScope[];
  };
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
}

export interface OauthTokenResponse {
  tokenType: 'Bearer';
  accessToken: string;
  expiresIn: number;
  refreshToken?: string;
  scope: string;
  environment: 'sandbox' | 'production';
}

export interface PublicDeviceSummary {
  deviceUuid: string;
  publicDeviceId: string;
  deviceName: string;
  os: string;
  osVersion: string;
  arch: string;
  appVersion: string;
  presenceState: string;
  isSimulatedSandboxData?: boolean;
}

export interface PublicPaginatedList<T> {
  environment: 'sandbox' | 'production';
  total: number;
  limit: number;
  offset: number;
  items: T[];
}

export interface WebhookPublicRecord {
  id: string;
  applicationId: string;
  environment: 'sandbox' | 'production';
  targetUrl: string;
  events: string[];
  secretPrefix: string;
  status: string;
  consecutiveFailures: number;
}

export interface WebhookDeliveryView {
  id: string;
  webhookId: string;
  eventType: string;
  status: 'delivered' | 'retrying' | 'failed';
  httpStatus: number | null;
  attemptCount: number;
  lastError: string | null;
}

/** Generates an RFC 7636 S256 PKCE verifier and challenge pair. */
export function createPkcePair(): {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
} {
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier, 'utf8').digest('base64url');
  return { codeVerifier, codeChallenge, codeChallengeMethod: 'S256' };
}

/**
 * Verifies an outgoing RemoteX webhook signature header (`t=<unix>,v1=<hex>`)
 * against `${timestampUnix}.${deliveryId}.${rawPayload}` using constant-time comparison
 * and enforces timestamp skew protection against replay attacks.
 */
export function verifyWebhookSignature(params: {
  payload: string | Buffer;
  signatureHeader: string;
  deliveryId: string;
  secret: string;
  toleranceSeconds?: number;
  nowUnix?: number;
}): { valid: boolean; reason?: string } {
  const parts = params.signatureHeader.split(',');
  let tsRaw: string | undefined;
  let v1Hex: string | undefined;
  for (const part of parts) {
    const [k, v] = part.split('=');
    if (k?.trim() === 't') tsRaw = v?.trim();
    if (k?.trim() === 'v1') v1Hex = v?.trim();
  }
  if (!tsRaw || !v1Hex || !/^[0-9]+$/.test(tsRaw) || !/^[0-9a-fA-F]{64}$/.test(v1Hex)) {
    return { valid: false, reason: 'Malformed X-RemoteX-Signature header.' };
  }

  const ts = Number(tsRaw);
  const now = params.nowUnix ?? Math.floor(Date.now() / 1000);
  const tolerance = params.toleranceSeconds ?? 300;
  if (Math.abs(now - ts) > tolerance) {
    return { valid: false, reason: 'Webhook timestamp outside allowed tolerance window.' };
  }

  const bodyStr = Buffer.isBuffer(params.payload)
    ? params.payload.toString('utf8')
    : params.payload;
  const expectedHex = createHmac('sha256', params.secret)
    .update(`${ts}.${params.deliveryId}.${bodyStr}`, 'utf8')
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const receivedBuf = Buffer.from(v1Hex, 'hex');
  if (expectedBuf.length !== receivedBuf.length || !timingSafeEqual(expectedBuf, receivedBuf)) {
    return { valid: false, reason: 'Webhook HMAC signature mismatch.' };
  }
  return { valid: true };
}

export class RemoteXClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly clientCreds?: RemoteXClientOptions['clientCredentials'];
  private accessToken?: string;
  private accessTokenExpiresAt = 0;

  constructor(options: RemoteXClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.accessToken = options.accessToken;
    if (options.accessToken) {
      this.accessTokenExpiresAt = Number.MAX_SAFE_INTEGER;
    }
    this.clientCreds = options.clientCredentials;
    this.timeoutMs = options.timeoutMs ?? 8000;
    this.maxRetries = Math.max(0, options.maxRetries ?? 1);
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async exchangeAuthorizationCode(params: {
    clientId: string;
    clientSecret?: string;
    code: string;
    redirectUri: string;
    codeVerifier: string;
  }): Promise<OauthTokenResponse> {
    return this.rawRequest<OauthTokenResponse>('/oauth/token', {
      method: 'POST',
      skipAuth: true,
      body: { grantType: 'authorization_code', ...params },
    });
  }

  async refreshAccessToken(params: {
    refreshToken: string;
    clientId?: string;
    clientSecret?: string;
    scopes?: PublicApiScope[];
  }): Promise<OauthTokenResponse> {
    return this.rawRequest<OauthTokenResponse>('/oauth/token', {
      method: 'POST',
      skipAuth: true,
      body: { grantType: 'refresh_token', ...params },
    });
  }

  async revokeToken(token: string): Promise<{ revoked: true }> {
    return this.rawRequest<{ revoked: true }>('/oauth/revoke', {
      method: 'POST',
      skipAuth: true,
      body: { token },
    });
  }

  getOpenApiSpec(): Promise<Record<string, unknown>> {
    return this.rawRequest('/public/openapi.json', { method: 'GET', skipAuth: true });
  }

  listDevices(params?: {
    limit?: number;
    offset?: number;
    os?: 'windows' | 'macos' | 'linux';
  }): Promise<PublicPaginatedList<PublicDeviceSummary>> {
    const qs = new URLSearchParams();
    if (params?.limit !== undefined) qs.set('limit', String(params.limit));
    if (params?.offset !== undefined) qs.set('offset', String(params.offset));
    if (params?.os) qs.set('os', params.os);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.rawRequest(`/public/devices${suffix}`, { method: 'GET' });
  }

  getDevice(deviceUuid: string): Promise<PublicDeviceSummary> {
    return this.rawRequest(`/public/devices/${encodeURIComponent(deviceUuid)}`, { method: 'GET' });
  }

  renameDevice(deviceUuid: string, deviceName: string): Promise<PublicDeviceSummary> {
    return this.rawRequest(`/public/devices/${encodeURIComponent(deviceUuid)}`, {
      method: 'PATCH',
      body: { deviceName },
    });
  }

  getOrganization(orgId: string): Promise<{
    organization: { id: string; name: string; slug: string; aiEnabled: boolean };
    members: Array<{ organizationId: string; userId: string; role: string }>;
    teams: Array<{ id: string; name: string }>;
  }> {
    return this.rawRequest(`/public/organizations/${encodeURIComponent(orgId)}`, { method: 'GET' });
  }

  listSessions(params?: { limit?: number; offset?: number }) {
    const qs = new URLSearchParams();
    if (params?.limit !== undefined) qs.set('limit', String(params.limit));
    if (params?.offset !== undefined) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.rawRequest<{ total: number; items: Array<Record<string, unknown>> }>(
      `/public/sessions${suffix}`,
      { method: 'GET' },
    );
  }

  getSession(sessionId: string): Promise<Record<string, unknown>> {
    return this.rawRequest(`/public/sessions/${encodeURIComponent(sessionId)}`, { method: 'GET' });
  }

  terminateSession(
    sessionId: string,
    idempotencyKey?: string,
  ): Promise<{ sessionId: string; status: string }> {
    return this.rawRequest(`/public/sessions/${encodeURIComponent(sessionId)}/terminate`, {
      method: 'POST',
      idempotencyKey,
    });
  }

  getDeviceHealth(deviceUuid: string): Promise<Record<string, unknown>> {
    return this.rawRequest(`/public/diagnostics/devices/${encodeURIComponent(deviceUuid)}/health`, {
      method: 'GET',
    });
  }

  createWebhook(
    params: { targetUrl: string; events: string[] },
    idempotencyKey?: string,
  ): Promise<{ webhook: WebhookPublicRecord; signingSecret: string }> {
    return this.rawRequest('/public/webhooks', {
      method: 'POST',
      body: params,
      idempotencyKey,
    });
  }

  listWebhooks(): Promise<{ items: WebhookPublicRecord[] }> {
    return this.rawRequest('/public/webhooks', { method: 'GET' });
  }

  deleteWebhook(webhookId: string): Promise<{ deleted: true }> {
    return this.rawRequest(`/public/webhooks/${encodeURIComponent(webhookId)}`, {
      method: 'DELETE',
    });
  }

  listWebhookDeliveries(webhookId: string): Promise<{ items: WebhookDeliveryView[] }> {
    return this.rawRequest(`/public/webhooks/${encodeURIComponent(webhookId)}/deliveries`, {
      method: 'GET',
    });
  }

  retryWebhookDelivery(webhookId: string, deliveryId: string): Promise<WebhookDeliveryView> {
    return this.rawRequest(
      `/public/webhooks/${encodeURIComponent(webhookId)}/deliveries/${encodeURIComponent(deliveryId)}/retry`,
      { method: 'POST' },
    );
  }

  simulateSandboxEvent(params: { eventType: string; deviceId?: string }): Promise<{
    simulated: true;
    isSimulatedSandboxData: true;
    deliveries: WebhookDeliveryView[];
  }> {
    return this.rawRequest('/public/sandbox/simulate-event', {
      method: 'POST',
      body: params,
    });
  }

  private async ensureAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt - 10_000) {
      return this.accessToken;
    }
    if (!this.clientCreds) {
      throw new RemoteXApiError(
        401,
        'NO_CREDENTIALS',
        'No accessToken or clientCredentials configured on RemoteXClient.',
      );
    }
    const tokenResp = await this.rawRequest<OauthTokenResponse>('/oauth/token', {
      method: 'POST',
      skipAuth: true,
      body: {
        grantType: 'client_credentials',
        clientId: this.clientCreds.clientId,
        clientSecret: this.clientCreds.clientSecret,
        ...(this.clientCreds.scopes ? { scopes: this.clientCreds.scopes } : {}),
      },
    });
    this.accessToken = tokenResp.accessToken;
    this.accessTokenExpiresAt = Date.now() + tokenResp.expiresIn * 1000;
    return this.accessToken;
  }

  private async rawRequest<T>(
    path: string,
    opts: {
      method: string;
      body?: unknown;
      skipAuth?: boolean;
      idempotencyKey?: string;
    },
  ): Promise<T> {
    const token = opts.skipAuth ? undefined : await this.ensureAccessToken();

    let attempt = 0;
    while (true) {
      const headers: Record<string, string> = {
        accept: 'application/json',
        ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(opts.idempotencyKey ? { 'idempotency-key': opts.idempotencyKey } : {}),
      };

      const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: opts.method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      const requestId = res.headers.get('x-request-id') ?? undefined;
      if ((res.status === 429 || res.status === 503) && attempt < this.maxRetries) {
        attempt += 1;
        await new Promise((r) => setTimeout(r, 50 * attempt));
        continue;
      }

      const text = await res.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      } catch {
        parsed = null;
      }

      if (!res.ok) {
        throw new RemoteXApiError(
          res.status,
          typeof parsed?.code === 'string' ? parsed.code : `HTTP_${res.status}`,
          typeof parsed?.message === 'string' ? parsed.message : `Request failed (${res.status})`,
          requestId,
        );
      }

      return parsed as T;
    }
  }
}
