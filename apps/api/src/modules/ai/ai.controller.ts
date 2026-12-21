import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, SupabaseAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ConnectionTelemetryDto, HealthSnapshotDto, TroubleshootRequestDto } from './ai.dto';
import { AiService } from './ai.service';

@Controller('ai')
@UseGuards(SupabaseAuthGuard)
export class AiController {
  constructor(@Inject(AiService) private readonly ai: AiService) {}

  @Get('status')
  getStatus() {
    return this.ai.getStatus();
  }

  @Post('devices/:deviceUuid/health')
  @HttpCode(200)
  ingestHealth(
    @CurrentUser() user: AuthenticatedUser,
    @Param('deviceUuid', ParseUUIDPipe) deviceUuid: string,
    @Body() dto: HealthSnapshotDto,
    @Req() req: { body?: unknown },
  ) {
    return this.ai.ingestDeviceHealth(user, deviceUuid, dto, req.body);
  }

  @Get('devices/:deviceUuid/health')
  getHealth(
    @CurrentUser() user: AuthenticatedUser,
    @Param('deviceUuid', ParseUUIDPipe) deviceUuid: string,
  ) {
    return this.ai.getLatestDeviceHealth(user, deviceUuid);
  }

  @Post('troubleshoot')
  @HttpCode(200)
  troubleshoot(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: TroubleshootRequestDto,
    @Req() req: { body?: unknown },
  ) {
    return this.ai.troubleshoot(user, dto, req.body);
  }

  @Post('connection-diagnostics')
  @HttpCode(200)
  diagnoseConnection(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConnectionTelemetryDto,
    @Req() req: { body?: unknown },
  ) {
    return this.ai.diagnoseConnection(user, dto, req.body);
  }

  @Get('usage')
  getUsage(
    @CurrentUser() user: AuthenticatedUser,
    @Query('organizationId', new ParseUUIDPipe({ optional: true })) organizationId?: string,
  ) {
    return this.ai.getUsage(user, organizationId);
  }
}
