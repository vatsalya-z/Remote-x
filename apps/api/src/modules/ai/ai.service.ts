import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ValidatedEnvConfig } from '../../config/env.validation';
import { RateLimiterService } from '../../common/security/rate-limiter.service';
import { AuditService } from '../audit/audit.service';
import { DevicesService, type RegisteredDeviceRecord } from '../devices/devices.service';
import { OrganizationsService, type OrgActor } from '../organizations/organizations.service';
import { PresenceService } from '../presence/presence.service';
import { SupabaseService } from '../supabase/supabase.service';
import {
  assertNoForbiddenDiagnosticKeys,
  containsPromptInjectionAttempt,
  redactSensitiveText,
  type ValidatedAiExplanation,
} from './ai-privacy.util';
import {
  AI_PROVIDER_ADAPTER,
  type AiDiagnosticTask,
  type AiProviderAdapter,
} from './ai-provider.adapter';
import { AiUsageService } from './ai-usage.service';
import {
  evaluateConnectionDiagnostics,
  evaluateDeviceHealth,
  evaluateTroubleshootingIssue,
  type ConnectionDiagnosticsReport,
  type DeviceHealthReport,
} from './diagnostics-engine';
import type { ConnectionTelemetryDto, HealthSnapshotDto, TroubleshootRequestDto } from './ai.dto';

export type AiExplanationStatus =
  | 'generated'
  | 'not_requested'
  | 'provider_not_configured'
  | 'org_disabled'
  | 'quota_exceeded'
  | 'provider_error';

interface StoredHealthRecord {
  deviceUuid: string;
  collectedAtUnix: number;
  report: DeviceHealthReport;
  recordedAt: string;
}

@Injectable()
export class AiService {
  private readonly latestHealth = new Map<string, StoredHealthRecord>();
  private readonly timeoutMs: number;

  constructor(
    @Inject(AI_PROVIDER_ADAPTER) private readonly provider: AiProviderAdapter,
    @Inject(AiUsageService) private readonly usage: AiUsageService,
    @Inject(DevicesService) private readonly devices: DevicesService,
    @Inject(OrganizationsService) private readonly orgs: OrganizationsService,
    @Inject(PresenceService) private readonly presence: PresenceService,
    @Inject(RateLimiterService) private readonly rateLimiter: RateLimiterService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ConfigService) private readonly config: ConfigService<ValidatedEnvConfig, true>,
    @Optional() @Inject(SupabaseService) private readonly supabase?: SupabaseService,
  ) {
    this.timeoutMs = this.config.get('AI_REQUEST_TIMEOUT_MS', { infer: true }) ?? 8000;
  }

  getStatus() {
    const configured = this.provider.isConfigured();
    return {
      providerConfigured: configured,
      providerName: this.provider.providerName(),
      modelName: this.provider.modelName(),
      notice: configured
        ? 'Server-side AI explanation adapter is configured; deterministic metrics remain authoritative.'
        : 'AI provider is not configured. Deterministic rule-based health and connection diagnostics are active.',
    };
  }

  async ingestDeviceHealth(
    actor: OrgActor,
    deviceUuid: string,
    dto: HealthSnapshotDto,
    rawBody?: unknown,
  ) {
    assertNoForbiddenDiagnosticKeys(rawBody ?? dto);
    await this.rateLimiter.consumeOrThrow(`ai:health:${actor.id}`, 30, 60);

    const device = this.requireReadableOrManageableDevice(actor, deviceUuid, 'manage');
    const presence = device.isRevoked
      ? { state: 'offline' }
      : await this.presence.getDevicePresence(device.deviceUuid);

    const report = evaluateDeviceHealth(dto, {
      isRevoked: device.isRevoked,
      presenceState: presence.state,
      appVersion: device.appVersion,
      os: device.os,
    });

    const recordedAt = new Date().toISOString();
    this.latestHealth.set(device.deviceUuid, {
      deviceUuid: device.deviceUuid,
      collectedAtUnix: dto.collectedAtUnix,
      report,
      recordedAt,
    });

    try {
      await this.supabase
        ?.getAdminClient()
        .from('device_health_snapshots')
        .insert({
          id: randomUUID(),
          device_id: device.deviceUuid,
          organization_id: device.organizationId,
          reported_by_user_id: actor.id,
          overall_score: report.overallScore,
          overall_status: report.overallStatus,
          metrics: report.observedFacts,
          findings: { warnings: report.detectedWarnings, actions: report.recommendedActions },
          collected_at: new Date(dto.collectedAtUnix * 1000).toISOString(),
        });
    } catch {
      // Best-effort persistence
    }

    const ai = await this.maybeRunAiExplanation(
      actor,
      device.organizationId,
      'device_health',
      Boolean(dto.includeAiExplanation),
      { report },
    );

    return {
      deviceUuid: device.deviceUuid,
      recordedAt,
      observedHealth: report,
      aiStatus: ai.aiStatus,
      aiExplanation: ai.aiExplanation,
    };
  }

  getLatestDeviceHealth(actor: OrgActor, deviceUuid: string): StoredHealthRecord {
    const device = this.requireReadableOrManageableDevice(actor, deviceUuid, 'view');
    const rec = this.latestHealth.get(device.deviceUuid);
    if (!rec) {
      throw new NotFoundException({
        code: 'HEALTH_SNAPSHOT_NOT_FOUND',
        message: 'No health snapshot has been reported for this device yet.',
      });
    }
    return rec;
  }

  async troubleshoot(actor: OrgActor, dto: TroubleshootRequestDto, rawBody?: unknown) {
    assertNoForbiddenDiagnosticKeys(rawBody ?? dto);
    await this.rateLimiter.consumeOrThrow(`ai:troubleshoot:${actor.id}`, 20, 60);

    if ((dto.deviceUuid || dto.telemetry) && dto.consentToInspectDiagnostics !== true) {
      throw new BadRequestException({
        code: 'DIAGNOSTIC_CONSENT_REQUIRED',
        message:
          'Explicit user consent (consentToInspectDiagnostics=true) is required to inspect device metrics or telemetry.',
      });
    }

    const injectionFlag = containsPromptInjectionAttempt(dto.question);
    const redactedQuestion = redactSensitiveText(dto.question, 1000);

    let organizationId: string | null = null;
    let resolvedOs: string | undefined = dto.os;
    let deviceStatus: { isRevoked: boolean; presenceState: string } | undefined;
    let healthReport: DeviceHealthReport | null = null;

    if (dto.deviceUuid) {
      const device = this.requireReadableOrManageableDevice(actor, dto.deviceUuid, 'view');
      organizationId = device.organizationId;
      resolvedOs = resolvedOs ?? device.os;
      const presence = device.isRevoked
        ? { state: 'offline' }
        : await this.presence.getDevicePresence(device.deviceUuid);
      deviceStatus = { isRevoked: device.isRevoked, presenceState: presence.state };
      healthReport = this.latestHealth.get(device.deviceUuid)?.report ?? null;
    }

    if (injectionFlag) {
      await this.audit.record({
        actorUserId: actor.id,
        organizationId,
        action: 'ai.prompt_injection_flagged',
        targetType: 'ai_request',
        outcome: 'success',
        details: { feature: 'troubleshooting' },
      });
    }

    const telemetryReport: ConnectionDiagnosticsReport | null = dto.telemetry
      ? evaluateConnectionDiagnostics(dto.telemetry)
      : null;

    const deterministic = evaluateTroubleshootingIssue({
      redactedQuestion,
      os: resolvedOs,
      deviceStatus,
      health: healthReport,
      telemetry: telemetryReport,
    });

    const ai = await this.maybeRunAiExplanation(
      actor,
      organizationId,
      'troubleshooting',
      dto.includeAiExplanation ?? true,
      {
        redactedQuestion,
        observedEvidence: deterministic.observedEvidence,
        deterministicCauses: deterministic.rankedCauses.map((c) => ({
          cause: c.cause,
          confidence: c.confidence,
          knowledgeRef: c.knowledgeRef,
        })),
      },
    );

    return {
      redactedQuestion,
      observedEvidence: deterministic.observedEvidence,
      ruleBasedCauses: deterministic.rankedCauses,
      resolutionPrompt: deterministic.resolutionPrompt,
      aiStatus: ai.aiStatus,
      aiExplanation: ai.aiExplanation,
    };
  }

  async diagnoseConnection(actor: OrgActor, dto: ConnectionTelemetryDto, rawBody?: unknown) {
    assertNoForbiddenDiagnosticKeys(rawBody ?? dto);
    await this.rateLimiter.consumeOrThrow(`ai:connection:${actor.id}`, 30, 60);

    let organizationId: string | null = null;
    if (dto.deviceUuid) {
      const device = this.requireReadableOrManageableDevice(actor, dto.deviceUuid, 'view');
      organizationId = device.organizationId;
    }

    const report = evaluateConnectionDiagnostics(dto);
    const ai = await this.maybeRunAiExplanation(
      actor,
      organizationId,
      'connection_diagnostics',
      Boolean(dto.includeAiExplanation),
      { telemetryReport: report },
    );

    return {
      diagnostics: report,
      aiStatus: ai.aiStatus,
      aiExplanation: ai.aiExplanation,
    };
  }

  getUsage(actor: OrgActor, organizationId?: string) {
    return this.usage.getUsageSummary(actor, organizationId);
  }

  // ------------------------------------------------------------------ helpers

  private async maybeRunAiExplanation(
    actor: OrgActor,
    organizationId: string | null,
    task: AiDiagnosticTask,
    requested: boolean,
    untrustedContext: Record<string, unknown>,
  ): Promise<{ aiStatus: AiExplanationStatus; aiExplanation: ValidatedAiExplanation | null }> {
    if (!requested) {
      return { aiStatus: 'not_requested', aiExplanation: null };
    }
    if (!this.provider.isConfigured()) {
      return { aiStatus: 'provider_not_configured', aiExplanation: null };
    }

    try {
      this.usage.assertWithinQuota(actor.id, organizationId);
    } catch (err) {
      const code = extractCode(err);
      const outcome = code === 'ORG_AI_DISABLED' ? 'denied_policy' : 'denied_limit';
      await this.usage.recordUsage({
        actorUserId: actor.id,
        organizationId,
        feature: task,
        provider: this.provider.providerName(),
        model: this.provider.modelName(),
        promptTokens: 0,
        completionTokens: 0,
        latencyMs: 0,
        outcome,
      });
      return {
        aiStatus: code === 'ORG_AI_DISABLED' ? 'org_disabled' : 'quota_exceeded',
        aiExplanation: null,
      };
    }

    const startedAt = Date.now();
    try {
      const res = await this.provider.generateStructuredExplanation({
        task,
        untrustedContext,
        timeoutMs: this.timeoutMs,
      });
      await this.usage.recordUsage({
        actorUserId: actor.id,
        organizationId,
        feature: task,
        provider: this.provider.providerName(),
        model: this.provider.modelName(),
        promptTokens: res.promptTokens,
        completionTokens: res.completionTokens,
        latencyMs: Math.max(0, Date.now() - startedAt),
        outcome: 'success',
      });
      return { aiStatus: 'generated', aiExplanation: res.output };
    } catch {
      await this.usage.recordUsage({
        actorUserId: actor.id,
        organizationId,
        feature: task,
        provider: this.provider.providerName(),
        model: this.provider.modelName(),
        promptTokens: 0,
        completionTokens: 0,
        latencyMs: Math.max(0, Date.now() - startedAt),
        outcome: 'provider_error',
      });
      return { aiStatus: 'provider_error', aiExplanation: null };
    }
  }

  private requireReadableOrManageableDevice(
    actor: OrgActor,
    deviceUuid: string,
    mode: 'view' | 'manage',
  ): RegisteredDeviceRecord {
    const device = this.devices.findByUuidOrPublicId(deviceUuid);
    if (!device) {
      throw new NotFoundException({ code: 'DEVICE_NOT_FOUND', message: 'Device not found.' });
    }
    if (device.ownerUserId === actor.id) {
      if (
        device.organizationId &&
        this.orgs.isMfaEnforced(device.organizationId) &&
        !actor.mfaEnabled
      ) {
        this.orgs.assertPermission(actor, device.organizationId, 'devices.view');
      }
      return device;
    }
    if (device.organizationId) {
      this.orgs.assertPermission(
        actor,
        device.organizationId,
        mode === 'view' ? 'devices.view' : 'devices.manage',
      );
      return device;
    }
    this.devices.requireOwnedDeviceAnyStatus(actor.id, deviceUuid);
    return device;
  }
}

function extractCode(err: unknown): string | undefined {
  if (
    err &&
    typeof err === 'object' &&
    'getResponse' in err &&
    typeof err.getResponse === 'function'
  ) {
    const resp = err.getResponse() as { code?: unknown } | undefined;
    return typeof resp?.code === 'string' ? resp.code : undefined;
  }
  return undefined;
}
