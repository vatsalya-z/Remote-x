import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, SupabaseAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
import { AdminGuard } from './admin.guard';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AdminService, CreateAbuseReportDto } from './admin.service';

@Controller('admin')
@UseGuards(SupabaseAuthGuard, AdminGuard)
export class AdminController {
  constructor(@Inject(AdminService) private readonly adminService: AdminService) {}

  @Get('overview')
  async overview(@CurrentUser() user: AuthenticatedUser) {
    return this.adminService.getOverview(user.id);
  }

  @Post('devices/:deviceId/revoke')
  @HttpCode(200)
  async revokeDevice(@CurrentUser() user: AuthenticatedUser, @Param('deviceId') deviceId: string) {
    return this.adminService.revokeDeviceAsAdmin(user.id, deviceId);
  }

  @Get('audit-logs')
  getAuditLogs(@Query('limit') limitRaw?: string) {
    const limit = limitRaw ? Number(limitRaw) : 50;
    return { items: this.adminService.listAuditLogs(Number.isFinite(limit) ? limit : 50) };
  }

  @Get('billing/subscriptions')
  getSubscriptions() {
    return { items: this.adminService.listSubscriptions() };
  }

  @Get('abuse-reports')
  getAbuseReports() {
    return { items: this.adminService.listAbuseReports() };
  }

  @Post('abuse-reports')
  async createAbuseReport(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateAbuseReportDto,
  ) {
    return this.adminService.createAbuseReport(user.id, dto);
  }
}
