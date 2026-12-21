import { Injectable } from '@nestjs/common';

const LATENCY_BUCKETS_MS = [5, 10, 25, 50, 100, 250, 500, 1000];

interface TurnRegionMetric {
  healthy: boolean;
  activeAllocations: number;
  maxAllocations: number;
}

@Injectable()
export class MetricsService {
  private readonly startedAtMs = Date.now();
  private apiRequestsTotal = 0;
  private httpErrorsTotal = 0;
  private authFailuresTotal = 0;
  private activeSessionsGauge = 0;
  private billingWebhooksTotal = 0;

  private activeWsConnectionsGauge = 0;
  private wsMessagesTotal = 0;
  private wsFailuresTotal = 0;
  private wsCrossInstanceRoutesTotal = 0;
  private wsReconnectsTotal = 0;

  private turnFailoversTotal = 0;
  private redisConnected = false;

  private readonly latencyBucketCounts = new Array<number>(LATENCY_BUCKETS_MS.length + 1).fill(0);
  private latencySumMs = 0;
  private latencyCount = 0;
  private readonly recentLatenciesMs: number[] = [];
  private readonly turnRegions = new Map<string, TurnRegionMetric>();

  incApiRequest(): void {
    this.apiRequestsTotal += 1;
  }

  incHttpError(): void {
    this.httpErrorsTotal += 1;
  }

  incAuthFailure(): void {
    this.authFailuresTotal += 1;
  }

  setActiveSessions(count: number): void {
    this.activeSessionsGauge = Math.max(0, count);
  }

  incBillingWebhook(): void {
    this.billingWebhooksTotal += 1;
  }

  setActiveWsConnections(count: number): void {
    this.activeWsConnectionsGauge = Math.max(0, count);
  }

  incWsMessage(): void {
    this.wsMessagesTotal += 1;
  }

  incWsFailure(): void {
    this.wsFailuresTotal += 1;
  }

  incWsCrossInstanceRoute(): void {
    this.wsCrossInstanceRoutesTotal += 1;
  }

  incWsReconnect(): void {
    this.wsReconnectsTotal += 1;
  }

  incTurnFailover(): void {
    this.turnFailoversTotal += 1;
  }

  setRedisConnected(connected: boolean): void {
    this.redisConnected = connected;
  }

  setTurnRegionState(
    region: string,
    healthy: boolean,
    activeAllocations: number,
    maxAllocations: number,
  ): void {
    this.turnRegions.set(region, {
      healthy,
      activeAllocations: Math.max(0, activeAllocations),
      maxAllocations: Math.max(1, maxAllocations),
    });
  }

  observeHttpLatencyMs(durationMs: number): void {
    const val = Math.max(0, durationMs);
    this.latencySumMs += val;
    this.latencyCount += 1;
    for (let i = 0; i < LATENCY_BUCKETS_MS.length; i += 1) {
      if (val <= LATENCY_BUCKETS_MS[i]!) {
        this.latencyBucketCounts[i]! += 1;
      }
    }
    this.latencyBucketCounts[LATENCY_BUCKETS_MS.length]! += 1;
    this.recentLatenciesMs.push(val);
    if (this.recentLatenciesMs.length > 1000) {
      this.recentLatenciesMs.shift();
    }
  }

  getLatencyPercentiles(): { p50: number; p95: number; p99: number } {
    if (this.recentLatenciesMs.length === 0) return { p50: 0, p95: 0, p99: 0 };
    const sorted = [...this.recentLatenciesMs].sort((a, b) => a - b);
    const pick = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
    return { p50: pick(0.5), p95: pick(0.95), p99: pick(0.99) };
  }

  renderPrometheusText(): string {
    const uptimeSeconds = Math.floor((Date.now() - this.startedAtMs) / 1000);
    const rssBytes = process.memoryUsage().rss;
    const lines = [
      '# HELP remotex_api_requests_total Total control-plane requests observed',
      '# TYPE remotex_api_requests_total counter',
      `remotex_api_requests_total ${this.apiRequestsTotal}`,
      '# HELP remotex_http_errors_total Total HTTP 5xx responses',
      '# TYPE remotex_http_errors_total counter',
      `remotex_http_errors_total ${this.httpErrorsTotal}`,
      '# HELP remotex_auth_failures_total Total rejected authentication attempts',
      '# TYPE remotex_auth_failures_total counter',
      `remotex_auth_failures_total ${this.authFailuresTotal}`,
      '# HELP remotex_active_sessions Active remote session count',
      '# TYPE remotex_active_sessions gauge',
      `remotex_active_sessions ${this.activeSessionsGauge}`,
      '# HELP remotex_billing_webhooks_total Processed billing webhook count',
      '# TYPE remotex_billing_webhooks_total counter',
      `remotex_billing_webhooks_total ${this.billingWebhooksTotal}`,
      '# HELP remotex_ws_active_connections Active authenticated WebSocket signaling connections',
      '# TYPE remotex_ws_active_connections gauge',
      `remotex_ws_active_connections ${this.activeWsConnectionsGauge}`,
      '# HELP remotex_ws_messages_total Signaling messages handled',
      '# TYPE remotex_ws_messages_total counter',
      `remotex_ws_messages_total ${this.wsMessagesTotal}`,
      '# HELP remotex_ws_failures_total Signaling errors or rejections',
      '# TYPE remotex_ws_failures_total counter',
      `remotex_ws_failures_total ${this.wsFailuresTotal}`,
      '# HELP remotex_ws_cross_instance_routes_total Signaling messages routed via Redis mailbox',
      '# TYPE remotex_ws_cross_instance_routes_total counter',
      `remotex_ws_cross_instance_routes_total ${this.wsCrossInstanceRoutesTotal}`,
      '# HELP remotex_ws_reconnects_total Reconnected or superseded WebSocket sessions',
      '# TYPE remotex_ws_reconnects_total counter',
      `remotex_ws_reconnects_total ${this.wsReconnectsTotal}`,
      '# HELP remotex_turn_failovers_total TURN credential allocations routed to a fallback region',
      '# TYPE remotex_turn_failovers_total counter',
      `remotex_turn_failovers_total ${this.turnFailoversTotal}`,
      '# HELP remotex_redis_connected Whether Redis store is connected (1) or degraded fallback (0)',
      '# TYPE remotex_redis_connected gauge',
      `remotex_redis_connected ${this.redisConnected ? 1 : 0}`,
      '# HELP remotex_http_request_duration_ms HTTP request latency histogram',
      '# TYPE remotex_http_request_duration_ms histogram',
    ];

    for (let i = 0; i < LATENCY_BUCKETS_MS.length; i += 1) {
      lines.push(
        `remotex_http_request_duration_ms_bucket{le="${LATENCY_BUCKETS_MS[i]}"} ${this.latencyBucketCounts[i]}`,
      );
    }
    lines.push(
      `remotex_http_request_duration_ms_bucket{le="+Inf"} ${this.latencyBucketCounts[LATENCY_BUCKETS_MS.length]}`,
    );
    lines.push(`remotex_http_request_duration_ms_sum ${this.latencySumMs.toFixed(2)}`);
    lines.push(`remotex_http_request_duration_ms_count ${this.latencyCount}`);

    for (const [region, st] of this.turnRegions.entries()) {
      lines.push(`remotex_turn_region_healthy{region="${region}"} ${st.healthy ? 1 : 0}`);
      lines.push(`remotex_turn_region_allocations{region="${region}"} ${st.activeAllocations}`);
      lines.push(`remotex_turn_region_max_allocations{region="${region}"} ${st.maxAllocations}`);
    }

    lines.push(
      '# HELP remotex_process_rss_bytes Resident set memory in bytes',
      '# TYPE remotex_process_rss_bytes gauge',
      `remotex_process_rss_bytes ${rssBytes}`,
      '# HELP remotex_uptime_seconds Process uptime in seconds',
      '# TYPE remotex_uptime_seconds gauge',
      `remotex_uptime_seconds ${uptimeSeconds}`,
      '',
    );
    return lines.join('\n');
  }
}
