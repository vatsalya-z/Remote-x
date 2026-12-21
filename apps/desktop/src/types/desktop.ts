export type {
  AddressBookEntryDto,
  AiExplanationDto,
  AiServiceStatusDto,
  ApiHealthResponse,
  AuthUserDto,
  CapabilityItemDto,
  CapabilityState,
  ConnectionAttemptResponse,
  ConnectionStatusDto,
  DisplayServerKind,
  HardwareProfileDto,
  IncomingConnectionRequestDto,
  LocalHealthSnapshotDto,
  NativeDisplayDto,
  PermissionRequirementDto,
  PlatformCapabilitiesDto,
  PlatformOs,
  PresenceState,
  PreviewDeviceIdentityDto,
  ReceivedFileDto,
  RegisteredDeviceSummaryDto,
  SessionHistoryItemDto,
  SessionPermissionsDto,
  SessionRuntimeSnapshotDto,
  SystemInfoDto,
  TroubleshootResultDto,
} from '@remotex/shared-types';

export type DesktopRoute =
  | 'welcome'
  | 'dashboard'
  | 'connect'
  | 'diagnostics'
  | 'address-book'
  | 'history'
  | 'account'
  | 'settings'
  | 'about';
export type ThemeMode = 'light' | 'dark';
