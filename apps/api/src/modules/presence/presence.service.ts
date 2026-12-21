import { Inject, Injectable } from '@nestjs/common';
import { RedisStoreService } from '../../common/security/redis-store.service';

export type DevicePresenceState = 'online' | 'offline' | 'connecting' | 'busy' | 'unavailable';

export interface DevicePresenceRecord {
  deviceUuid: string;
  publicDeviceId: string;
  ownerUserId: string;
  state: DevicePresenceState;
  activeSessionCount: number;
  updatedAt: string;
}

export const PRESENCE_TTL_SECONDS = 45;

@Injectable()
export class PresenceService {
  constructor(@Inject(RedisStoreService) private readonly redisStore: RedisStoreService) {}

  private keyFor(deviceUuid: string): string {
    return `presence:device:${deviceUuid}`;
  }

  async heartbeat(params: {
    deviceUuid: string;
    publicDeviceId: string;
    ownerUserId: string;
    state?: Exclude<DevicePresenceState, 'offline'>;
    activeSessionCount?: number;
    ttlSeconds?: number;
  }): Promise<DevicePresenceRecord> {
    const activeCount = Math.max(0, params.activeSessionCount ?? 0);
    const derivedState: DevicePresenceState = params.state ?? (activeCount > 0 ? 'busy' : 'online');
    const record: DevicePresenceRecord = {
      deviceUuid: params.deviceUuid,
      publicDeviceId: params.publicDeviceId,
      ownerUserId: params.ownerUserId,
      state: derivedState,
      activeSessionCount: activeCount,
      updatedAt: new Date().toISOString(),
    };
    const ttl = Math.max(5, params.ttlSeconds ?? PRESENCE_TTL_SECONDS);
    await this.redisStore.setEx(this.keyFor(params.deviceUuid), ttl, JSON.stringify(record));
    return record;
  }

  async markOffline(deviceUuid: string): Promise<void> {
    await this.redisStore.del(this.keyFor(deviceUuid));
  }

  async getDevicePresence(deviceUuid: string): Promise<DevicePresenceRecord> {
    const raw = await this.redisStore.get(this.keyFor(deviceUuid));
    if (!raw) {
      return {
        deviceUuid,
        publicDeviceId: '',
        ownerUserId: '',
        state: 'offline',
        activeSessionCount: 0,
        updatedAt: new Date(0).toISOString(),
      };
    }
    try {
      return JSON.parse(raw) as DevicePresenceRecord;
    } catch {
      return {
        deviceUuid,
        publicDeviceId: '',
        ownerUserId: '',
        state: 'offline',
        activeSessionCount: 0,
        updatedAt: new Date(0).toISOString(),
      };
    }
  }
}
