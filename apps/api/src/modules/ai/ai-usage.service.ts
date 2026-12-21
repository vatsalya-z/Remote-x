import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ValidatedEnvConfig } from '../../config/env.validation';
import { AuditService } from '../audit/audit.service';
import { OrganizationsService, type OrgActor } from '../organizations/organizations.service';
import { SupabaseService } from '../supabase/supabase.service';

export type AiOutcome =
  'success' | 'fallback_rules_only' | 'denied_limit' | 'denied_policy' | 'provider_error';

export interface AiMonthlyBucket {
  periodMonth: string;
  requestCount: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostMicroUsd: number;
  costRatesConfigured: boolean;
}

export interface AiUsageRecordInput {
  actorUserId: string;
  organizationId: string | null;
  feature: string;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  outcome: AiOutcome;
}

@Injectable()
export class AiUsageService {
  private readonly userBuckets = new Map<string, AiMonthlyBucket>();
  private readonly orgBuckets = new Map<string, AiMonthlyBucket>();

  private readonly userMonthlyLimit: number;
  private readonly orgMonthlyLimit: number;
  private readonly inputCostPer1M?: number;
  private readonly outputCostPer1M?: number;

  constructor(
    @Inject(ConfigService) private readonly config: ConfigService<ValidatedEnvConfig, true>,
    @Inject(OrganizationsService) private readonly orgs: OrganizationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional() @Inject(SupabaseService) private readonly supabase?: SupabaseService,
  ) {
    this.userMonthlyLimit = this.config.get('AI_USER_MONTHLY_REQUEST_LIMIT', { infer: true }) ?? 50;
    this.orgMonthlyLimit = this.config.get('AI_ORG_MONTHLY_REQUEST_LIMIT', { infer: true }) ?? 250;
    this.inputCostPer1M = this.config.get('AI_INPUT_COST_PER_1M_MICRO_USD', { infer: true });
    this.outputCostPer1M = this.config.get('AI_OUTPUT_COST_PER_1M_MICRO_USD', { infer: true });
  }

  /** Computes cost strictly from operator-configured rates; returns null if unset. */
  estimateCostMicroUsd(promptTokens: number, completionTokens: number): number | null {
    if (this.inputCostPer1M === undefined || this.outputCostPer1M === undefined) {
      return null;
    }
    return Math.round(
      (promptTokens * this.inputCostPer1M + completionTokens * this.outputCostPer1M) / 1_000_000,
    );
  }

  assertWithinQuota(userId: string, organizationId: string | null): void {
    const month = currentMonthKey();
    if (organizationId && !this.orgs.isAiEnabled(organizationId)) {
      throw new ForbiddenException({
        code: 'ORG_AI_DISABLED',
        message: 'AI features are disabled by organization security policy.',
      });
    }

    const userBucket = this.getOrCreateBucket(this.userBuckets, `${month}:${userId}`, month);
    if (userBucket.requestCount >= this.userMonthlyLimit) {
      throw new HttpException(
        {
          code: 'AI_USER_QUOTA_EXCEEDED',
          message: 'Monthly per-user AI request limit reached.',
          limit: this.userMonthlyLimit,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (organizationId) {
      const orgBucket = this.getOrCreateBucket(
        this.orgBuckets,
        `${month}:${organizationId}`,
        month,
      );
      if (orgBucket.requestCount >= this.orgMonthlyLimit) {
        throw new HttpException(
          {
            code: 'AI_ORG_QUOTA_EXCEEDED',
            message: 'Monthly organization AI request limit reached.',
            limit: this.orgMonthlyLimit,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      const budgetMicroUsd = this.orgs.getAiMonthlyBudgetMicroUsd(organizationId);
      if (budgetMicroUsd !== null && orgBucket.estimatedCostMicroUsd >= budgetMicroUsd) {
        throw new HttpException(
          {
            code: 'AI_BUDGET_EXCEEDED',
            message: 'Organization monthly AI budget cap reached.',
            budgetMicroUsd,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
  }

  async recordUsage(input: AiUsageRecordInput): Promise<void> {
    const month = currentMonthKey();
    const costMicroUsd = this.estimateCostMicroUsd(input.promptTokens, input.completionTokens);
    const counted = input.outcome === 'success';

    if (counted) {
      const userBucket = this.getOrCreateBucket(
        this.userBuckets,
        `${month}:${input.actorUserId}`,
        month,
      );
      userBucket.requestCount += 1;
      userBucket.promptTokens += input.promptTokens;
      userBucket.completionTokens += input.completionTokens;
      if (costMicroUsd !== null) {
        userBucket.estimatedCostMicroUsd += costMicroUsd;
      } else {
        userBucket.costRatesConfigured = false;
      }

      if (input.organizationId) {
        const orgBucket = this.getOrCreateBucket(
          this.orgBuckets,
          `${month}:${input.organizationId}`,
          month,
        );
        orgBucket.requestCount += 1;
        orgBucket.promptTokens += input.promptTokens;
        orgBucket.completionTokens += input.completionTokens;
        if (costMicroUsd !== null) {
          orgBucket.estimatedCostMicroUsd += costMicroUsd;
        } else {
          orgBucket.costRatesConfigured = false;
        }
      }
    }

    try {
      await this.supabase?.getAdminClient().from('ai_usage_events').insert({
        actor_user_id: input.actorUserId,
        organization_id: input.organizationId,
        feature: input.feature,
        provider: input.provider,
        model: input.model,
        prompt_tokens: input.promptTokens,
        completion_tokens: input.completionTokens,
        estimated_cost_micro_usd: costMicroUsd,
        latency_ms: input.latencyMs,
        outcome: input.outcome,
      });
    } catch {
      // Best-effort persistence when schema is not applied
    }

    await this.audit.record({
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      action: `ai.${input.feature}`,
      targetType: 'ai_request',
      outcome:
        input.outcome === 'success' || input.outcome === 'fallback_rules_only'
          ? 'success'
          : input.outcome === 'provider_error'
            ? 'error'
            : 'denied',
      details: {
        provider: input.provider,
        model: input.model,
        promptTokens: input.promptTokens,
        completionTokens: input.completionTokens,
        estimatedCostMicroUsd: costMicroUsd,
        latencyMs: input.latencyMs,
        aiOutcome: input.outcome,
      },
    });
  }

  getUsageSummary(actor: OrgActor, organizationId?: string) {
    const month = currentMonthKey();
    const userUsage = {
      ...this.getOrCreateBucket(this.userBuckets, `${month}:${actor.id}`, month),
    };
    let organizationUsage:
      | (AiMonthlyBucket & {
          organizationLimit: number;
          budgetMicroUsd: number | null;
          aiEnabled: boolean;
        })
      | null = null;

    if (organizationId) {
      const canView =
        this.orgs.hasPermission(actor.id, organizationId, 'activity.view') ||
        this.orgs.hasPermission(actor.id, organizationId, 'billing.manage');
      if (!canView) {
        this.orgs.assertPermission(actor, organizationId, 'activity.view');
      }
      organizationUsage = {
        ...this.getOrCreateBucket(this.orgBuckets, `${month}:${organizationId}`, month),
        organizationLimit: this.orgMonthlyLimit,
        budgetMicroUsd: this.orgs.getAiMonthlyBudgetMicroUsd(organizationId),
        aiEnabled: this.orgs.isAiEnabled(organizationId),
      };
    }

    return {
      periodMonth: month,
      userLimit: this.userMonthlyLimit,
      userUsage,
      organizationUsage,
    };
  }

  private getOrCreateBucket(
    map: Map<string, AiMonthlyBucket>,
    key: string,
    periodMonth: string,
  ): AiMonthlyBucket {
    let bucket = map.get(key);
    if (!bucket) {
      bucket = {
        periodMonth,
        requestCount: 0,
        promptTokens: 0,
        completionTokens: 0,
        estimatedCostMicroUsd: 0,
        costRatesConfigured:
          this.inputCostPer1M !== undefined && this.outputCostPer1M !== undefined,
      };
      map.set(key, bucket);
    }
    return bucket;
  }
}

function currentMonthKey(): string {
  return new Date().toISOString().slice(0, 7);
}
