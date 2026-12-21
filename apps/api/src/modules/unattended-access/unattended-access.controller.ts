import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, SupabaseAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  EnableUnattendedDto,
  HostEmergencyRevokeDto,
  RedeemUnattendedTokenDto,
  RegisterTrustedDeviceDto,
  RequestUnattendedTokenDto,
  RotateUnattendedCredentialDto,
} from './unattended-access.dto';
import { UnattendedAccessService } from './unattended-access.service';

@Controller('unattended-access')
@UseGuards(SupabaseAuthGuard)
export class UnattendedAccessController {
  constructor(
    @Inject(UnattendedAccessService) private readonly unattended: UnattendedAccessService,
  ) {}

  @Get('devices')
  listEnabledDevices(@CurrentUser() user: AuthenticatedUser) {
    return { items: this.unattended.listEnabledDevices(user) };
  }

  @Put('devices/:hostDeviceUuid')
  enableUnattendedAccess(
    @CurrentUser() user: AuthenticatedUser,
    @Param('hostDeviceUuid', ParseUUIDPipe) hostDeviceUuid: string,
    @Body() dto: EnableUnattendedDto,
  ) {
    return this.unattended.enableUnattendedAccess(user, hostDeviceUuid, dto);
  }

  @Delete('devices/:hostDeviceUuid')
  disableUnattendedAccess(
    @CurrentUser() user: AuthenticatedUser,
    @Param('hostDeviceUuid', ParseUUIDPipe) hostDeviceUuid: string,
  ) {
    return this.unattended.disableUnattendedAccess(user, hostDeviceUuid);
  }

  @Post('devices/:hostDeviceUuid/rotate-credential')
  @HttpCode(200)
  rotateCredential(
    @CurrentUser() user: AuthenticatedUser,
    @Param('hostDeviceUuid', ParseUUIDPipe) hostDeviceUuid: string,
    @Body() dto: RotateUnattendedCredentialDto,
  ) {
    return this.unattended.rotateCredential(user, hostDeviceUuid, dto);
  }

  @Get('devices/:hostDeviceUuid/trusted-devices')
  listTrustedDevices(
    @CurrentUser() user: AuthenticatedUser,
    @Param('hostDeviceUuid', ParseUUIDPipe) hostDeviceUuid: string,
  ) {
    return { items: this.unattended.listTrustedDevices(user, hostDeviceUuid) };
  }

  @Post('devices/:hostDeviceUuid/trusted-devices')
  registerTrustedDevice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('hostDeviceUuid', ParseUUIDPipe) hostDeviceUuid: string,
    @Body() dto: RegisterTrustedDeviceDto,
  ) {
    return this.unattended.registerTrustedDevice(user, hostDeviceUuid, dto);
  }

  @Delete('devices/:hostDeviceUuid/trusted-devices/:viewerDeviceUuid')
  revokeTrustedDevice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('hostDeviceUuid', ParseUUIDPipe) hostDeviceUuid: string,
    @Param('viewerDeviceUuid', ParseUUIDPipe) viewerDeviceUuid: string,
  ) {
    return this.unattended.revokeTrustedDevice(user, hostDeviceUuid, viewerDeviceUuid);
  }

  @Post('devices/:hostDeviceUuid/authorize')
  @HttpCode(200)
  requestAuthorizationToken(
    @CurrentUser() user: AuthenticatedUser,
    @Param('hostDeviceUuid', ParseUUIDPipe) hostDeviceUuid: string,
    @Body() dto: RequestUnattendedTokenDto,
  ) {
    return this.unattended.requestAuthorizationToken(user, hostDeviceUuid, dto);
  }

  @Post('sessions/redeem')
  @HttpCode(200)
  redeemAuthorizationToken(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RedeemUnattendedTokenDto,
  ) {
    return this.unattended.redeemAuthorizationToken(user, dto);
  }

  @Post('devices/:hostDeviceUuid/emergency-revoke')
  @HttpCode(200)
  hostEmergencyRevoke(
    @CurrentUser() user: AuthenticatedUser,
    @Param('hostDeviceUuid', ParseUUIDPipe) hostDeviceUuid: string,
    @Body() dto: HostEmergencyRevokeDto,
  ) {
    return this.unattended.hostEmergencyRevoke(user, hostDeviceUuid, dto);
  }
}
