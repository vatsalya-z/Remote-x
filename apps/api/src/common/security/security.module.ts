import { Global, Module } from '@nestjs/common';
import { RateLimiterService } from './rate-limiter.service';
import { RedisStoreService } from './redis-store.service';
import { ReplayGuardService } from './replay-guard.service';

@Global()
@Module({
  providers: [RedisStoreService, RateLimiterService, ReplayGuardService],
  exports: [RedisStoreService, RateLimiterService, ReplayGuardService],
})
export class SecurityModule {}
