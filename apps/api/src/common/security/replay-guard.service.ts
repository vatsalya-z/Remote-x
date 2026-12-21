import { Inject, Injectable } from '@nestjs/common';
import { RedisStoreService } from './redis-store.service';

@Injectable()
export class ReplayGuardService {
  constructor(@Inject(RedisStoreService) private readonly store: RedisStoreService) {}

  /**
   * Returns true if the nonce has not been seen inside the TTL window (records it atomically).
   * Returns false if replayed.
   */
  async acceptNonce(scope: string, nonce: string, ttlSeconds = 360): Promise<boolean> {
    const cleanNonce = nonce.trim();
    if (!cleanNonce) return false;
    return this.store.setNxEx(`replay:${scope}:${cleanNonce}`, ttlSeconds, '1');
  }
}
