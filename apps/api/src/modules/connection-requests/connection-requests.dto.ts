import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class RequestedCapabilitiesDto {
  @IsBoolean()
  view!: boolean;

  @IsOptional()
  @IsBoolean()
  control?: boolean;

  @IsOptional()
  @IsBoolean()
  clipboard?: boolean;

  @IsOptional()
  @IsBoolean()
  fileTransfer?: boolean;

  @IsOptional()
  @IsBoolean()
  multiMonitor?: boolean;
}

export class CreateConnectionRequestDto {
  @IsString()
  requesterDeviceUuid!: string;

  @IsString()
  targetPublicDeviceId!: string;

  @IsOptional()
  @IsBoolean()
  unattended?: boolean;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(120)
  ttlSeconds?: number;

  @ValidateNested()
  @Type(() => RequestedCapabilitiesDto)
  requestedCapabilities!: RequestedCapabilitiesDto;
}

export class RespondConnectionRequestDto {
  @IsIn(['approve', 'reject'])
  decision!: 'approve' | 'reject';

  @IsOptional()
  @ValidateNested()
  @Type(() => RequestedCapabilitiesDto)
  grantedCapabilities?: RequestedCapabilitiesDto;
}
