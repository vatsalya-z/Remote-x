import { Channel, invoke } from '@tauri-apps/api/core';
import type {
  ApiHealthResponse,
  ConnectionAttemptResponse,
  ConnectionStatusDto,
  HardwareProfileDto,
  LocalHealthSnapshotDto,
  NativeDisplayDto,
  PreviewDeviceIdentityDto,
  RegisteredDeviceSummaryDto,
  SessionRuntimeSnapshotDto,
  SystemInfoDto,
} from '../types/desktop';

export function extractErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === 'string' && err.trim().length > 0) {
    return err;
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim().length > 0) {
      return msg;
    }
  }
  return fallback;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    '__TAURI_INTERNALS__' in (window as unknown as Record<string, unknown>)
  );
}

function browserPreviewSystemInfo(): SystemInfoDto {
  return {
    appName: 'RemoteX',
    appVersion: '0.1.0',
    runtimeMode: 'browser_preview',
    os: 'unknown',
    arch: 'unknown',
    displayServer: 'unknown',
    platformCapabilities: {
      adapterName: 'Browser Preview (Tauri native core inactive)',
      os: 'unknown',
      displayServer: 'unknown',
      capabilities: [
        {
          key: 'screen_capture',
          label: 'Screen Capture',
          state: 'not_implemented',
          detail: 'Run inside Tauri native desktop runtime; capture scheduled for Phase 2.',
        },
        {
          key: 'remote_input',
          label: 'Remote Input',
          state: 'not_implemented',
          detail: 'Run inside Tauri native desktop runtime; input control scheduled for Phase 2.',
        },
        {
          key: 'multi_monitor',
          label: 'Multi-Monitor',
          state: 'not_implemented',
          detail: 'Scheduled for Phase 2.',
        },
        {
          key: 'clipboard',
          label: 'Clipboard Sync',
          state: 'not_implemented',
          detail: 'Scheduled for Phase 2.',
        },
        {
          key: 'audio_capture',
          label: 'Audio Capture',
          state: 'unavailable',
          detail: 'Deferred to Post-MVP.',
        },
      ],
      permissionsRequired: [],
      integrationNotes: [
        'Tauri native backend is inactive in plain browser preview.',
        'Launch via `pnpm --filter @remotex/desktop tauri:dev` for native Rust integration.',
      ],
    },
  };
}

export async function fetchSystemInfo(): Promise<SystemInfoDto> {
  if (!isTauriRuntime()) {
    return browserPreviewSystemInfo();
  }
  return invoke<SystemInfoDto>('get_system_info');
}

export async function fetchPreviewDeviceIdentity(): Promise<PreviewDeviceIdentityDto> {
  if (!isTauriRuntime()) {
    return {
      previewDeviceId: '000000000',
      formattedDeviceId: '--- --- ---',
      isPersistent: false,
      status: 'preview_only',
      storageBackend: 'browser-preview-inactive',
      notice:
        'Tauri native runtime is not active in browser preview. Launch Tauri desktop to access the OS secure keystore.',
    };
  }
  return invoke<PreviewDeviceIdentityDto>('get_device_identity');
}

export async function rotateDeviceKey(): Promise<PreviewDeviceIdentityDto> {
  if (!isTauriRuntime()) {
    throw new Error('Ed25519 key rotation requires the native Tauri desktop runtime.');
  }
  return invoke<PreviewDeviceIdentityDto>('rotate_device_key');
}

export async function revokeDeviceIdentity(): Promise<PreviewDeviceIdentityDto> {
  if (!isTauriRuntime()) {
    throw new Error('Device revocation requires the native Tauri desktop runtime.');
  }
  return invoke<PreviewDeviceIdentityDto>('revoke_device_identity');
}

export async function reprovisionDeviceIdentity(): Promise<PreviewDeviceIdentityDto> {
  if (!isTauriRuntime()) {
    throw new Error('Device re-provisioning requires the native Tauri desktop runtime.');
  }
  return invoke<PreviewDeviceIdentityDto>('reprovision_device_identity');
}

export async function fetchConnectionStatus(): Promise<ConnectionStatusDto> {
  if (!isTauriRuntime()) {
    return {
      phase: 'phase_1_foundation',
      signalingState: 'not_configured',
      sessionState: 'idle',
      remoteConnectionsImplemented: false,
      summary:
        'Remote desktop streaming, WebRTC transport, and signaling are not implemented in Phase 1.',
    };
  }
  return invoke<ConnectionStatusDto>('get_connection_status');
}

export async function submitConnectionRequest(
  targetDeviceId: string,
): Promise<ConnectionAttemptResponse> {
  if (!isTauriRuntime()) {
    const digits = targetDeviceId.replace(/\s+/g, '');
    if (!/^[1-9][0-9]{8}$/.test(digits)) {
      throw new Error('Device ID must contain 9 digits and cannot start with 0.');
    }
    const formatted = `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
    return {
      accepted: false,
      targetFormattedId: formatted,
      code: 'NOT_IMPLEMENTED',
      message: `Connection to ${formatted} cannot be started yet: WebRTC transport and signaling are scheduled for later phases.`,
    };
  }
  return invoke<ConnectionAttemptResponse>('request_remote_connection', { targetDeviceId });
}

export async function checkBackendHealth(apiBaseUrl: string): Promise<ApiHealthResponse> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, '');
  const response = await fetch(`${cleanBase}/health`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Backend health endpoint returned HTTP ${response.status}`);
  }
  return (await response.json()) as ApiHealthResponse;
}

export async function collectLocalHealthSnapshot(): Promise<LocalHealthSnapshotDto> {
  if (!isTauriRuntime()) {
    return {
      schemaVersion: 1,
      collectedAtUnix: Math.floor(Date.now() / 1000),
      cpuUsagePercent: null,
      logicalCpuCount: null,
      memoryTotalBytes: null,
      memoryAvailableBytes: null,
      systemVolumeTotalBytes: null,
      systemVolumeAvailableBytes: null,
      osName: null,
      osVersion: null,
      uptimeSeconds: null,
      unavailableMetrics: [
        'cpuUsagePercent',
        'memory',
        'systemVolume',
        'networkRttMs',
        'networkPacketLossPercent',
        'captureLatencyMs',
        'encodeLatencyMs',
        'sessionStability',
      ],
    };
  }
  return invoke<LocalHealthSnapshotDto>('collect_health_snapshot');
}

export async function fetchHardwareProfile(): Promise<HardwareProfileDto | null> {
  if (!isTauriRuntime()) return null;
  return invoke<HardwareProfileDto>('get_hardware_profile');
}

export async function fetchNativeDisplays(): Promise<NativeDisplayDto[]> {
  if (!isTauriRuntime()) return [];
  return invoke<NativeDisplayDto[]>('list_native_displays');
}

export async function requestScreenRecordingPermission(): Promise<boolean | null> {
  if (!isTauriRuntime()) return null;
  return invoke<boolean | null>('request_screen_recording_permission');
}

export async function requestAccessibilityPermission(): Promise<boolean | null> {
  if (!isTauriRuntime()) return null;
  return invoke<boolean | null>('request_accessibility_permission');
}

export async function openPermissionSettings(permissionId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('open_permission_settings', { permissionId });
}

export async function relaunchDesktopApp(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('relaunch_app');
}

export async function registerAndConnectSignaling(params: {
  apiBaseUrl: string;
  wsUrl: string;
  accessToken: string;
  deviceName: string;
}): Promise<RegisteredDeviceSummaryDto> {
  if (!isTauriRuntime()) {
    throw new Error('Device registration and signaling require the native Tauri desktop runtime.');
  }
  return invoke<RegisteredDeviceSummaryDto>('register_and_connect_signaling', params);
}

export async function listAccountDevices(
  apiBaseUrl?: string,
  accessToken?: string,
): Promise<RegisteredDeviceSummaryDto[]> {
  if (!isTauriRuntime()) return [];
  return invoke<RegisteredDeviceSummaryDto[]>('list_account_devices', { apiBaseUrl, accessToken });
}

export async function respondConnectionRequestNative(params: {
  requestId: string;
  approve: boolean;
  allowView: boolean;
  allowControl: boolean;
  allowClipboard?: boolean;
  allowFileTransfer?: boolean;
  allowMultiMonitor?: boolean;
  displayId: number;
  icePolicy: 'all' | 'relay';
}): Promise<SessionRuntimeSnapshotDto> {
  return invoke<SessionRuntimeSnapshotDto>('respond_connection_request_native', params);
}

export async function startViewerSessionNative(params: {
  targetDeviceId: string;
  requestControl: boolean;
  requestClipboard?: boolean;
  requestFileTransfer?: boolean;
  icePolicy: 'all' | 'relay';
}): Promise<SessionRuntimeSnapshotDto> {
  return invoke<SessionRuntimeSnapshotDto>('start_viewer_session_native', params);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function sendSessionFile(file: File): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('File transfer requires the native Tauri desktop runtime.');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength > 25 * 1024 * 1024) {
    throw new Error('File exceeds 25 MiB LAN transfer limit.');
  }
  await invoke('send_session_file_bytes', {
    fileName: file.name,
    bytesBase64: bytesToBase64(bytes),
  });
}

export async function setHostClipboardEnabled(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('set_host_clipboard_enabled', { enabled });
}

export async function setHostFileTransferEnabled(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('set_host_file_transfer_enabled', { enabled });
}

export type SessionQualityMode = 'balanced' | 'hd' | 'speed';

export async function switchSessionDisplay(displayId: number): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('switch_session_display', { displayId });
}

export async function setSessionQuality(quality: SessionQualityMode): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('set_session_quality', { quality });
}

export async function requestSessionKeyframe(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('request_session_keyframe');
}

export async function updateRuntimeAccessToken(accessToken: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('update_runtime_access_token', { accessToken });
}

export async function storeAuthRefreshToken(refreshToken: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('store_auth_refresh_token', { refreshToken });
}

export async function loadAuthRefreshToken(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>('load_auth_refresh_token');
}

export async function clearAuthRefreshToken(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('clear_auth_refresh_token');
}

export async function subscribeViewerVideo(
  mode: 'webcodecs' | 'webgl2-nv12',
  onBinaryFrame: (bytes: Uint8Array) => void,
): Promise<void> {
  if (!isTauriRuntime()) return;
  const channel = new Channel<ArrayBuffer>();
  channel.onmessage = (msg) => {
    if (msg instanceof ArrayBuffer) {
      onBinaryFrame(new Uint8Array(msg));
    } else if (ArrayBuffer.isView(msg)) {
      const view = msg as ArrayBufferView;
      onBinaryFrame(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    } else if (Array.isArray(msg)) {
      onBinaryFrame(new Uint8Array(msg as number[]));
    }
  };
  await invoke('subscribe_viewer_video', { mode, onFrame: channel });
}

export async function sendViewerInputEvent(
  event: Record<string, unknown>,
  reliable: boolean,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('send_viewer_input_event', { event, reliable });
}

export async function setHostRemoteInputEnabled(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('set_host_remote_input_enabled', { enabled });
}

export async function fetchLiveSessionTelemetry(): Promise<SessionRuntimeSnapshotDto | null> {
  if (!isTauriRuntime()) return null;
  return invoke<SessionRuntimeSnapshotDto>('get_live_session_telemetry');
}

export async function disconnectActiveSession(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('disconnect_active_session');
}

export async function triggerEmergencyInputStop(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>('trigger_emergency_input_stop');
}
