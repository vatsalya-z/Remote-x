import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseHealthStatus {
  reachable: boolean;
  statusCode: number;
  schemaApplied: boolean;
  detail: string;
}

/**
 * Provides server-side Supabase clients for the RemoteX NestJS backend.
 * Secret keys remain strictly isolated on the backend and are never exposed to clients.
 */
@Injectable()
export class SupabaseService implements OnModuleInit {
  private readonly supabaseUrl: string;
  private readonly publishableKey: string;
  private readonly secretKey: string;
  private adminClient!: SupabaseClient;
  private publicClient!: SupabaseClient;

  constructor(@Inject(ConfigService) private readonly configService: ConfigService) {
    this.supabaseUrl = this.requireEnv('SUPABASE_URL');
    this.publishableKey = this.requireEnv('SUPABASE_PUBLISHABLE_KEY');
    this.secretKey = this.requireEnv('SUPABASE_SECRET_KEY');
  }

  onModuleInit(): void {
    this.adminClient = createClient(this.supabaseUrl, this.secretKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    this.publicClient = createClient(this.supabaseUrl, this.publishableKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  /**
   * Returns a privileged server-side Supabase client bypassing RLS.
   * Use only in trusted NestJS services after explicit authorization checks.
   */
  getAdminClient(): SupabaseClient {
    return this.adminClient;
  }

  /**
   * Returns a publishable-key Supabase client for public/auth flows.
   */
  getPublicClient(): SupabaseClient {
    return this.publicClient;
  }

  /**
   * Returns a user-scoped Supabase client bound to a caller's JWT so PostgreSQL RLS policies apply.
   */
  createUserScopedClient(accessToken: string): SupabaseClient {
    return createClient(this.supabaseUrl, this.publishableKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    });
  }

  /**
   * Performs a live connectivity and schema-readiness probe against Supabase.
   */
  async checkHealth(): Promise<SupabaseHealthStatus> {
    try {
      const authHealthRes = await fetch(`${this.supabaseUrl}/auth/v1/health`, {
        headers: {
          apikey: this.publishableKey,
        },
      });

      const { error } = await this.adminClient.from('devices').select('id').limit(1);

      if (!error) {
        return {
          reachable: authHealthRes.ok,
          statusCode: authHealthRes.status,
          schemaApplied: true,
          detail: 'Supabase reachable and RemoteX devices schema is active.',
        };
      }

      // PGRST205 / 42P01 indicates Supabase is reachable & authenticated, but migration SQL has not been run yet.
      const missingTable =
        error.code === 'PGRST205' ||
        error.code === '42P01' ||
        error.message.includes('Could not find the table');

      if (missingTable) {
        return {
          reachable: authHealthRes.ok,
          statusCode: authHealthRes.status,
          schemaApplied: false,
          detail:
            'Supabase reachable and key accepted; apply database/migrations/0001_initial_schema.sql in Supabase SQL Editor.',
        };
      }

      return {
        reachable: authHealthRes.ok,
        statusCode: authHealthRes.status,
        schemaApplied: false,
        detail: `Supabase probe returned error (${error.code ?? 'unknown'}): ${error.message}`,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown network error';
      return {
        reachable: false,
        statusCode: 0,
        schemaApplied: false,
        detail: `Failed to reach Supabase: ${message}`,
      };
    }
  }

  private requireEnv(name: string): string {
    const value = this.configService.get<string>(name)?.trim();
    if (!value) {
      throw new Error(`Missing required environment variable: ${name}`);
    }
    return value;
  }
}
