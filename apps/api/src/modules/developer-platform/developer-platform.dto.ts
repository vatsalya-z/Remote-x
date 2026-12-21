import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  PUBLIC_API_SCOPES,
  WEBHOOK_EVENT_TYPES,
  type DeveloperAppStatus,
  type DeveloperEnvironment,
  type PublicApiScope,
  type WebhookEventType,
} from './developer-platform.types';

export class CreateDeveloperAppDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true, require_tld: false })
  @MaxLength(300)
  websiteUrl?: string;

  @IsIn(['sandbox', 'production'])
  environment!: DeveloperEnvironment;

  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  redirectUris!: string[];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(PUBLIC_API_SCOPES.length)
  @IsIn(PUBLIC_API_SCOPES as unknown as string[], { each: true })
  allowedScopes!: PublicApiScope[];
}

export class SetAppStatusDto {
  @IsIn(['active', 'suspended', 'revoked'])
  status!: DeveloperAppStatus;
}

export class AuthorizeCodeDto {
  @IsString()
  @Length(8, 128)
  clientId!: string;

  @IsString()
  @MaxLength(512)
  redirectUri!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(PUBLIC_API_SCOPES.length)
  @IsIn(PUBLIC_API_SCOPES as unknown as string[], { each: true })
  scopes!: PublicApiScope[];

  @IsString()
  @Length(43, 128)
  codeChallenge!: string;

  @IsIn(['S256'])
  codeChallengeMethod!: 'S256';
}

export class OauthTokenDto {
  @IsString()
  @MaxLength(64)
  grantType!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  clientId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  clientSecret?: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  redirectUri?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  codeVerifier?: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  refreshToken?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(PUBLIC_API_SCOPES.length)
  @IsIn(PUBLIC_API_SCOPES as unknown as string[], { each: true })
  scopes?: PublicApiScope[];
}

export class RevokeOauthTokenDto {
  @IsString()
  @MinLength(16)
  @MaxLength(256)
  token!: string;
}

export class PublicRenameDeviceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  deviceName!: string;
}

export class CreateWebhookDto {
  @IsString()
  @MaxLength(512)
  targetUrl!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(WEBHOOK_EVENT_TYPES.length)
  @IsIn(WEBHOOK_EVENT_TYPES as unknown as string[], { each: true })
  events!: WebhookEventType[];
}

export class UpdateWebhookDto {
  @IsOptional()
  @IsString()
  @MaxLength(512)
  targetUrl?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(WEBHOOK_EVENT_TYPES.length)
  @IsIn(WEBHOOK_EVENT_TYPES as unknown as string[], { each: true })
  events?: WebhookEventType[];

  @IsOptional()
  @IsIn(['active', 'disabled'])
  status?: 'active' | 'disabled';
}

export class SimulateSandboxWebhookDto {
  @IsIn(WEBHOOK_EVENT_TYPES as unknown as string[])
  eventType!: WebhookEventType;

  @IsOptional()
  @Matches(/^[a-zA-Z0-9._-]{1,64}$/)
  deviceId?: string;
}
