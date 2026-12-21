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

export const WEBHOOK_EVENT_TYPES = [
  'device.registered',
  'device.updated',
  'device.online',
  'device.offline',
  'device.revoked',
  'session.requested',
  'session.approved',
  'session.rejected',
  'session.started',
  'session.ended',
  'member.invited',
  'member.removed',
  'role.updated',
  'diagnostic.report.completed',
  'subscription.updated',
  'payment.failed',
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export type DeveloperEnvironment = 'sandbox' | 'production';
export type DeveloperAppStatus = 'active' | 'suspended' | 'revoked';

export interface DeveloperApplicationView {
  id: string;
  ownerUserId: string;
  organizationId: string | null;
  name: string;
  description: string | null;
  websiteUrl: string | null;
  environment: DeveloperEnvironment;
  clientId: string;
  secretPrefix: string;
  redirectUris: string[];
  allowedScopes: PublicApiScope[];
  status: DeveloperAppStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PublicApiPrincipal {
  tokenId: string;
  applicationId: string;
  clientId: string;
  environment: DeveloperEnvironment;
  ownerUserId: string;
  userId: string;
  organizationId: string | null;
  scopes: PublicApiScope[];
}

export interface SandboxSimulatedDevice {
  deviceUuid: string;
  publicDeviceId: string;
  deviceName: string;
  os: 'windows' | 'macos' | 'linux';
  osVersion: string;
  arch: 'x86_64' | 'arm64';
  appVersion: string;
  presenceState: 'online' | 'offline';
  isSimulatedSandboxData: true;
  createdAt: string;
  lastSeenAt: string;
}
