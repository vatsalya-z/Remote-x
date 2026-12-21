export type PlatformOs = 'windows' | 'macos' | 'linux' | 'unknown';

export type DisplayServerKind =
  'windows_desktop' | 'macos_quartz' | 'linux_wayland' | 'linux_x11' | 'unknown';

export type CapabilityState =
  'not_implemented' | 'permission_required' | 'unavailable' | 'experimental' | 'supported';

export interface CapabilityItemDto {
  key: 'screen_capture' | 'remote_input' | 'multi_monitor' | 'clipboard' | 'audio_capture';
  label: string;
  state: CapabilityState;
  detail: string;
}

export interface PermissionRequirementDto {
  id: string;
  label: string;
  granted: boolean | null;
  detail: string;
}

export interface PlatformCapabilitiesDto {
  adapterName: string;
  os: PlatformOs;
  displayServer: DisplayServerKind;
  capabilities: CapabilityItemDto[];
  permissionsRequired: PermissionRequirementDto[];
  integrationNotes: string[];
}

export interface SystemInfoDto {
  appName: string;
  appVersion: string;
  runtimeMode: 'tauri' | 'browser_preview';
  os: PlatformOs;
  arch: string;
  displayServer: DisplayServerKind;
  platformCapabilities: PlatformCapabilitiesDto;
}

export type DeviceIdentityStatus =
  'active' | 'revoked' | 'keyring_locked' | 'keyring_unavailable' | 'preview_only';

export interface PreviewDeviceIdentityDto {
  previewDeviceId: string;
  formattedDeviceId: string;
  isPersistent: boolean;
  serverRegistered?: boolean;
  notice: string;
  deviceUuid?: string;
  keyId?: string;
  keyVersion?: number;
  publicKeyB64?: string;
  fingerprintSha256?: string;
  storageBackend?: string;
  status?: DeviceIdentityStatus;
}

export interface ConnectionStatusDto {
  phase: 'phase_1_foundation' | 'phase_2_1_identity' | 'native_engine_wired';
  signalingState: string;
  sessionState: string;
  remoteConnectionsImplemented: boolean;
  summary: string;
}

export interface HardwareProfileDto {
  chip: string;
  model: string;
  osName: string;
  osVersion: string;
  osBuild: string;
  arch: string;
  totalRamBytes: number;
  totalRamGb: number;
}

export interface NativeDisplayDto {
  id: number;
  name: string;
  isPrimary: boolean;
  originX: number;
  originY: number;
  logicalWidth: number;
  logicalHeight: number;
  physicalWidth: number;
  physicalHeight: number;
  scaleFactor: number;
}

export interface RegisteredDeviceSummaryDto {
  deviceUuid: string;
  publicDeviceId: string;
  ownerUserId: string;
  deviceName: string;
  keyId: string;
  keyVersion: number;
  publicKeyB64: string;
  keyFingerprintSha256: string;
  isRevoked: boolean;
}

export interface ReceivedFileDto {
  fileName: string;
  savedPath: string;
  sizeBytes: number;
  sha256Verified: boolean;
  receivedAt: string;
}

export interface SessionRuntimeSnapshotDto {
  role: string;
  signalingState: string;
  sessionState: string;
  sessionId: string | null;
  peerDeviceId: string | null;
  visualSas: string | null;
  grantedPermissions: SessionPermissionsDto | null;
  remoteInputEnabled: boolean;
  emergencyStopped: boolean;
  icePolicy: string;
  localCandidateType: string | null;
  remoteCandidateType: string | null;
  localCandidateAddr: string | null;
  remoteCandidateAddr: string | null;
  videoWidth: number;
  videoHeight: number;
  fps: number;
  encodeLatencyMs: number;
  decodeLatencyMs: number;
  rttMs: number | null;
  jitterMs: number;
  rtpPacketsLost: number;
  framesDropped: number;
  encoderHwActive: boolean;
  decoderHwActive: boolean;
  processRssMb: number;
  processCpuPercent: number;
  totalSystemRamMb: number;
  lastError: string | null;
  incomingRequests: IncomingConnectionRequestDto[];
  registeredDevices: RegisteredDeviceSummaryDto[];
  videoSubscriberMode: string | null;
  clipboardSyncActive: boolean;
  lastClipboardSync: string | null;
  fileTransferActive: boolean;
  fileTransfersSent: number;
  fileTransferStatus: string | null;
  activeDisplayId: number;
  receivedFiles: ReceivedFileDto[];
}

export interface ConnectionAttemptResponse {
  accepted: false;
  targetFormattedId: string;
  code: 'NOT_IMPLEMENTED';
  message: string;
}

export interface DatabaseHealthDto {
  provider: 'supabase';
  reachable: boolean;
  schemaApplied: boolean;
  detail: string;
}

export interface ApiHealthResponse {
  status: 'ok' | 'degraded';
  service: 'remotex-api';
  version: string;
  environment: string;
  database: DatabaseHealthDto;
  timestamp: string;
}

export type PresenceState = 'online' | 'offline' | 'connecting' | 'busy' | 'unavailable';

export interface SessionPermissionsDto {
  view: boolean;
  control: boolean;
  clipboard: boolean;
  fileTransfer: boolean;
  multiMonitor: boolean;
}

export interface AuthUserDto {
  id: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
}

export interface AddressBookEntryDto {
  id: string;
  targetDeviceUuid: string;
  targetPublicDeviceId: string;
  alias: string;
  notes: string | null;
  tags: string[];
  presenceState: PresenceState;
  lastConnectedAt: string | null;
}

export interface SessionHistoryItemDto {
  sessionId: string;
  hostDeviceUuid: string;
  viewerDeviceUuid: string;
  hostPublicDeviceId: string;
  viewerPublicDeviceId: string;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  status: 'negotiating' | 'active' | 'ended' | 'failed' | 'force_terminated';
  transportMode: 'p2p_host' | 'p2p_srflx' | 'turn_relay' | 'unknown';
  grantedPermissions: SessionPermissionsDto;
  terminationReason: string | null;
}

export interface IncomingConnectionRequestDto {
  id: string;
  requesterPublicDeviceId: string;
  requesterDeviceName: string;
  requestedCapabilities: SessionPermissionsDto;
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'canceled';
  expiresAt: string;
}

export interface LocalHealthSnapshotDto {
  schemaVersion: number;
  collectedAtUnix: number;
  cpuUsagePercent: number | null;
  logicalCpuCount: number | null;
  memoryTotalBytes: number | null;
  memoryAvailableBytes: number | null;
  systemVolumeTotalBytes: number | null;
  systemVolumeAvailableBytes: number | null;
  osName: string | null;
  osVersion: string | null;
  uptimeSeconds: number | null;
  unavailableMetrics: string[];
}

export interface AiServiceStatusDto {
  providerConfigured: boolean;
  providerName: string;
  modelName: string;
  notice: string;
}

export interface AiExplanationDto {
  explanation: string;
  possibleCauses: Array<{
    cause: string;
    confidence: 'high' | 'medium' | 'low';
    supportingEvidence: string;
  }>;
  recommendedSteps: string[];
}

export interface TroubleshootResultDto {
  redactedQuestion: string;
  observedEvidence: Record<string, unknown>;
  ruleBasedCauses: Array<{
    cause: string;
    confidence: 'high' | 'medium' | 'low';
    supportingEvidence: string;
    knowledgeRef: string;
    steps: string[];
    expectedOutcome: string;
  }>;
  resolutionPrompt: string;
  aiStatus: string;
  aiExplanation: AiExplanationDto | null;
}
