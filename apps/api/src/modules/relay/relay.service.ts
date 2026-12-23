import { createHmac } from 'node:crypto';
import { Inject, Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MetricsService } from '../metrics/metrics.service';

export type TurnRegionCode = 'ap-south-1' | 'ap-southeast-1' | 'eu-central-1' | 'us-east-1';

export interface IceServerEntry {
  urls: string[];
  username?: string;
  credential?: string;
}

export interface EphemeralTurnBundle {
  iceServers: IceServerEntry[];
  expiresAtUnix: number;
  ttlSeconds: number;
  region?: TurnRegionCode;
  failoverUsed?: boolean;
}

export interface TurnRegionState {
  region: TurnRegionCode;
  healthy: boolean;
  activeAllocations: number;
  maxAllocations: number;
  bandwidthMbps: number;
  maxBandwidthMbps: number;
  urls: string[];
}

const FAILOVER_ORDER: Readonly<Record<TurnRegionCode, readonly TurnRegionCode[]>> = {
  'ap-south-1': ['ap-south-1', 'ap-southeast-1', 'eu-central-1', 'us-east-1'],
  'ap-southeast-1': ['ap-southeast-1', 'ap-south-1', 'us-east-1', 'eu-central-1'],
  'eu-central-1': ['eu-central-1', 'ap-south-1', 'us-east-1', 'ap-southeast-1'],
  'us-east-1': ['us-east-1', 'eu-central-1', 'ap-southeast-1', 'ap-south-1'],
};

@Injectable()
export class RelayService {
  private readonly stunUrls: string[];
  private readonly turnUrls: string[];
  private readonly turnSharedSecret: string;
  private readonly turnStaticUsername?: string;
  private readonly turnStaticCredential?: string;
  private readonly ttlSeconds: number;
  private readonly primaryRegion: TurnRegionCode;
  private readonly regions = new Map<TurnRegionCode, TurnRegionState>();

  constructor(
    @Optional() @Inject(ConfigService) config?: ConfigService,
    @Optional() @Inject(MetricsService) private readonly metrics?: MetricsService,
  ) {
    this.stunUrls = config?.get<string[]>('STUN_URLS') ?? ['stun:stun.l.google.com:19302'];
    this.turnUrls = config?.get<string[]>('TURN_URLS') ?? [];
    this.turnSharedSecret =
      config?.get<string>('TURN_SHARED_SECRET') ?? 'ephemeral-dev-only-turn-hmac-secret';
    const staticUser = config?.get<string>('TURN_STATIC_USERNAME')?.trim();
    const staticCred = config?.get<string>('TURN_STATIC_CREDENTIAL')?.trim();
    if (staticUser && staticCred) {
      this.turnStaticUsername = staticUser;
      this.turnStaticCredential = staticCred;
    }
    this.ttlSeconds = config?.get<number>('TURN_CREDENTIAL_TTL_SECONDS') ?? 600;
    this.primaryRegion = config?.get<TurnRegionCode>('REMOTEX_REGION') ?? 'ap-south-1';

    const baseUrls =
      this.turnUrls.length > 0 ? [...this.turnUrls] : ['turn:127.0.0.1:3478?transport=udp'];
    const allRegions: TurnRegionCode[] = [
      'ap-south-1',
      'ap-southeast-1',
      'eu-central-1',
      'us-east-1',
    ];
    for (const region of allRegions) {
      this.regions.set(region, {
        region,
        healthy: true,
        activeAllocations: 0,
        maxAllocations: 2000,
        bandwidthMbps: 0,
        maxBandwidthMbps: 500,
        urls:
          this.turnUrls.length > 0
            ? baseUrls
            : [
                `turn:turn-${region}.remotex.internal:3478?transport=udp`,
                `turn:turn-${region}.remotex.internal:3478?transport=tcp`,
                `turns:turn-${region}.remotex.internal:443?transport=tcp`,
              ],
      });
      this.pushRegionMetric(region);
    }
  }

  setRegionHealth(
    region: TurnRegionCode,
    patch: Partial<
      Pick<
        TurnRegionState,
        'healthy' | 'activeAllocations' | 'bandwidthMbps' | 'maxAllocations' | 'maxBandwidthMbps'
      >
    >,
  ): TurnRegionState {
    const cur = this.regions.get(region);
    if (!cur) {
      throw new ServiceUnavailableException(`Unknown TURN region "${region}".`);
    }
    if (patch.healthy !== undefined) cur.healthy = patch.healthy;
    if (patch.activeAllocations !== undefined) {
      cur.activeAllocations = Math.max(0, patch.activeAllocations);
    }
    if (patch.bandwidthMbps !== undefined) cur.bandwidthMbps = Math.max(0, patch.bandwidthMbps);
    if (patch.maxAllocations !== undefined) cur.maxAllocations = Math.max(1, patch.maxAllocations);
    if (patch.maxBandwidthMbps !== undefined) {
      cur.maxBandwidthMbps = Math.max(1, patch.maxBandwidthMbps);
    }
    this.pushRegionMetric(region);
    return { ...cur, urls: [...cur.urls] };
  }

  listRegionsHealth(): TurnRegionState[] {
    return [...this.regions.values()].map((r) => ({ ...r, urls: [...r.urls] }));
  }

  hasHealthyRegion(): boolean {
    return [...this.regions.values()].some((r) => isRegionEligible(r));
  }

  issueRegionalTurnCredentials(params: {
    sessionId: string;
    preferredRegion?: TurnRegionCode;
    overrideTtlSeconds?: number;
    nowUnixSeconds?: number;
  }): EphemeralTurnBundle {
    const preferred = params.preferredRegion ?? this.primaryRegion;
    const order = FAILOVER_ORDER[preferred] ?? FAILOVER_ORDER['ap-south-1'];
    let selected: TurnRegionState | undefined;
    for (const code of order) {
      const candidate = this.regions.get(code);
      if (candidate && isRegionEligible(candidate)) {
        selected = candidate;
        break;
      }
    }
    if (!selected) {
      throw new ServiceUnavailableException({
        code: 'NO_HEALTHY_TURN_RELAY',
        message: 'No healthy, under-capacity TURN relay region is currently available.',
      });
    }

    const failoverUsed = selected.region !== preferred;
    if (failoverUsed) {
      this.metrics?.incTurnFailover();
    }

    const now = params.nowUnixSeconds ?? Math.floor(Date.now() / 1000);
    const ttl = Math.max(1, Math.min(3600, params.overrideTtlSeconds ?? this.ttlSeconds));
    const expiresAtUnix = now + ttl;
    const { username, credential } = this.resolveTurnAuth(params.sessionId, expiresAtUnix);

    const iceServers: IceServerEntry[] = [];
    if (this.stunUrls.length > 0) {
      iceServers.push({ urls: [...this.stunUrls] });
    }
    iceServers.push({
      urls: [...selected.urls],
      username,
      credential,
    });

    return {
      iceServers,
      expiresAtUnix,
      ttlSeconds: ttl,
      region: selected.region,
      failoverUsed,
    };
  }

  issueSessionTurnCredentials(
    sessionId: string,
    overrideTtlSeconds?: number,
    nowUnixSeconds?: number,
  ): EphemeralTurnBundle {
    const now = nowUnixSeconds ?? Math.floor(Date.now() / 1000);
    const ttl = Math.max(1, Math.min(3600, overrideTtlSeconds ?? this.ttlSeconds));
    const expiresAtUnix = now + ttl;
    const { username, credential } = this.resolveTurnAuth(sessionId, expiresAtUnix);

    const iceServers: IceServerEntry[] = [];
    if (this.stunUrls.length > 0) {
      iceServers.push({ urls: [...this.stunUrls] });
    }
    const effectiveTurnUrls =
      this.turnUrls.length > 0 ? this.turnUrls : ['turn:127.0.0.1:3478?transport=udp'];
    iceServers.push({
      urls: [...effectiveTurnUrls],
      username,
      credential,
    });

    return {
      iceServers,
      expiresAtUnix,
      ttlSeconds: ttl,
    };
  }

  verifyTurnCredential(username: string, credential: string, nowUnixSeconds?: number): boolean {
    const parts = username.split(':');
    if (parts.length < 2) return false;
    const exp = Number(parts[0]);
    const now = nowUnixSeconds ?? Math.floor(Date.now() / 1000);
    if (!Number.isFinite(exp) || exp <= now) {
      return false;
    }
    const expected = createHmac('sha1', this.turnSharedSecret).update(username).digest('base64');
    return expected === credential;
  }

  private resolveTurnAuth(
    sessionId: string,
    expiresAtUnix: number,
  ): { username: string; credential: string } {
    if (this.turnStaticUsername && this.turnStaticCredential) {
      return {
        username: this.turnStaticUsername,
        credential: this.turnStaticCredential,
      };
    }
    const username = `${expiresAtUnix}:${sessionId}`;
    const credential = createHmac('sha1', this.turnSharedSecret).update(username).digest('base64');
    return { username, credential };
  }

  private pushRegionMetric(region: TurnRegionCode): void {
    const st = this.regions.get(region);
    if (!st) return;
    this.metrics?.setTurnRegionState(region, st.healthy, st.activeAllocations, st.maxAllocations);
  }
}

function isRegionEligible(state: TurnRegionState): boolean {
  return (
    state.healthy &&
    state.activeAllocations < state.maxAllocations &&
    state.bandwidthMbps < state.maxBandwidthMbps
  );
}
