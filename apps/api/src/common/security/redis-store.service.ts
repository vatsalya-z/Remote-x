import { Inject, Injectable, Optional, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export const WS_WAKEUP_CHANNEL = 'remotex:ws:wakeup';

export interface RedisHealthSnapshot {
  configured: boolean;
  connected: boolean;
  mode: 'redis' | 'degraded_memory_fallback';
  latencyMs: number | null;
  outageCount: number;
}

@Injectable()
export class RedisStoreService implements OnModuleDestroy {
  private client: Redis | null = null;
  private subClient: Redis | null = null;
  private subSubscribed = false;
  private outageCount = 0;

  private readonly memoryKv = new Map<string, { value: string; expiresAt: number }>();
  private readonly memoryMailboxes = new Map<string, Array<{ raw: string; expiresAt: number }>>();
  private readonly wakeupHandlers = new Set<(targetDeviceUuid: string) => void>();

  constructor(@Optional() @Inject(ConfigService) private readonly configService?: ConfigService) {
    const url = this.configService?.get<string>('REDIS_URL');
    if (url) {
      this.client = new Redis(url, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      this.client.on('error', () => {
        // Handled explicitly via pingHealth() and per-command fallback.
      });
    }
  }

  /** Allows tests/multi-instance harnesses to attach a live ioredis client. */
  attachClient(client: Redis): void {
    this.client = client;
    this.subSubscribed = false;
    if (this.wakeupHandlers.size > 0) {
      void this.ensureSubscriber();
    }
  }

  isRedisConfigured(): boolean {
    return this.client !== null;
  }

  async pingHealth(): Promise<RedisHealthSnapshot> {
    if (!this.client) {
      return {
        configured: false,
        connected: false,
        mode: 'degraded_memory_fallback',
        latencyMs: null,
        outageCount: this.outageCount,
      };
    }
    const start = Date.now();
    try {
      const redis = await this.readyClient();
      if (!redis) {
        return {
          configured: true,
          connected: false,
          mode: 'degraded_memory_fallback',
          latencyMs: null,
          outageCount: this.outageCount,
        };
      }
      await redis.ping();
      return {
        configured: true,
        connected: true,
        mode: 'redis',
        latencyMs: Math.max(0, Date.now() - start),
        outageCount: this.outageCount,
      };
    } catch {
      this.outageCount += 1;
      return {
        configured: true,
        connected: false,
        mode: 'degraded_memory_fallback',
        latencyMs: null,
        outageCount: this.outageCount,
      };
    }
  }

  private async readyClient(): Promise<Redis | null> {
    if (!this.client) return null;
    try {
      if (this.client.status === 'wait') {
        await this.client.connect();
      }
      if (this.client.status === 'ready') {
        return this.client;
      }
    } catch {
      this.outageCount += 1;
      return null;
    }
    return null;
  }

  async setEx(key: string, ttlSeconds: number, value: string): Promise<boolean> {
    const redis = await this.readyClient();
    if (redis) {
      try {
        await redis.setex(key, ttlSeconds, value);
        return true;
      } catch {
        this.outageCount += 1;
      }
    }
    this.memoryKv.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    return false;
  }

  async setNxEx(key: string, ttlSeconds: number, value: string): Promise<boolean> {
    const redis = await this.readyClient();
    if (redis) {
      try {
        const res = await redis.set(key, value, 'EX', ttlSeconds, 'NX');
        return res === 'OK';
      } catch {
        this.outageCount += 1;
      }
    }
    this.pruneMemoryKey(key);
    if (this.memoryKv.has(key)) {
      return false;
    }
    this.memoryKv.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    return true;
  }

  async get(key: string): Promise<string | null> {
    const redis = await this.readyClient();
    if (redis) {
      try {
        return await redis.get(key);
      } catch {
        this.outageCount += 1;
      }
    }
    this.pruneMemoryKey(key);
    return this.memoryKv.get(key)?.value ?? null;
  }

  async del(key: string): Promise<void> {
    const redis = await this.readyClient();
    if (redis) {
      try {
        await redis.del(key);
        return;
      } catch {
        this.outageCount += 1;
      }
    }
    this.memoryKv.delete(key);
  }

  async incrWithWindow(
    key: string,
    windowSeconds: number,
  ): Promise<{ count: number; ttl: number }> {
    const redis = await this.readyClient();
    if (redis) {
      try {
        const count = await redis.incr(key);
        if (count === 1) {
          await redis.expire(key, windowSeconds);
        }
        const ttl = await redis.ttl(key);
        return { count, ttl: ttl > 0 ? ttl : windowSeconds };
      } catch {
        this.outageCount += 1;
      }
    }
    this.pruneMemoryKey(key);
    const existing = this.memoryKv.get(key);
    const expiresAt = existing?.expiresAt ?? Date.now() + windowSeconds * 1000;
    const nextCount = (existing ? Number(existing.value) : 0) + 1;
    this.memoryKv.set(key, { value: String(nextCount), expiresAt });
    return {
      count: nextCount,
      ttl: Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000)),
    };
  }

  // -------------------------------------- Phase 8 signaling mailbox & wakeup

  onMailboxWakeup(handler: (targetDeviceUuid: string) => void): () => void {
    this.wakeupHandlers.add(handler);
    void this.ensureSubscriber();
    return () => {
      this.wakeupHandlers.delete(handler);
    };
  }

  private async ensureSubscriber(): Promise<void> {
    if (!this.client || this.subSubscribed || typeof this.client.duplicate !== 'function') {
      return;
    }
    try {
      const sub = this.client.duplicate({
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      sub.on('error', () => {
        // Non-fatal; wakeup resumes on reconnect
      });
      sub.on('message', (channel: string, message: string) => {
        if (channel !== WS_WAKEUP_CHANNEL) return;
        for (const handler of this.wakeupHandlers) {
          handler(message);
        }
      });
      await sub.connect();
      await sub.subscribe(WS_WAKEUP_CHANNEL);
      this.subClient = sub;
      this.subSubscribed = true;
    } catch {
      this.outageCount += 1;
    }
  }

  /**
   * Durable-enough bounded TTL mailbox paired with Pub/Sub wakeup: avoids message loss
   * when the peer briefly disconnects or switches signaling instances.
   */
  async enqueueDeviceMailbox(
    targetDeviceUuid: string,
    rawJson: string,
    ttlSeconds = 60,
    maxLen = 64,
  ): Promise<void> {
    const key = `ws:mailbox:${targetDeviceUuid}`;
    const redis = await this.readyClient();
    if (redis) {
      try {
        await redis
          .multi()
          .rpush(key, rawJson)
          .ltrim(key, -maxLen, -1)
          .expire(key, ttlSeconds)
          .publish(WS_WAKEUP_CHANNEL, targetDeviceUuid)
          .exec();
        return;
      } catch {
        this.outageCount += 1;
      }
    }

    const now = Date.now();
    const list = (this.memoryMailboxes.get(targetDeviceUuid) ?? []).filter(
      (m) => m.expiresAt > now,
    );
    list.push({ raw: rawJson, expiresAt: now + ttlSeconds * 1000 });
    if (list.length > maxLen) {
      list.splice(0, list.length - maxLen);
    }
    this.memoryMailboxes.set(targetDeviceUuid, list);
    for (const handler of this.wakeupHandlers) {
      handler(targetDeviceUuid);
    }
  }

  async drainDeviceMailbox(targetDeviceUuid: string): Promise<string[]> {
    const key = `ws:mailbox:${targetDeviceUuid}`;
    const redis = await this.readyClient();
    if (redis) {
      try {
        const res = await redis.multi().lrange(key, 0, -1).del(key).exec();
        const items = res?.[0]?.[1];
        if (Array.isArray(items)) {
          return items.filter((x): x is string => typeof x === 'string');
        }
        return [];
      } catch {
        this.outageCount += 1;
      }
    }

    const now = Date.now();
    const list = this.memoryMailboxes.get(targetDeviceUuid) ?? [];
    this.memoryMailboxes.delete(targetDeviceUuid);
    return list.filter((m) => m.expiresAt > now).map((m) => m.raw);
  }

  // -------------------------------------- Phase 8 socket ownership fencing

  async claimSocketOwner(deviceUuid: string, ownerToken: string, ttlSeconds = 45): Promise<void> {
    await this.setEx(`ws:owner:${deviceUuid}`, ttlSeconds, ownerToken);
  }

  async releaseSocketOwnerIfMatch(deviceUuid: string, ownerToken: string): Promise<boolean> {
    const key = `ws:owner:${deviceUuid}`;
    const redis = await this.readyClient();
    if (redis) {
      try {
        const script =
          "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
        const deleted = await redis.eval(script, 1, key, ownerToken);
        return deleted === 1;
      } catch {
        this.outageCount += 1;
      }
    }
    this.pruneMemoryKey(key);
    const current = this.memoryKv.get(key)?.value;
    if (current === ownerToken) {
      this.memoryKv.delete(key);
      return true;
    }
    return false;
  }

  private pruneMemoryKey(key: string): void {
    const entry = this.memoryKv.get(key);
    if (entry && entry.expiresAt <= Date.now()) {
      this.memoryKv.delete(key);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subClient) {
      try {
        await this.subClient.quit();
      } catch {
        this.subClient.disconnect();
      }
      this.subClient = null;
      this.subSubscribed = false;
    }
    if (this.client) {
      try {
        await this.client.quit();
      } catch {
        this.client.disconnect();
      }
    }
  }
}
