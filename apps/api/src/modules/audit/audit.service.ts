import { Inject, Injectable, Optional } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

export type AuditOutcome = 'success' | 'denied' | 'error';

export interface AuditRecordInput {
  actorUserId?: string | null;
  actorDeviceId?: string | null;
  organizationId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  outcome: AuditOutcome;
  details?: Record<string, unknown>;
}

export interface AuditLogEntry extends AuditRecordInput {
  id: number;
  occurredAt: string;
}

@Injectable()
export class AuditService {
  private readonly entries: AuditLogEntry[] = [];
  private seq = 1;

  constructor(@Optional() @Inject(SupabaseService) private readonly supabase?: SupabaseService) {}

  async record(input: AuditRecordInput): Promise<AuditLogEntry> {
    const entry: AuditLogEntry = {
      id: this.seq++,
      occurredAt: new Date().toISOString(),
      actorUserId: input.actorUserId ?? null,
      actorDeviceId: input.actorDeviceId ?? null,
      organizationId: input.organizationId ?? null,
      action: input.action,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      outcome: input.outcome,
      details: sanitizeAuditDetails(input.details ?? {}),
    };
    this.entries.unshift(entry);
    if (this.entries.length > 5000) {
      this.entries.length = 5000;
    }

    // Best-effort mirror to PostgreSQL audit_logs when DB schema/connection is active
    try {
      const admin = this.supabase?.getAdminClient();
      if (admin) {
        await admin.from('audit_logs').insert({
          actor_user_id: entry.actorUserId,
          actor_device_id: entry.actorDeviceId,
          organization_id: entry.organizationId,
          action: entry.action,
          target_type: entry.targetType,
          target_id: entry.targetId,
          outcome: entry.outcome,
          details: entry.details,
        });
      }
    } catch {
      // Never block or leak internal SQL details in request path
    }

    return entry;
  }

  listForUser(userId: string, limit = 50): AuditLogEntry[] {
    const bounded = Math.max(1, Math.min(100, limit));
    return this.entries.filter((e) => e.actorUserId === userId).slice(0, bounded);
  }

  /** Caller MUST have checked `activity.view` / `audit.view` for the organization. */
  listForOrganization(organizationId: string, limit = 50): AuditLogEntry[] {
    const bounded = Math.max(1, Math.min(200, limit));
    return this.entries.filter((e) => e.organizationId === organizationId).slice(0, bounded);
  }

  recentAll(limit = 50): AuditLogEntry[] {
    return this.entries.slice(0, limit);
  }
}

const FORBIDDEN_KEYS = new Set([
  'password',
  'secret',
  'token',
  'refresh_token',
  'access_token',
  'private_key',
  'clipboard',
  'file_bytes',
  'credential',
  'credentialhash',
  'credential_hash',
  'authorizationtoken',
  'authorization_token',
  'ai_provider_api_key',
  'apikey',
  'api_key',
  'prompt',
  'raw_prompt',
  'client_secret',
  'clientsecret',
  'client_secret_hash',
  'signing_secret',
  'signingsecret',
  'code_verifier',
  'codeverifier',
]);

function sanitizeAuditDetails(details: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details)) {
    if (FORBIDDEN_KEYS.has(k.toLowerCase())) {
      clean[k] = '[REDACTED]';
    } else {
      clean[k] = v;
    }
  }
  return clean;
}
