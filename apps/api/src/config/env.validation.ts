export interface ValidatedEnvConfig {
  NODE_ENV: 'development' | 'test' | 'production' | 'staging';
  APP_VERSION: string;
  PORT: number;
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  SUPABASE_SECRET_KEY: string;
  REDIS_URL?: string;
  STUN_URLS: string[];
  TURN_URLS: string[];
  TURN_SHARED_SECRET?: string;
  TURN_STATIC_USERNAME?: string;
  TURN_STATIC_CREDENTIAL?: string;
  TURN_CREDENTIAL_TTL_SECONDS: number;
  CORS_ORIGINS: string[];
  BILLING_RAZORPAY_WEBHOOK_SECRET?: string;
  BILLING_STRIPE_WEBHOOK_SECRET?: string;
  ADMIN_USER_EMAILS: string[];
  AI_PROVIDER: 'disabled' | 'openai_compatible';
  AI_PROVIDER_BASE_URL?: string;
  AI_PROVIDER_API_KEY?: string;
  AI_PROVIDER_MODEL?: string;
  AI_REQUEST_TIMEOUT_MS: number;
  AI_USER_MONTHLY_REQUEST_LIMIT: number;
  AI_ORG_MONTHLY_REQUEST_LIMIT: number;
  AI_INPUT_COST_PER_1M_MICRO_USD?: number;
  AI_OUTPUT_COST_PER_1M_MICRO_USD?: number;
  REMOTEX_REGION: 'ap-south-1' | 'ap-southeast-1' | 'eu-central-1' | 'us-east-1';
  REMOTEX_INSTANCE_ID: string;
}

const ALLOWED_NODE_ENVS = new Set(['development', 'test', 'production', 'staging']);
const ALLOWED_AI_PROVIDERS = new Set(['disabled', 'openai_compatible']);
const ALLOWED_REGIONS = new Set(['ap-south-1', 'ap-southeast-1', 'eu-central-1', 'us-east-1']);

export function validateEnv(raw: Record<string, unknown>): ValidatedEnvConfig {
  const nodeEnvRaw = String(raw.NODE_ENV ?? 'development').trim();
  if (!ALLOWED_NODE_ENVS.has(nodeEnvRaw)) {
    throw new Error(
      `Invalid NODE_ENV "${nodeEnvRaw}". Expected development, test, staging, or production.`,
    );
  }

  const appVersion = String(raw.APP_VERSION ?? '0.1.0').trim();
  if (!appVersion) {
    throw new Error('APP_VERSION cannot be empty.');
  }

  const portRaw = raw.PORT === undefined || raw.PORT === '' ? '4000' : String(raw.PORT).trim();
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT "${portRaw}". Expected integer between 1 and 65535.`);
  }

  const supabaseUrl = requireHttpsUrl(raw.SUPABASE_URL, 'SUPABASE_URL');
  const publishableKey = requireNonEmpty(raw.SUPABASE_PUBLISHABLE_KEY, 'SUPABASE_PUBLISHABLE_KEY');
  const secretKey = requireNonEmpty(raw.SUPABASE_SECRET_KEY, 'SUPABASE_SECRET_KEY');

  if (publishableKey.startsWith('sb_secret_')) {
    throw new Error('SUPABASE_PUBLISHABLE_KEY must not be a server secret key.');
  }

  if (secretKey.startsWith('sb_publishable_')) {
    throw new Error('SUPABASE_SECRET_KEY must not be a publishable key.');
  }

  const redisUrl = optionalNonEmpty(raw.REDIS_URL);
  const stunUrls = splitCsv(raw.STUN_URLS);
  const turnUrls = splitCsv(raw.TURN_URLS);
  const turnSharedSecret = optionalNonEmpty(raw.TURN_SHARED_SECRET);
  const turnStaticUsername = optionalNonEmpty(raw.TURN_STATIC_USERNAME);
  const turnStaticCredential = optionalNonEmpty(raw.TURN_STATIC_CREDENTIAL);
  if (Boolean(turnStaticUsername) !== Boolean(turnStaticCredential)) {
    throw new Error(
      'TURN_STATIC_USERNAME and TURN_STATIC_CREDENTIAL must both be set together (for external TURN providers like Metered.ca).',
    );
  }
  if (turnStaticUsername && turnUrls.length === 0) {
    throw new Error(
      'TURN_URLS must be set when using TURN_STATIC_USERNAME / TURN_STATIC_CREDENTIAL.',
    );
  }

  const ttlRaw =
    raw.TURN_CREDENTIAL_TTL_SECONDS === undefined || raw.TURN_CREDENTIAL_TTL_SECONDS === ''
      ? '600'
      : String(raw.TURN_CREDENTIAL_TTL_SECONDS).trim();
  const turnTtl = Number(ttlRaw);
  if (!Number.isInteger(turnTtl) || turnTtl < 30 || turnTtl > 3600) {
    throw new Error(
      `Invalid TURN_CREDENTIAL_TTL_SECONDS "${ttlRaw}". Expected integer between 30 and 3600.`,
    );
  }

  const corsRaw =
    optionalNonEmpty(raw.CORS_ORIGINS) ??
    'http://localhost:1420,http://localhost:3000,http://localhost:3001,http://localhost:3002,http://127.0.0.1:1420,http://127.0.0.1:3000,http://127.0.0.1:3001,http://127.0.0.1:3002,tauri://localhost,http://tauri.localhost,https://tauri.localhost';
  const corsOrigins = splitCsv(corsRaw);
  const razorpayWebhookSecret = optionalNonEmpty(raw.BILLING_RAZORPAY_WEBHOOK_SECRET);
  const stripeWebhookSecret = optionalNonEmpty(raw.BILLING_STRIPE_WEBHOOK_SECRET);
  const adminUserEmails = splitCsv(raw.ADMIN_USER_EMAILS).map((e) => e.toLowerCase());

  const aiProviderRaw = (optionalNonEmpty(raw.AI_PROVIDER) ?? 'disabled').toLowerCase();
  if (!ALLOWED_AI_PROVIDERS.has(aiProviderRaw)) {
    throw new Error(
      `Invalid AI_PROVIDER "${aiProviderRaw}". Expected disabled or openai_compatible.`,
    );
  }
  const aiProvider = aiProviderRaw as ValidatedEnvConfig['AI_PROVIDER'];
  const aiProviderBaseUrl =
    aiProvider === 'openai_compatible'
      ? requireHttpsUrl(raw.AI_PROVIDER_BASE_URL, 'AI_PROVIDER_BASE_URL')
      : optionalNonEmpty(raw.AI_PROVIDER_BASE_URL);
  const aiProviderApiKey =
    aiProvider === 'openai_compatible'
      ? requireNonEmpty(raw.AI_PROVIDER_API_KEY, 'AI_PROVIDER_API_KEY')
      : optionalNonEmpty(raw.AI_PROVIDER_API_KEY);
  const aiProviderModel =
    aiProvider === 'openai_compatible'
      ? requireNonEmpty(raw.AI_PROVIDER_MODEL, 'AI_PROVIDER_MODEL')
      : optionalNonEmpty(raw.AI_PROVIDER_MODEL);

  const aiRequestTimeoutMs = parseIntRange(
    raw.AI_REQUEST_TIMEOUT_MS,
    'AI_REQUEST_TIMEOUT_MS',
    8000,
    500,
    30_000,
  );
  const aiUserMonthlyRequestLimit = parseIntRange(
    raw.AI_USER_MONTHLY_REQUEST_LIMIT,
    'AI_USER_MONTHLY_REQUEST_LIMIT',
    50,
    0,
    100_000,
  );
  const aiOrgMonthlyRequestLimit = parseIntRange(
    raw.AI_ORG_MONTHLY_REQUEST_LIMIT,
    'AI_ORG_MONTHLY_REQUEST_LIMIT',
    250,
    0,
    1_000_000,
  );
  const aiInputCostPer1MMicroUsd = parseOptionalNonNegativeInt(
    raw.AI_INPUT_COST_PER_1M_MICRO_USD,
    'AI_INPUT_COST_PER_1M_MICRO_USD',
  );
  const aiOutputCostPer1MMicroUsd = parseOptionalNonNegativeInt(
    raw.AI_OUTPUT_COST_PER_1M_MICRO_USD,
    'AI_OUTPUT_COST_PER_1M_MICRO_USD',
  );

  const regionRaw = optionalNonEmpty(raw.REMOTEX_REGION) ?? 'ap-south-1';
  if (!ALLOWED_REGIONS.has(regionRaw)) {
    throw new Error(
      `Invalid REMOTEX_REGION "${regionRaw}". Expected ap-south-1, ap-southeast-1, eu-central-1, or us-east-1.`,
    );
  }
  const instanceId = optionalNonEmpty(raw.REMOTEX_INSTANCE_ID) ?? `inst-${process.pid}`;

  return {
    NODE_ENV: nodeEnvRaw as ValidatedEnvConfig['NODE_ENV'],
    APP_VERSION: appVersion,
    PORT: port,
    SUPABASE_URL: supabaseUrl,
    SUPABASE_PUBLISHABLE_KEY: publishableKey,
    SUPABASE_SECRET_KEY: secretKey,
    REDIS_URL: redisUrl,
    STUN_URLS: stunUrls,
    TURN_URLS: turnUrls,
    TURN_SHARED_SECRET: turnSharedSecret,
    TURN_STATIC_USERNAME: turnStaticUsername,
    TURN_STATIC_CREDENTIAL: turnStaticCredential,
    TURN_CREDENTIAL_TTL_SECONDS: turnTtl,
    CORS_ORIGINS: corsOrigins,
    BILLING_RAZORPAY_WEBHOOK_SECRET: razorpayWebhookSecret,
    BILLING_STRIPE_WEBHOOK_SECRET: stripeWebhookSecret,
    ADMIN_USER_EMAILS: adminUserEmails,
    AI_PROVIDER: aiProvider,
    AI_PROVIDER_BASE_URL: aiProviderBaseUrl,
    AI_PROVIDER_API_KEY: aiProviderApiKey,
    AI_PROVIDER_MODEL: aiProviderModel,
    AI_REQUEST_TIMEOUT_MS: aiRequestTimeoutMs,
    AI_USER_MONTHLY_REQUEST_LIMIT: aiUserMonthlyRequestLimit,
    AI_ORG_MONTHLY_REQUEST_LIMIT: aiOrgMonthlyRequestLimit,
    AI_INPUT_COST_PER_1M_MICRO_USD: aiInputCostPer1MMicroUsd,
    AI_OUTPUT_COST_PER_1M_MICRO_USD: aiOutputCostPer1MMicroUsd,
    REMOTEX_REGION: regionRaw as ValidatedEnvConfig['REMOTEX_REGION'],
    REMOTEX_INSTANCE_ID: instanceId,
  };
}

function parseIntRange(
  val: unknown,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = optionalNonEmpty(val);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`Invalid ${name} "${raw}". Expected integer between ${min} and ${max}.`);
  }
  return n;
}

function parseOptionalNonNegativeInt(val: unknown, name: string): number | undefined {
  const raw = optionalNonEmpty(val);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`Invalid ${name} "${raw}". Expected non-negative integer.`);
  }
  return n;
}

function optionalNonEmpty(val: unknown): string | undefined {
  const trimmed = typeof val === 'string' ? val.trim() : '';
  return trimmed.length > 0 ? trimmed : undefined;
}

function splitCsv(val: unknown): string[] {
  const raw = optionalNonEmpty(val);
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function requireNonEmpty(val: unknown, name: string): string {
  const trimmed = typeof val === 'string' ? val.trim() : '';
  if (!trimmed) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return trimmed;
}

function requireHttpsUrl(val: unknown, name: string): string {
  const raw = requireNonEmpty(val, name);
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${name} must be a valid URL.`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`${name} must use https:// protocol.`);
  }
  return parsed.toString().replace(/\/+$/, '');
}
