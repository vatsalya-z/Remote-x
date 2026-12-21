import { randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { AiService } from '../ai/ai.service';
import { DevicesService } from '../devices/devices.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { PresenceService } from '../presence/presence.service';
import { SessionsService } from '../sessions/sessions.service';
import { DeveloperAppsService } from './developer-apps.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CreateWebhookDto,
  PublicRenameDeviceDto,
  SimulateSandboxWebhookDto,
  UpdateWebhookDto,
} from './developer-platform.dto';
import {
  PUBLIC_API_SCOPES,
  WEBHOOK_EVENT_TYPES,
  type PublicApiPrincipal,
  type SandboxSimulatedDevice,
} from './developer-platform.types';
import { WebhooksService } from './webhooks.service';

@Controller('public')
export class PublicApiController {
  private readonly sandboxRenames = new Map<string, string>();

  constructor(
    @Inject(DeveloperAppsService) private readonly apps: DeveloperAppsService,
    @Inject(WebhooksService) private readonly webhooks: WebhooksService,
    @Inject(DevicesService) private readonly devices: DevicesService,
    @Inject(PresenceService) private readonly presence: PresenceService,
    @Inject(OrganizationsService) private readonly orgs: OrganizationsService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(AiService) private readonly ai: AiService,
  ) {}

  @Get('openapi.json')
  getOpenApi(@Res({ passthrough: true }) res: Response) {
    attachRequestId(res);
    return {
      openapi: '3.1.0',
      info: {
        title: 'RemoteX Public Developer API',
        version: 'v1',
        description:
          'Scoped OAuth 2.0 public REST API for device inventory, organization readbacks, session metadata, diagnostics, webhooks, and sandbox simulation. Remote keyboard/mouse input and unrestricted shell operations are explicitly excluded.',
      },
      servers: [{ url: '/api/v1' }],
      paths: {
        '/oauth/token': {
          post: { summary: 'Exchange PKCE code, client_credentials, or refresh_token' },
        },
        '/oauth/revoke': { post: { summary: 'Revoke access or refresh token family' } },
        '/public/devices': { get: { summary: 'List authorized devices (devices:read)' } },
        '/public/devices/{deviceUuid}': {
          get: { summary: 'Get authorized device metadata (devices:read)' },
          patch: { summary: 'Rename authorized device (devices:write)' },
        },
        '/public/organizations/{orgId}': {
          get: { summary: 'Get organization details, members, and teams (organizations:read)' },
        },
        '/public/sessions': { get: { summary: 'List permitted session metadata (sessions:read)' } },
        '/public/sessions/{sessionId}': {
          get: { summary: 'Get session metadata (sessions:read)' },
        },
        '/public/sessions/{sessionId}/terminate': {
          post: { summary: 'Terminate active session (sessions:write)' },
        },
        '/public/diagnostics/devices/{deviceUuid}/health': {
          get: { summary: 'Get latest device health report (diagnostics:read)' },
        },
        '/public/webhooks': {
          get: { summary: 'List webhook endpoints (webhooks:manage)' },
          post: { summary: 'Create HTTPS webhook endpoint (webhooks:manage)' },
        },
        '/public/webhooks/{webhookId}': {
          patch: { summary: 'Update webhook endpoint (webhooks:manage)' },
          delete: { summary: 'Delete webhook endpoint (webhooks:manage)' },
        },
        '/public/webhooks/{webhookId}/deliveries': {
          get: { summary: 'List webhook deliveries (webhooks:manage)' },
        },
        '/public/webhooks/{webhookId}/deliveries/{deliveryId}/retry': {
          post: { summary: 'Retry webhook delivery (webhooks:manage)' },
        },
        '/public/sandbox/simulate-event': {
          post: { summary: 'Dispatch labeled simulated event in sandbox environment' },
        },
      },
      'x-scopes': PUBLIC_API_SCOPES,
      'x-webhook-events': WEBHOOK_EVENT_TYPES,
    };
  }

  // ----------------------------------------------------------------- devices

  @Get('devices')
  async listDevices(
    @Headers('authorization') auth: string | undefined,
    @Query('limit') limitRaw: string | undefined,
    @Query('offset') offsetRaw: string | undefined,
    @Query('os') osFilter: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'devices:read');
    const limit = Math.max(1, Math.min(100, Number(limitRaw) || 25));
    const offset = Math.max(0, Number(offsetRaw) || 0);

    if (principal.environment === 'sandbox') {
      const sbx = this.sandboxFixtures(principal).filter((d) =>
        !osFilter ? true : d.os === osFilter,
      );
      return {
        environment: 'sandbox',
        total: sbx.length,
        limit,
        offset,
        items: sbx.slice(offset, offset + limit),
      };
    }

    const visible = (await this.devices.listDevicesForUser(principal.userId))
      .filter((d) =>
        principal.organizationId ? d.organizationId === principal.organizationId : true,
      )
      .filter((d) => (!osFilter ? true : d.os === osFilter));

    return {
      environment: 'production',
      total: visible.length,
      limit,
      offset,
      items: visible.slice(offset, offset + limit).map((d) => ({
        deviceUuid: d.deviceUuid,
        publicDeviceId: d.publicDeviceId,
        organizationId: d.organizationId,
        deviceName: d.deviceName,
        os: d.os,
        osVersion: d.osVersion,
        arch: d.arch,
        appVersion: d.appVersion,
        presenceState: d.presenceState,
        isRevoked: d.isRevoked,
        lastSeenAt: d.lastSeenAt,
      })),
    };
  }

  @Get('devices/:deviceUuid')
  async getDevice(
    @Headers('authorization') auth: string | undefined,
    @Param('deviceUuid') deviceUuid: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'devices:read');

    if (principal.environment === 'sandbox') {
      const hit = this.requireSandboxDevice(principal, deviceUuid);
      return hit;
    }

    const visible = (await this.devices.listDevicesForUser(principal.userId)).find(
      (d) =>
        d.deviceUuid === deviceUuid &&
        (!principal.organizationId || d.organizationId === principal.organizationId),
    );
    if (!visible) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_DEVICE_ACCESS',
        message: 'Device is outside caller/organization scope or does not exist.',
      });
    }
    return {
      deviceUuid: visible.deviceUuid,
      publicDeviceId: visible.publicDeviceId,
      organizationId: visible.organizationId,
      deviceName: visible.deviceName,
      os: visible.os,
      osVersion: visible.osVersion,
      arch: visible.arch,
      appVersion: visible.appVersion,
      presenceState: visible.presenceState,
      isRevoked: visible.isRevoked,
      lastSeenAt: visible.lastSeenAt,
    };
  }

  @Patch('devices/:deviceUuid')
  async renameDevice(
    @Headers('authorization') auth: string | undefined,
    @Param('deviceUuid') deviceUuid: string,
    @Body() dto: PublicRenameDeviceDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'devices:write');

    if (principal.environment === 'sandbox') {
      const dev = this.requireSandboxDevice(principal, deviceUuid);
      this.sandboxRenames.set(
        `${principal.applicationId}:${dev.deviceUuid}`,
        dto.deviceName.trim(),
      );
      return { ...dev, deviceName: dto.deviceName.trim() };
    }

    const existing = this.devices.findByUuidOrPublicId(deviceUuid);
    if (
      existing &&
      principal.organizationId &&
      existing.organizationId !== principal.organizationId
    ) {
      throw new ForbiddenException({
        code: 'CROSS_TENANT_DEVICE',
        message: 'Device does not belong to the authorized application organization.',
      });
    }
    const updated = await this.devices.updateDevice(principal.userId, deviceUuid, {
      deviceName: dto.deviceName,
    });
    const presence = await this.presence.getDevicePresence(updated.deviceUuid);
    return {
      deviceUuid: updated.deviceUuid,
      publicDeviceId: updated.publicDeviceId,
      deviceName: updated.deviceName,
      presenceState: presence.state,
    };
  }

  // ----------------------------------------------------------- organizations

  @Get('organizations/:orgId')
  async getOrganization(
    @Headers('authorization') auth: string | undefined,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'organizations:read');

    if (principal.environment === 'sandbox') {
      throw new ForbiddenException({
        code: 'SANDBOX_ENVIRONMENT_ISOLATION',
        message: 'Sandbox tokens cannot read production organization records.',
      });
    }
    if (principal.organizationId && principal.organizationId !== orgId) {
      throw new ForbiddenException({
        code: 'CROSS_TENANT_ORG',
        message: 'Token is bound to a different organization.',
      });
    }
    const actor = { id: principal.userId, mfaEnabled: true };
    const org = this.orgs.getOrganizationForMember(actor, orgId);
    return {
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        aiEnabled: org.aiEnabled,
        createdAt: org.createdAt,
      },
      members: this.orgs.listMembers(actor, orgId),
      teams: this.orgs.listTeams(actor, orgId),
    };
  }

  // ---------------------------------------------------------------- sessions

  @Get('sessions')
  async listSessions(
    @Headers('authorization') auth: string | undefined,
    @Query('limit') limitRaw: string | undefined,
    @Query('offset') offsetRaw: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'sessions:read');
    const limit = Math.max(1, Math.min(100, Number(limitRaw) || 25));
    const offset = Math.max(0, Number(offsetRaw) || 0);

    if (principal.environment === 'sandbox') {
      return {
        environment: 'sandbox',
        total: 0,
        limit,
        offset,
        items: [],
        note: 'Sandbox applications never access live remote sessions.',
      };
    }

    return {
      environment: 'production',
      ...this.sessions.listHistoryForUser(principal.userId, { limit, offset }),
    };
  }

  @Get('sessions/:sessionId')
  async getSession(
    @Headers('authorization') auth: string | undefined,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'sessions:read');
    if (principal.environment === 'sandbox') {
      throw new ForbiddenException({
        code: 'SANDBOX_ENVIRONMENT_ISOLATION',
        message: 'Sandbox tokens cannot read production sessions.',
      });
    }
    const s = this.sessions.getSessionForUser(sessionId, principal.userId);
    return {
      sessionId: s.id,
      hostDeviceUuid: s.hostDeviceUuid,
      viewerDeviceUuid: s.viewerDeviceUuid,
      status: s.status,
      transportMode: s.transportMode,
      grantedPermissions: s.grantedPermissions,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      durationMs: s.durationMs,
      terminationReason: s.terminationReason,
    };
  }

  @Post('sessions/:sessionId/terminate')
  @HttpCode(200)
  async terminateSession(
    @Headers('authorization') auth: string | undefined,
    @Headers('idempotency-key') idempKey: string | undefined,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'sessions:write');
    if (principal.environment === 'sandbox') {
      throw new ForbiddenException({
        code: 'SANDBOX_ENVIRONMENT_ISOLATION',
        message: 'Sandbox tokens cannot terminate production sessions.',
      });
    }
    const cacheScope = `term:${principal.applicationId}:${sessionId}`;
    const cached = this.apps.getCachedIdempotency<{ sessionId: string; status: string }>(
      cacheScope,
      idempKey,
    );
    if (cached) return cached;

    const existing = this.sessions.getSessionForUser(sessionId, principal.userId);
    const out = await this.sessions.terminateSessionByUser(
      existing.id,
      principal.userId,
      'public_api_disconnect',
    );
    const resp = { sessionId: out.id, status: out.status };
    this.apps.setCachedIdempotency(cacheScope, idempKey, 200, resp);
    return resp;
  }

  // ------------------------------------------------------------- diagnostics

  @Get('diagnostics/devices/:deviceUuid/health')
  async getDeviceHealth(
    @Headers('authorization') auth: string | undefined,
    @Param('deviceUuid') deviceUuid: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'diagnostics:read');
    if (principal.environment === 'sandbox') {
      const sbx = this.requireSandboxDevice(principal, deviceUuid);
      return {
        deviceUuid: sbx.deviceUuid,
        isSimulatedSandboxData: true,
        observedHealth: {
          overallScore: 92,
          overallStatus: 'healthy',
          unavailableMetrics: ['networkRttMs', 'captureLatencyMs', 'encodeLatencyMs'],
        },
      };
    }

    const device = this.devices.findByUuidOrPublicId(deviceUuid);
    if (!device) {
      throw new NotFoundException({ code: 'DEVICE_NOT_FOUND', message: 'Device not found.' });
    }
    if (principal.organizationId && device.organizationId !== principal.organizationId) {
      throw new ForbiddenException({
        code: 'CROSS_TENANT_DEVICE',
        message: 'Device belongs to another organization.',
      });
    }
    return this.ai.getLatestDeviceHealth({ id: principal.userId, mfaEnabled: true }, deviceUuid);
  }

  // ---------------------------------------------------------------- webhooks

  @Post('webhooks')
  async createWebhook(
    @Headers('authorization') auth: string | undefined,
    @Headers('idempotency-key') idempKey: string | undefined,
    @Body() dto: CreateWebhookDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'webhooks:manage');
    const cacheScope = `wh:${principal.applicationId}`;
    const cached = this.apps.getCachedIdempotency(cacheScope, idempKey);
    if (cached) return cached;

    const created = await this.webhooks.createWebhook(principal, dto);
    this.apps.setCachedIdempotency(cacheScope, idempKey, 201, created);
    return created;
  }

  @Get('webhooks')
  async listWebhooks(
    @Headers('authorization') auth: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'webhooks:manage');
    return { items: this.webhooks.listWebhooks(principal) };
  }

  @Patch('webhooks/:webhookId')
  async updateWebhook(
    @Headers('authorization') auth: string | undefined,
    @Param('webhookId', ParseUUIDPipe) webhookId: string,
    @Body() dto: UpdateWebhookDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'webhooks:manage');
    return this.webhooks.updateWebhook(principal, webhookId, dto);
  }

  @Delete('webhooks/:webhookId')
  async deleteWebhook(
    @Headers('authorization') auth: string | undefined,
    @Param('webhookId', ParseUUIDPipe) webhookId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'webhooks:manage');
    return this.webhooks.deleteWebhook(principal, webhookId);
  }

  @Get('webhooks/:webhookId/deliveries')
  async listDeliveries(
    @Headers('authorization') auth: string | undefined,
    @Param('webhookId', ParseUUIDPipe) webhookId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'webhooks:manage');
    return { items: this.webhooks.listDeliveries(principal, webhookId) };
  }

  @Post('webhooks/:webhookId/deliveries/:deliveryId/retry')
  @HttpCode(200)
  async retryDelivery(
    @Headers('authorization') auth: string | undefined,
    @Param('webhookId', ParseUUIDPipe) webhookId: string,
    @Param('deliveryId', ParseUUIDPipe) deliveryId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'webhooks:manage');
    return this.webhooks.retryDelivery(principal, webhookId, deliveryId);
  }

  // ------------------------------------------------------- sandbox simulator

  @Post('sandbox/simulate-event')
  @HttpCode(200)
  async simulateSandboxEvent(
    @Headers('authorization') auth: string | undefined,
    @Body() dto: SimulateSandboxWebhookDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    attachRequestId(res);
    const principal = await this.apps.authenticatePublicRequest(auth, 'webhooks:manage');
    if (principal.environment !== 'sandbox') {
      throw new ForbiddenException({
        code: 'SANDBOX_ENVIRONMENT_ISOLATION',
        message: 'Event simulation is restricted strictly to sandbox applications.',
      });
    }
    const deliveries = await this.webhooks.dispatchEvent({
      environment: 'sandbox',
      organizationId: null,
      applicationId: principal.applicationId,
      eventType: dto.eventType,
      data: {
        isSimulatedSandboxData: true,
        deviceId: dto.deviceId ?? `sbx-dev-${principal.applicationId.slice(0, 8)}-01`,
      },
    });
    return { simulated: true, isSimulatedSandboxData: true, deliveries };
  }

  // ----------------------------------------------------------------- helpers

  private sandboxFixtures(principal: PublicApiPrincipal): SandboxSimulatedDevice[] {
    const prefix = principal.applicationId.slice(0, 8);
    const now = new Date().toISOString();
    const id1 = `sbx-dev-${prefix}-01`;
    const id2 = `sbx-dev-${prefix}-02`;
    return [
      {
        deviceUuid: id1,
        publicDeviceId: '999000001',
        deviceName:
          this.sandboxRenames.get(`${principal.applicationId}:${id1}`) ?? 'Sandbox-MacOS-Host',
        os: 'macos',
        osVersion: '26.6',
        arch: 'arm64',
        appVersion: '0.1.0',
        presenceState: 'online',
        isSimulatedSandboxData: true,
        createdAt: now,
        lastSeenAt: now,
      },
      {
        deviceUuid: id2,
        publicDeviceId: '999000002',
        deviceName:
          this.sandboxRenames.get(`${principal.applicationId}:${id2}`) ??
          'Sandbox-Windows-Workstation',
        os: 'windows',
        osVersion: '11',
        arch: 'x86_64',
        appVersion: '0.1.0',
        presenceState: 'offline',
        isSimulatedSandboxData: true,
        createdAt: now,
        lastSeenAt: now,
      },
    ];
  }

  private requireSandboxDevice(
    principal: PublicApiPrincipal,
    deviceUuid: string,
  ): SandboxSimulatedDevice {
    const hit = this.sandboxFixtures(principal).find((d) => d.deviceUuid === deviceUuid);
    if (!hit) {
      throw new ForbiddenException({
        code: 'SANDBOX_ENVIRONMENT_ISOLATION',
        message: 'Sandbox tokens may access only simulated sandbox devices (sbx-dev-*).',
      });
    }
    return hit;
  }
}

function attachRequestId(res: Response): string {
  const id = `req_${randomUUID()}`;
  res.setHeader('X-Request-Id', id);
  return id;
}
