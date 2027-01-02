import type {
  AddressBookEntryDto,
  AiServiceStatusDto,
  AuthUserDto,
  IncomingConnectionRequestDto,
  LocalHealthSnapshotDto,
  SessionHistoryItemDto,
  SessionPermissionsDto,
  TroubleshootResultDto,
} from '../types/desktop';

const API_URL_STORAGE_KEY = 'remotex_api_base_url';
const CUSTOM_API_OVERRIDE_KEY = 'remotex_custom_api_override';

export const API_URL_UPDATED_EVENT = 'remotex:api-url-updated';
export const DEFAULT_ENDPOINT_DISCOVERY_URL =
  'https://wckruqmijgvkdajaezyd.supabase.co/storage/v1/object/public/remotex-bootstrap/endpoint.json';

export interface DiscoveredServerEndpoint {
  apiBaseUrl: string;
  wsUrl: string;
  updatedAt?: string;
}

function envValue(name: string): string | undefined {
  if (typeof import.meta === 'undefined') return undefined;
  return (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[name];
}

export function getEndpointDiscoveryUrl(): string {
  return (envValue('VITE_ENDPOINT_DISCOVERY_URL') || DEFAULT_ENDPOINT_DISCOVERY_URL).trim();
}

export function isCustomApiUrlOverride(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(CUSTOM_API_OVERRIDE_KEY) === '1';
    }
  } catch {
    // Ignore storage access errors in restricted webviews.
  }
  return false;
}

export function clearCustomApiUrlOverride(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(CUSTOM_API_OVERRIDE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted webviews.
  }
}

export function getApiBaseUrl(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(API_URL_STORAGE_KEY)?.trim();
      if (saved) return saved.replace(/\/+$/, '');
    }
  } catch {
    // Ignore storage access errors in restricted webviews.
  }
  return (envValue('VITE_API_BASE_URL') || 'http://localhost:4000/api/v1').replace(/\/+$/, '');
}

export function setApiBaseUrl(url: string, options?: { manual?: boolean }): void {
  const trimmed = url.trim().replace(/\/+$/, '');
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (trimmed) {
        window.localStorage.setItem(API_URL_STORAGE_KEY, trimmed);
      } else {
        window.localStorage.removeItem(API_URL_STORAGE_KEY);
      }
      if (options?.manual === true) {
        if (trimmed) {
          window.localStorage.setItem(CUSTOM_API_OVERRIDE_KEY, '1');
        } else {
          window.localStorage.removeItem(CUSTOM_API_OVERRIDE_KEY);
        }
      } else if (options?.manual === false) {
        window.localStorage.removeItem(CUSTOM_API_OVERRIDE_KEY);
      }
    }
  } catch {
    // Ignore storage access errors in restricted webviews.
  }

  if (typeof window !== 'undefined' && trimmed) {
    window.dispatchEvent(
      new CustomEvent(API_URL_UPDATED_EVENT, {
        detail: { apiBaseUrl: trimmed, wsUrl: deriveWsSignalingUrl(trimmed) },
      }),
    );
  }
}

export function deriveWsSignalingUrl(apiBaseUrl: string): string {
  const normalized = apiBaseUrl.trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(normalized);
    parsed.protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    parsed.pathname = '/v1/ws';
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return normalized
      .replace(/^https:\/\//i, 'wss://')
      .replace(/^http:\/\//i, 'ws://')
      .replace(/\/api\/v1$/i, '/v1/ws');
  }
}

export async function discoverLiveServerEndpoint(options?: {
  force?: boolean;
  timeoutMs?: number;
}): Promise<DiscoveredServerEndpoint | null> {
  if (!options?.force && isCustomApiUrlOverride()) {
    return null;
  }
  const discoveryUrl = getEndpointDiscoveryUrl();
  if (!discoveryUrl) return null;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), options?.timeoutMs ?? 5000);
  try {
    const sep = discoveryUrl.includes('?') ? '&' : '?';
    const res = await fetch(`${discoveryUrl}${sep}t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      apiBaseUrl?: unknown;
      wsUrl?: unknown;
      updatedAt?: unknown;
    };
    const apiBaseUrl =
      typeof data.apiBaseUrl === 'string' ? data.apiBaseUrl.trim().replace(/\/+$/, '') : '';
    if (!/^https?:\/\//i.test(apiBaseUrl)) {
      return null;
    }
    const wsUrl =
      typeof data.wsUrl === 'string' && /^wss?:\/\//i.test(data.wsUrl.trim())
        ? data.wsUrl.trim()
        : deriveWsSignalingUrl(apiBaseUrl);
    setApiBaseUrl(apiBaseUrl, { manual: false });
    return {
      apiBaseUrl,
      wsUrl,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function apiFetch<T>(
  path: string,
  options: { method?: string; token?: string | null; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const init: RequestInit = {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  };

  const currentBase = getApiBaseUrl();
  let res: Response;
  let shouldRetryDiscovery = false;
  let networkError: unknown = null;

  try {
    res = await fetch(`${currentBase}${path}`, init);
    if ((res.status === 502 || res.status === 503 || res.status === 530) && !isCustomApiUrlOverride()) {
      shouldRetryDiscovery = true;
    }
  } catch (err) {
    networkError = err;
    res = undefined as unknown as Response;
    if (!isCustomApiUrlOverride()) {
      shouldRetryDiscovery = true;
    } else {
      throw err;
    }
  }

  if (shouldRetryDiscovery) {
    const discovered = await discoverLiveServerEndpoint({ force: true });
    if (discovered && discovered.apiBaseUrl !== currentBase) {
      res = await fetch(`${discovered.apiBaseUrl}${path}`, init);
    } else if (networkError !== null) {
      throw networkError;
    }
  }

  const text = await res.text();
  const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!res.ok) {
    const msg =
      typeof parsed.detail === 'string'
        ? parsed.detail
        : typeof parsed.message === 'string'
          ? parsed.message
          : `Request failed with HTTP ${res.status}`;
    throw new Error(msg);
  }
  return parsed as T;
}

export interface AuthSessionResponse {
  user: AuthUserDto;
  requiresEmailVerification?: boolean;
  session: {
    accessToken: string;
    refreshToken: string;
    expiresAt: number | null;
  } | null;
}

export async function loginAccount(email: string, password: string): Promise<AuthSessionResponse> {
  return apiFetch<AuthSessionResponse>('/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

export async function refreshAuthSession(refreshToken: string): Promise<AuthSessionResponse> {
  return apiFetch<AuthSessionResponse>('/auth/refresh', {
    method: 'POST',
    body: { refreshToken },
  });
}

export async function registerAccount(
  email: string,
  password: string,
  displayName: string,
): Promise<AuthSessionResponse> {
  return apiFetch<AuthSessionResponse>('/auth/register', {
    method: 'POST',
    body: { email, password, displayName },
  });
}

export async function requestPasswordReset(email: string): Promise<{ sent: boolean }> {
  return apiFetch<{ sent: boolean }>('/auth/password-reset', {
    method: 'POST',
    body: { email },
  });
}

export async function enrollTotpMfa(token: string) {
  return apiFetch<{ factorId: string; type: string; totpUri: string; qrCodeSvg: string }>(
    '/auth/mfa/enroll',
    { method: 'POST', token },
  );
}

export async function verifyTotpMfa(token: string, factorId: string, code: string) {
  return apiFetch<{ verified: boolean }>('/auth/mfa/verify', {
    method: 'POST',
    token,
    body: { factorId, code },
  });
}

export async function logoutAccount(token: string): Promise<void> {
  await apiFetch('/auth/logout', { method: 'POST', token });
}

export async function fetchAddressBook(
  token: string,
  search?: string,
): Promise<{ items: AddressBookEntryDto[] }> {
  const qs = search?.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
  return apiFetch<{ items: AddressBookEntryDto[] }>(`/address-book${qs}`, { token });
}

export async function addAddressBookEntry(
  token: string,
  payload: { targetPublicDeviceId: string; alias: string; notes?: string },
): Promise<AddressBookEntryDto> {
  return apiFetch<AddressBookEntryDto>('/address-book', {
    method: 'POST',
    token,
    body: payload,
  });
}

export async function deleteAddressBookEntry(token: string, entryId: string): Promise<void> {
  await apiFetch(`/address-book/${encodeURIComponent(entryId)}`, {
    method: 'DELETE',
    token,
  });
}

export async function fetchSessionHistory(
  token: string,
): Promise<{ total: number; items: SessionHistoryItemDto[] }> {
  return apiFetch<{ total: number; items: SessionHistoryItemDto[] }>('/sessions', { token });
}

export async function fetchIncomingRequests(
  token: string,
): Promise<{ items: IncomingConnectionRequestDto[] }> {
  return apiFetch<{ items: IncomingConnectionRequestDto[] }>('/sessions/requests/incoming', {
    token,
  });
}

export async function respondIncomingRequest(
  token: string,
  requestId: string,
  decision: 'approve' | 'reject',
  grantedCapabilities?: SessionPermissionsDto,
) {
  return apiFetch<{ session: { id: string } | null }>(`/sessions/requests/${requestId}/respond`, {
    method: 'POST',
    token,
    body: { decision, grantedCapabilities },
  });
}

export async function terminateActiveSession(token: string, sessionId: string): Promise<void> {
  await apiFetch(`/sessions/${encodeURIComponent(sessionId)}/terminate`, {
    method: 'POST',
    token,
    body: { reason: 'host_kill_switch' },
  });
}

export async function fetchAiStatus(token: string): Promise<AiServiceStatusDto> {
  return apiFetch<AiServiceStatusDto>('/ai/status', { token });
}

export async function submitDeviceHealthSnapshot(
  token: string,
  deviceUuid: string,
  snapshot: LocalHealthSnapshotDto,
  includeAiExplanation: boolean,
) {
  return apiFetch<{
    deviceUuid: string;
    recordedAt: string;
    observedHealth: Record<string, unknown>;
    aiStatus: string;
    aiExplanation: unknown;
  }>(`/ai/devices/${encodeURIComponent(deviceUuid)}/health`, {
    method: 'POST',
    token,
    body: { ...snapshot, includeAiExplanation },
  });
}

export async function submitTroubleshootQuestion(
  token: string,
  payload: {
    question: string;
    consentToInspectDiagnostics: boolean;
    deviceUuid?: string;
    os?: 'windows' | 'macos' | 'linux';
    includeAiExplanation?: boolean;
  },
): Promise<TroubleshootResultDto> {
  return apiFetch<TroubleshootResultDto>('/ai/troubleshoot', {
    method: 'POST',
    token,
    body: payload,
  });
}
