import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, SupabaseAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  AssignDevicesDto,
  BulkPolicyDto,
  BulkRevokeDto,
  CreateDeviceGroupDto,
  DeleteDeviceGroupDto,
  InventoryQueryDto,
  RenameOrgDeviceDto,
  UpdateDeviceGroupDto,
} from './device-groups.dto';
import { DeviceGroupsService } from './device-groups.service';

/** Enterprise device management. No arbitrary command/shell execution is exposed. */
@Controller('organizations/:orgId/devices')
@UseGuards(SupabaseAuthGuard)
export class DeviceGroupsController {
  constructor(@Inject(DeviceGroupsService) private readonly svc: DeviceGroupsService) {}

  @Get()
  async inventory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Query() q: InventoryQueryDto,
  ) {
    return { items: await this.svc.inventory(user, orgId, q) };
  }

  @Get('export')
  async export(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Query('format') format: string | undefined,
    @Res() res: Response,
  ) {
    const out = await this.svc.exportInventory(user, orgId, format === 'json' ? 'json' : 'csv');
    res.setHeader('Content-Type', out.contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="remotex-inventory.${format === 'json' ? 'json' : 'csv'}"`,
    );
    res.send(out.body);
  }

  @Get('groups')
  groups(@CurrentUser() user: AuthenticatedUser, @Param('orgId', ParseUUIDPipe) orgId: string) {
    return { items: this.svc.listGroups(user, orgId) };
  }

  @Post('groups')
  createGroup(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Body() dto: CreateDeviceGroupDto,
  ) {
    return this.svc.createGroup(user, orgId, dto);
  }

  @Patch('groups/:groupId')
  updateGroup(
    @CurrentUser() user: AuthenticatedUser,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Body() dto: UpdateDeviceGroupDto,
  ) {
    return this.svc.updateGroup(user, groupId, dto);
  }

  @Delete('groups/:groupId')
  deleteGroup(
    @CurrentUser() user: AuthenticatedUser,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Body() dto: DeleteDeviceGroupDto,
  ) {
    return this.svc.deleteGroup(user, groupId, dto);
  }

  @Post('assign')
  @HttpCode(200)
  assign(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Body() dto: AssignDevicesDto,
  ) {
    return this.svc.assignDevices(user, orgId, dto.deviceUuids, dto.groupId ?? null);
  }

  @Post('bulk-revoke')
  @HttpCode(200)
  bulkRevoke(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Body() dto: BulkRevokeDto,
  ) {
    return this.svc.bulkRevoke(user, orgId, dto.deviceUuids, dto.confirmation);
  }

  @Post('bulk-policy')
  @HttpCode(200)
  bulkPolicy(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Body() dto: BulkPolicyDto,
  ) {
    const { deviceUuids, confirm, ...policy } = dto;
    return this.svc.bulkUpdatePolicy(user, orgId, deviceUuids, policy, confirm);
  }

  @Patch(':deviceUuid')
  rename(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Param('deviceUuid', ParseUUIDPipe) deviceUuid: string,
    @Body() dto: RenameOrgDeviceDto,
  ) {
    return this.svc.renameDevice(user, orgId, deviceUuid, dto.deviceName);
  }

  @Delete(':deviceUuid')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Param('deviceUuid', ParseUUIDPipe) deviceUuid: string,
  ) {
    return this.svc.removeFromOrganization(user, orgId, deviceUuid);
  }

  @Post(':deviceUuid/disconnect')
  @HttpCode(200)
  disconnect(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Param('deviceUuid', ParseUUIDPipe) deviceUuid: string,
  ) {
    return this.svc.disconnectActiveSessions(user, orgId, deviceUuid);
  }
}
