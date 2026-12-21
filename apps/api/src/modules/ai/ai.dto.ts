import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class HealthSnapshotDto {
  @IsInt()
  @Min(1)
  @Max(1)
  schemaVersion!: number;

  @IsInt()
  @Min(1)
  collectedAtUnix!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  cpuUsagePercent?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  logicalCpuCount?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  memoryTotalBytes?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  memoryAvailableBytes?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  systemVolumeTotalBytes?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  systemVolumeAvailableBytes?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  osName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  osVersion?: string | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  uptimeSeconds?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  rttMs?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  packetLossPercent?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(32)
  @IsString({ each: true })
  unavailableMetrics?: string[];

  @IsOptional()
  @IsBoolean()
  includeAiExplanation?: boolean;
}

export class ConnectionTelemetryDto {
  @IsOptional()
  @IsIn(['new', 'checking', 'connected', 'completed', 'failed', 'disconnected', 'closed'])
  iceState?: 'new' | 'checking' | 'connected' | 'completed' | 'failed' | 'disconnected' | 'closed';

  @IsOptional()
  @IsIn(['host', 'srflx', 'prflx', 'relay', 'unknown'])
  candidateType?: 'host' | 'srflx' | 'prflx' | 'relay' | 'unknown';

  @IsOptional()
  @IsBoolean()
  stunReachable?: boolean;

  @IsOptional()
  @IsBoolean()
  turnActive?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  rttMs?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  packetLossPercent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  jitterMs?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  bitrateKbps?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  fps?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  encodeLatencyMs?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  decodeLatencyMs?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  reconnectCount?: number;

  @IsOptional()
  @IsUUID()
  deviceUuid?: string;

  @IsOptional()
  @IsBoolean()
  includeAiExplanation?: boolean;
}

export class TroubleshootRequestDto {
  @IsString()
  @MinLength(4)
  @MaxLength(1000)
  question!: string;

  @IsBoolean()
  consentToInspectDiagnostics!: boolean;

  @IsOptional()
  @IsUUID()
  deviceUuid?: string;

  @IsOptional()
  @IsIn(['windows', 'macos', 'linux'])
  os?: 'windows' | 'macos' | 'linux';

  @IsOptional()
  @ValidateNested()
  @Type(() => ConnectionTelemetryDto)
  telemetry?: ConnectionTelemetryDto;

  @IsOptional()
  @IsBoolean()
  includeAiExplanation?: boolean;
}
