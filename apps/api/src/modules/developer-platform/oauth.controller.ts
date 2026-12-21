import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { DeveloperAppsService } from './developer-apps.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { OauthTokenDto, RevokeOauthTokenDto } from './developer-platform.dto';

@Controller('oauth')
export class OauthController {
  constructor(@Inject(DeveloperAppsService) private readonly apps: DeveloperAppsService) {}

  @Post('token')
  @HttpCode(200)
  token(@Body() dto: OauthTokenDto) {
    return this.apps.exchangeToken(dto);
  }

  @Post('revoke')
  @HttpCode(200)
  revoke(@Body() dto: RevokeOauthTokenDto) {
    return this.apps.revokeToken(dto);
  }
}
