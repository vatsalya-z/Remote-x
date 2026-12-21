import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Min,
} from 'class-validator';

export class RegisterDeviceDto {
  @IsString()
  @Length(40, 128)
  publicKeyB64!: string;

  @IsString()
  @Length(1, 64)
  keyId!: string;

  @IsString()
  @Length(1, 80)
  deviceName!: string;

  @IsIn(['windows', 'macos', 'linux'])
  os!: 'windows' | 'macos' | 'linux';

  @IsString()
  @MaxLength(64)
  osVersion!: string;

  @IsIn(['x86_64', 'arm64'])
  arch!: 'x86_64' | 'arm64';

  @IsString()
  @MaxLength(32)
  appVersion!: string;

  @IsOptional()
  @IsString()
  organizationId?: string;

  @IsInt()
  @Min(1)
  timestampUnix!: number;

  @IsString()
  @Length(8, 128)
  nonce!: string;

  @IsString()
  @Length(64, 160)
  signatureB64!: string;
}

export class UpdateDeviceDto {
  @IsOptional()
  @IsString()
  @Length(1, 80)
  deviceName?: string;

  @IsOptional()
  @IsBoolean()
  allowIncomingInteractive?: boolean;

  @IsOptional()
  @IsBoolean()
  allowUnattendedAccess?: boolean;

  @IsOptional()
  @IsBoolean()
  defaultAllowControl?: boolean;

  @IsOptional()
  @IsBoolean()
  defaultAllowClipboard?: boolean;

  @IsOptional()
  @IsBoolean()
  defaultAllowFileTransfer?: boolean;
}

export class RotateDeviceKeyDto {
  @IsString()
  @Length(40, 128)
  newPublicKeyB64!: string;

  @IsString()
  @Length(1, 64)
  newKeyId!: string;

  @IsInt()
  @Min(1)
  timestampUnix!: number;

  @IsString()
  @Length(8, 128)
  nonce!: string;

  @IsString()
  @Length(64, 160)
  signatureB64!: string;
}
