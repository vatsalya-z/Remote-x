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

function envApiBaseUrl(): string | undefined {
  if (typeof import.meta === 'undefined') return undefined;
  return (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_API_BASE_URL;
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
  return (envApiBaseUrl() || 'http://localhost:4000/api/v1').replace(/\/+$/, '');
}

export function setApiBaseUrl(url: string): void {
  const trimmed = url.trim().replace(/\/+$/, '');
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (trimmed) {
        window.localStorage.setItem(API_URL_STORAGE_KEY, trimmed);
      } else {
        window.localStorage.removeItem(API_URL_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage access errors in restricted webviews.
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
  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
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
