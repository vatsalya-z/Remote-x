import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateDeviceGroupDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsUUID()
  assignedTeamId?: string;
}

export class UpdateDeviceGroupDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsUUID()
  assignedTeamId?: string;
}

export class DeleteDeviceGroupDto {
  @IsOptional()
  @IsBoolean()
  confirm?: boolean;

  @IsOptional()
  @IsUUID()
  reassignToGroupId?: string;
}

export class DeviceSelectionDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  deviceUuids!: string[];
}

export class AssignDevicesDto extends DeviceSelectionDto {
  @IsOptional()
  @IsUUID()
  groupId?: string;
}

export class BulkRevokeDto extends DeviceSelectionDto {
  @IsString()
  @MaxLength(64)
  confirmation!: string;
}

export class BulkPolicyDto extends DeviceSelectionDto {
  @IsBoolean()
  confirm!: boolean;

  @IsOptional()
  @IsBoolean()
  allowIncomingInteractive?: boolean;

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

export class RenameOrgDeviceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  deviceName!: string;
}

export class InventoryQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  search?: string;

  @IsOptional()
  @IsIn(['windows', 'macos', 'linux'])
  os?: 'windows' | 'macos' | 'linux';

  @IsOptional()
  @IsUUID()
  groupId?: string;

  @IsOptional()
  @IsIn(['online', 'offline', 'revoked'])
  status?: 'online' | 'offline' | 'revoked';
}
