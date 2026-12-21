import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class TimeWindowDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek!: number[];

  @IsInt()
  @Min(0)
  @Max(1439)
  startMinuteUtc!: number;

  @IsInt()
  @Min(1)
  @Max(1440)
  endMinuteUtc!: number;
}

export class EnableUnattendedDto {
  @IsBoolean()
  securityWarningAcknowledged!: boolean;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  credential!: string;

  @IsOptional()
  @IsBoolean()
  requireMfa?: boolean;

  @IsOptional()
  @IsBoolean()
  allowControl?: boolean;

  @IsOptional()
  @IsBoolean()
  allowClipboard?: boolean;

  @IsOptional()
  @IsBoolean()
  allowFileTransfer?: boolean;

  @IsOptional()
  @IsBoolean()
  allowMultiMonitor?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  allowedUserIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  allowedTeamIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(14)
  @ValidateNested({ each: true })
  @Type(() => TimeWindowDto)
  timeWindows?: TimeWindowDto[];
}

export class RotateUnattendedCredentialDto {
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  newCredential!: string;
}

export class RegisterTrustedDeviceDto {
  @IsUUID()
  viewerDeviceUuid!: string;

  @IsInt()
  @Min(1)
  timestampUnix!: number;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  nonce!: string;

  @IsString()
  @MinLength(40)
  @MaxLength(256)
  signatureB64!: string;

  @IsOptional()
  @IsBoolean()
  allowControl?: boolean;

  @IsOptional()
  @IsBoolean()
  allowClipboard?: boolean;

  @IsOptional()
  @IsBoolean()
  allowFileTransfer?: boolean;

  @IsOptional()
  @IsBoolean()
  allowMultiMonitor?: boolean;

  @IsOptional()
  @IsISO8601()
  expiresAt?: string;
}

export class RequestUnattendedTokenDto {
  @IsUUID()
  viewerDeviceUuid!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  credential!: string;

  @IsInt()
  @Min(1)
  timestampUnix!: number;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  nonce!: string;

  @IsString()
  @MinLength(40)
  @MaxLength(256)
  signatureB64!: string;

  @IsOptional()
  @IsBoolean()
  allowControl?: boolean;

  @IsOptional()
  @IsBoolean()
  allowClipboard?: boolean;

  @IsOptional()
  @IsBoolean()
  allowFileTransfer?: boolean;

  @IsOptional()
  @IsBoolean()
  allowMultiMonitor?: boolean;
}

export class RedeemUnattendedTokenDto {
  @IsString()
  @MinLength(20)
  @MaxLength(256)
  authorizationToken!: string;
}

export class HostEmergencyRevokeDto {
  @IsOptional()
  @IsBoolean()
  disableUnattended?: boolean;

  @IsOptional()
  @IsUUID()
  revokeViewerDeviceUuid?: string;
}
