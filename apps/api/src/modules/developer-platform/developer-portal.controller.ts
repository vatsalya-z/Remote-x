import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, SupabaseAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
import { DeveloperAppsService } from './developer-apps.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AuthorizeCodeDto, CreateDeveloperAppDto, SetAppStatusDto } from './developer-platform.dto';

@Controller('developer')
@UseGuards(SupabaseAuthGuard)
export class DeveloperPortalController {
  constructor(@Inject(DeveloperAppsService) private readonly apps: DeveloperAppsService) {}

  @Post('applications')
  createApplication(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateDeveloperAppDto) {
    return this.apps.createApplication(user, dto);
  }

  @Get('applications')
  listApplications(@CurrentUser() user: AuthenticatedUser) {
    return { items: this.apps.listApplications(user) };
  }

  @Post('applications/:appId/rotate-secret')
  @HttpCode(200)
  rotateSecret(
    @CurrentUser() user: AuthenticatedUser,
    @Param('appId', ParseUUIDPipe) appId: string,
  ) {
    return this.apps.rotateClientSecret(user, appId);
  }

  @Post('applications/:appId/suspend')
  @HttpCode(200)
  setStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('appId', ParseUUIDPipe) appId: string,
    @Body() dto: SetAppStatusDto,
  ) {
    return this.apps.setApplicationStatus(user, appId, dto.status);
  }

  @Get('applications/:appId/usage')
  getUsage(@CurrentUser() user: AuthenticatedUser, @Param('appId', ParseUUIDPipe) appId: string) {
    return this.apps.getApplicationUsage(user, appId);
  }

  @Post('oauth/authorize')
  @HttpCode(200)
  authorizeCode(@CurrentUser() user: AuthenticatedUser, @Body() dto: AuthorizeCodeDto) {
    return this.apps.issueAuthorizationCode(user, dto);
  }
}
