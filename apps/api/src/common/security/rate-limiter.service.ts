import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { RedisStoreService } from './redis-store.service';

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
}

@Injectable()
export class RateLimiterService {
  constructor(@Inject(RedisStoreService) private readonly store: RedisStoreService) {}

  async check(bucket: string, limit: number, windowSeconds: number): Promise<RateLimitDecision> {
    const { count, ttl } = await this.store.incrWithWindow(`ratelimit:${bucket}`, windowSeconds);
    return {
      allowed: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      resetSeconds: ttl,
    };
  }

  async consumeOrThrow(bucket: string, limit: number, windowSeconds: number): Promise<void> {
    const decision = await this.check(bucket, limit, windowSeconds);
    if (!decision.allowed) {
      throw new HttpException(
        {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `Too many requests. Retry after ${decision.resetSeconds}s.`,
          retryAfterSeconds: decision.resetSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
