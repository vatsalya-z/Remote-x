import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, SupabaseAuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { RegisterDeviceDto, RotateDeviceKeyDto, UpdateDeviceDto } from './devices.dto';
import { DevicesService } from './devices.service';

@Controller('devices')
export class DevicesController {
  constructor(@Inject(DevicesService) private readonly devicesService: DevicesService) {}

  @Post('register')
  @UseGuards(SupabaseAuthGuard)
  async register(@CurrentUser() user: AuthenticatedUser, @Body() dto: RegisterDeviceDto) {
    return this.devicesService.registerDevice(user.id, dto);
  }

  @Get()
  @UseGuards(SupabaseAuthGuard)
  async listOwned(@CurrentUser() user: AuthenticatedUser) {
    return {
      items: await this.devicesService.listDevicesForUser(user.id),
    };
  }

  @Get(':publicDeviceId/status')
  @UseGuards(SupabaseAuthGuard)
  async getPublicStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('publicDeviceId') publicDeviceId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const callerKey = `${user.id}:${req.ip ?? 'local'}`;
    return this.devicesService.lookupPublicStatus(callerKey, publicDeviceId);
  }

  @Patch(':deviceId')
  @UseGuards(SupabaseAuthGuard)
  async updateDevice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('deviceId') deviceId: string,
    @Body() dto: UpdateDeviceDto,
  ) {
    return this.devicesService.updateDevice(user.id, deviceId, dto);
  }

  @Post(':deviceId/rotate-key')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(200)
  async rotateKey(
    @CurrentUser() user: AuthenticatedUser,
    @Param('deviceId') deviceId: string,
    @Body() dto: RotateDeviceKeyDto,
  ) {
    return this.devicesService.rotateKey(user.id, deviceId, dto);
  }

  @Post(':deviceId/revoke')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(200)
  async revokeDevice(@CurrentUser() user: AuthenticatedUser, @Param('deviceId') deviceId: string) {
    return this.devicesService.revokeDevice(user.id, deviceId);
  }
}
