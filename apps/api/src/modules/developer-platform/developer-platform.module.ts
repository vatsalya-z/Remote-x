import { Global, Module } from '@nestjs/common';
import { DeveloperAppsService } from './developer-apps.service';
import { DeveloperPortalController } from './developer-portal.controller';
import { OauthController } from './oauth.controller';
import { PublicApiController } from './public-api.controller';
import {
  defaultWebhookHttpTransport,
  WEBHOOK_DNS_LOOKUP,
  WEBHOOK_HTTP_TRANSPORT,
  WebhooksService,
} from './webhooks.service';
import { defaultDnsLookup } from './webhook-ssrf.util';

@Global()
@Module({
  controllers: [DeveloperPortalController, OauthController, PublicApiController],
  providers: [
    DeveloperAppsService,
    WebhooksService,
    {
      provide: WEBHOOK_HTTP_TRANSPORT,
      useValue: defaultWebhookHttpTransport,
    },
    {
      provide: WEBHOOK_DNS_LOOKUP,
      useValue: defaultDnsLookup,
    },
  ],
  exports: [DeveloperAppsService, WebhooksService],
})
export class DeveloperPlatformModule {}
