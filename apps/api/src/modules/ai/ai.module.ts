import { Global, Module } from '@nestjs/common';
import { AiController } from './ai.controller';
import { AI_PROVIDER_ADAPTER, EnvConfiguredAiProviderAdapter } from './ai-provider.adapter';
import { AiService } from './ai.service';
import { AiUsageService } from './ai-usage.service';

@Global()
@Module({
  controllers: [AiController],
  providers: [
    {
      provide: AI_PROVIDER_ADAPTER,
      useClass: EnvConfiguredAiProviderAdapter,
    },
    AiUsageService,
    AiService,
  ],
  exports: [AiService, AiUsageService],
})
export class AiModule {}
