import { Controller, Get, Inject, Optional, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ApiHealthResponse } from '@remotex/shared-types';
import type { Response } from 'express';
import { RedisStoreService } from '../../common/security/redis-store.service';
import { MetricsService } from '../metrics/metrics.service';
import { RelayService } from '../relay/relay.service';
import { SupabaseService } from '../supabase/supabase.service';
import { HealthService } from './health.service';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(SupabaseService) private readonly supabaseService: SupabaseService,
    @Inject(ConfigService) private readonly configService: ConfigService,
    @Inject(HealthService) private readonly healthService: HealthService,
    @Optional() @Inject(RedisStoreService) private readonly redisStore?: RedisStoreService,
    @Optional() @Inject(RelayService) private readonly relayService?: RelayService,
    @Optional() @Inject(MetricsService) private readonly metrics?: MetricsService,
  ) {}

  @Get()
  async getHealth(): Promise<ApiHealthResponse> {
    const supabase = await this.supabaseService.checkHealth();
    const version = this.configService.get<string>('APP_VERSION') ?? '0.1.0';
    const environment = this.configService.get<string>('NODE_ENV') ?? 'development';

    return {
      status: supabase.reachable && !this.healthService.isDraining() ? 'ok' : 'degraded',
      service: 'remotex-api',
      version,
      environment,
      database: {
        provider: 'supabase',
        reachable: supabase.reachable,
        schemaApplied: supabase.schemaApplied,
        detail: supabase.detail,
      },
      timestamp: new Date().toISOString(),
    };
  }

  @Get('live')
  getLiveness() {
    return {
      status: 'alive',
      region: this.configService.get<string>('REMOTEX_REGION') ?? 'ap-south-1',
      instanceId: this.configService.get<string>('REMOTEX_INSTANCE_ID') ?? `inst-${process.pid}`,
      uptimeSeconds: this.healthService.uptimeSeconds(),
    };
  }

  @Get('ready')
  async getReadiness(@Res({ passthrough: true }) res: Response) {
    const draining = this.healthService.isDraining();
    const supabase = await this.supabaseService.checkHealth();
    const redis = this.redisStore
      ? await this.redisStore.pingHealth()
      : {
          configured: false,
          connected: false,
          mode: 'degraded_memory_fallback' as const,
          latencyMs: null,
          outageCount: 0,
        };
    this.metrics?.setRedisConnected(redis.connected);
    const turnReady = this.relayService ? this.relayService.hasHealthyRegion() : true;

    const ready = !draining && supabase.reachable && turnReady;
    if (!ready) {
      res.status(503);
    }

    return {
      status: draining ? 'draining' : ready ? 'ready' : 'not_ready',
      region: this.configService.get<string>('REMOTEX_REGION') ?? 'ap-south-1',
      instanceId: this.configService.get<string>('REMOTEX_INSTANCE_ID') ?? `inst-${process.pid}`,
      checks: {
        supabaseReachable: supabase.reachable,
        redis,
        turnHealthyRegionAvailable: turnReady,
      },
      timestamp: new Date().toISOString(),
    };
  }
}
