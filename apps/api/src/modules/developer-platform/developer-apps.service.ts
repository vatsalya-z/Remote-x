import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { RateLimiterService } from '../../common/security/rate-limiter.service';
import { AuditService } from '../audit/audit.service';
import { BillingService } from '../billing/billing.service';
import { OrganizationsService, type OrgActor } from '../organizations/organizations.service';
import { SupabaseService } from '../supabase/supabase.service';
import type {
  AuthorizeCodeDto,
  CreateDeveloperAppDto,
  OauthTokenDto,
  RevokeOauthTokenDto,
} from './developer-platform.dto';
import type {
  DeveloperApplicationView,
  DeveloperAppStatus,
  DeveloperEnvironment,
  PublicApiPrincipal,
  PublicApiScope,
} from './developer-platform.types';

interface DeveloperApplicationRecord extends DeveloperApplicationView {
  clientSecretHash: string;
}

interface AuthCodeRecord {
  codeHashHex: string;
  applicationId: string;
  userId: string;
  organizationId: string | null;
  redirectUri: string;
  scopes: PublicApiScope[];
  codeChallenge: string;
  expiresAt: number;
  usedAt: number | null;
  issuedFamilyId: string | null;
}

interface OauthTokenRecord {
  id: string;
  applicationId: string;
  userId: string;
  organizationId: string | null;
  environment: DeveloperEnvironment;
  accessTokenHashHex: string;
  refreshTokenHashHex: string | null;
  familyId: string;
  scopes: PublicApiScope[];
  accessExpiresAt: number;
  refreshExpiresAt: number | null;
  refreshUsedAt: number | null;
  revokedAt: number | null;
}

const ACCESS_TTL_MS = 15 * 60 * 1000;
const REFRESH_TTL_MS = 7 * 24 * 3600 * 1000;
const CODE_TTL_MS = 60 * 1000;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_LEN = 64;

@Injectable()
export class DeveloperAppsService {
  private readonly appsById = new Map<string, DeveloperApplicationRecord>();
  private readonly appIdByClientId = new Map<string, string>();
  private readonly codesByHash = new Map<string, AuthCodeRecord>();
  private readonly tokensById = new Map<string, OauthTokenRecord>();
  private readonly tokenIdByAccessHash = new Map<string, string>();
  private readonly tokenIdByRefreshHash = new Map<string, string>();
  private readonly monthlyRequests = new Map<string, number>();
  private readonly idempotencyCache = new Map<
    string,
    { status: number; body: unknown; expiresAt: number }
  >();

  constructor(
    @Inject(OrganizationsService) private readonly orgs: OrganizationsService,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(RateLimiterService) private readonly rateLimiter: RateLimiterService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional() @Inject(SupabaseService) private readonly supabase?: SupabaseService,
  ) {}

  // ------------------------------------------------------- app registration

  async createApplication(
    actor: OrgActor,
    dto: CreateDeveloperAppDto,
  ): Promise<{ application: DeveloperApplicationView; clientSecret: string }> {
    if (dto.organizationId) {
      const isManager =
        this.orgs.hasPermission(actor.id, dto.organizationId, 'org.manage') ||
        this.orgs.hasPermission(actor.id, dto.organizationId, 'roles.manage');
      if (!isManager) {
        this.orgs.assertPermission(actor, dto.organizationId, 'org.manage');
      } else {
        // Still enforces org MFA if enabled
        this.orgs.assertPermission(actor, dto.organizationId, 'devices.view');
      }
    }

    const activeApps = [...this.appsById.values()].filter(
      (a) => a.ownerUserId === actor.id && a.status !== 'revoked',
    ).length;
    const entitlements = this.billing.getEntitlementsForUser(actor.id);
    if (activeApps >= entitlements.maxDeveloperApps) {
      throw new ForbiddenException({
        code: 'DEVELOPER_APP_QUOTA_EXCEEDED',
        message: `Current plan allows at most ${entitlements.maxDeveloperApps} active developer application(s).`,
        limit: entitlements.maxDeveloperApps,
      });
    }

    const redirectUris = validateRedirectUris(dto.redirectUris, dto.environment);
    const id = randomUUID();
    const prefixEnv = dto.environment === 'sandbox' ? 'sbx' : 'prd';
    const clientId = `rx_cid_${prefixEnv}_${randomBytes(12).toString('hex')}`;
    const clientSecret = `rx_sec_${prefixEnv}_${randomBytes(24).toString('base64url')}`;
    const secretPrefix = clientSecret.slice(0, 14);
    const clientSecretHash = hashScryptSecret(clientSecret);
    const now = new Date().toISOString();

    const record: DeveloperApplicationRecord = {
      id,
      ownerUserId: actor.id,
      organizationId: dto.organizationId ?? null,
      name: dto.name.trim(),
      description: dto.description?.trim() || null,
      websiteUrl: dto.websiteUrl?.trim() || null,
      environment: dto.environment,
      clientId,
      clientSecretHash,
      secretPrefix,
      redirectUris,
      allowedScopes: [...new Set(dto.allowedScopes)],
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };

    this.appsById.set(id, record);
    this.appIdByClientId.set(clientId, id);

    try {
      await this.supabase?.getAdminClient().from('developer_applications').insert({
        id,
        owner_user_id: actor.id,
        organization_id: record.organizationId,
        name: record.name,
        description: record.description,
        website_url: record.websiteUrl,
        environment: record.environment,
        client_id: clientId,
        client_secret_hash: clientSecretHash,
        secret_prefix: secretPrefix,
        redirect_uris: redirectUris,
        allowed_scopes: record.allowedScopes,
        status: 'active',
      });
    } catch {
      // Safe best-effort
    }

    await this.audit.record({
      actorUserId: actor.id,
      organizationId: record.organizationId,
      action: 'developer.app.create',
      targetType: 'developer_application',
      targetId: id,
      outcome: 'success',
      details: { environment: record.environment, scopes: record.allowedScopes },
    });

    // clientSecret returned ONCE here and never stored in plaintext or retrievable again
    return { application: toPublicView(record), clientSecret };
  }

  listApplications(actor: OrgActor): DeveloperApplicationView[] {
    return [...this.appsById.values()]
      .filter(
        (a) =>
          a.ownerUserId === actor.id ||
          (a.organizationId && this.orgs.hasPermission(actor.id, a.organizationId, 'devices.view')),
      )
      .map(toPublicView);
  }

  async rotateClientSecret(
    actor: OrgActor,
    appId: string,
  ): Promise<{ application: DeveloperApplicationView; clientSecret: string }> {
    const app = this.requireManageableApp(actor, appId);
    const prefixEnv = app.environment === 'sandbox' ? 'sbx' : 'prd';
    const clientSecret = `rx_sec_${prefixEnv}_${randomBytes(24).toString('base64url')}`;
    app.clientSecretHash = hashScryptSecret(clientSecret);
    app.secretPrefix = clientSecret.slice(0, 14);
    app.updatedAt = new Date().toISOString();

    await this.audit.record({
      actorUserId: actor.id,
      organizationId: app.organizationId,
      action: 'developer.app.rotate_secret',
      targetType: 'developer_application',
      targetId: app.id,
      outcome: 'success',
    });

    return { application: toPublicView(app), clientSecret };
  }

  async setApplicationStatus(
    actor: OrgActor,
    appId: string,
    status: DeveloperAppStatus,
  ): Promise<DeveloperApplicationView> {
    const app = this.requireManageableApp(actor, appId);
    app.status = status;
    app.updatedAt = new Date().toISOString();

    if (status !== 'active') {
      const now = Date.now();
      for (const tok of this.tokensById.values()) {
        if (tok.applicationId === app.id && !tok.revokedAt) {
          tok.revokedAt = now;
        }
      }
    }

    await this.audit.record({
      actorUserId: actor.id,
      organizationId: app.organizationId,
      action: `developer.app.status_${status}`,
      targetType: 'developer_application',
      targetId: app.id,
      outcome: 'success',
    });

    return toPublicView(app);
  }

  getApplicationUsage(actor: OrgActor, appId: string) {
    const app = this.requireReadableApp(actor, appId);
    const month = currentMonthKey();
    const used = this.monthlyRequests.get(`${month}:${app.id}`) ?? 0;
    const entitlements = this.billing.getEntitlementsForUser(app.ownerUserId);
    return {
      applicationId: app.id,
      environment: app.environment,
      periodMonth: month,
      requestCount: used,
      monthlyLimit: entitlements.publicApiMonthlyRequests,
      perMinuteLimit: entitlements.publicApiRequestsPerMinute,
    };
  }

  // ------------------------------------------------------------- OAuth 2.0

  async issueAuthorizationCode(actor: OrgActor, dto: AuthorizeCodeDto) {
    await this.rateLimiter.consumeOrThrow(`oauth:authorize:${actor.id}`, 30, 60);
    const app = this.requireActiveAppByClientId(dto.clientId);

    if (dto.codeChallengeMethod !== 'S256') {
      throw new BadRequestException({
        code: 'PKCE_S256_REQUIRED',
        message: 'Authorization Code Flow requires codeChallengeMethod=S256.',
      });
    }
    if (!app.redirectUris.includes(dto.redirectUri)) {
      throw new BadRequestException({
        code: 'INVALID_REDIRECT_URI',
        message: 'Redirect URI is not registered on this application.',
      });
    }
    if (app.organizationId) {
      // Ensure user belongs to the application's organization and satisfies MFA
      this.orgs.assertPermission(actor, app.organizationId, 'devices.view');
    }

    const scopes = assertScopeSubset(dto.scopes, app.allowedScopes);
    const rawCode = `rx_code_${randomBytes(24).toString('base64url')}`;
    const codeHashHex = sha256Hex(rawCode);
    const expiresAt = Date.now() + CODE_TTL_MS;

    this.codesByHash.set(codeHashHex, {
      codeHashHex,
      applicationId: app.id,
      userId: actor.id,
      organizationId: app.organizationId,
      redirectUri: dto.redirectUri,
      scopes,
      codeChallenge: dto.codeChallenge,
      expiresAt,
      usedAt: null,
      issuedFamilyId: null,
    });

    await this.audit.record({
      actorUserId: actor.id,
      organizationId: app.organizationId,
      action: 'oauth.authorize.code_issued',
      targetType: 'developer_application',
      targetId: app.id,
      outcome: 'success',
      details: { scopes },
    });

    return {
      code: rawCode,
      expiresIn: Math.floor(CODE_TTL_MS / 1000),
      redirectUri: dto.redirectUri,
      scopes,
    };
  }

  async exchangeToken(dto: OauthTokenDto) {
    if (dto.grantType === 'password') {
      throw new BadRequestException({
        code: 'UNSUPPORTED_GRANT_TYPE',
        message: 'Resource Owner Password Credentials grant is explicitly disabled.',
      });
    }

    if (dto.grantType === 'authorization_code') {
      return this.exchangeAuthorizationCode(dto);
    }
    if (dto.grantType === 'client_credentials') {
      return this.exchangeClientCredentials(dto);
    }
    if (dto.grantType === 'refresh_token') {
      return this.exchangeRefreshToken(dto);
    }

    throw new BadRequestException({
      code: 'UNSUPPORTED_GRANT_TYPE',
      message: `Unsupported OAuth grant type "${dto.grantType}".`,
    });
  }

  private async exchangeAuthorizationCode(dto: OauthTokenDto) {
    if (!dto.clientId || !dto.code || !dto.redirectUri || !dto.codeVerifier) {
      throw new BadRequestException({
        code: 'INVALID_TOKEN_REQUEST',
        message: 'authorization_code requires clientId, code, redirectUri, and codeVerifier.',
      });
    }
    await this.rateLimiter.consumeOrThrow(`oauth:token:${dto.clientId}`, 40, 60);
    const app = this.requireActiveAppByClientId(dto.clientId);

    if (
      dto.clientSecret !== undefined &&
      !verifyScryptSecret(dto.clientSecret, app.clientSecretHash)
    ) {
      throw new UnauthorizedException({
        code: 'INVALID_CLIENT_CREDENTIALS',
        message: 'Invalid client secret.',
      });
    }

    const rec = this.codesByHash.get(sha256Hex(dto.code));
    if (!rec || rec.applicationId !== app.id) {
      throw new UnauthorizedException({
        code: 'INVALID_AUTHORIZATION_CODE',
        message: 'Authorization code is invalid.',
      });
    }
    if (rec.usedAt !== null) {
      if (rec.issuedFamilyId) {
        this.revokeFamilyOrAppTokens(app.id, rec.issuedFamilyId);
      }
      throw new BadRequestException({
        code: 'AUTHORIZATION_CODE_REPLAYED',
        message: 'Authorization code has already been exchanged.',
      });
    }
    if (rec.expiresAt <= Date.now()) {
      throw new BadRequestException({
        code: 'AUTHORIZATION_CODE_EXPIRED',
        message: 'Authorization code has expired.',
      });
    }
    if (rec.redirectUri !== dto.redirectUri) {
      throw new BadRequestException({
        code: 'REDIRECT_URI_MISMATCH',
        message: 'redirectUri does not match original authorization request.',
      });
    }

    const computedChallenge = createHash('sha256')
      .update(dto.codeVerifier, 'utf8')
      .digest('base64url');
    if (
      computedChallenge.length !== rec.codeChallenge.length ||
      !timingSafeEqual(Buffer.from(computedChallenge), Buffer.from(rec.codeChallenge))
    ) {
      throw new UnauthorizedException({
        code: 'INVALID_PKCE_VERIFIER',
        message: 'PKCE S256 codeVerifier verification failed.',
      });
    }

    rec.usedAt = Date.now();
    const familyId = randomUUID();
    rec.issuedFamilyId = familyId;
    const issued = this.mintTokenPair({
      app,
      userId: rec.userId,
      organizationId: rec.organizationId,
      scopes: rec.scopes,
      familyId,
      withRefreshToken: true,
    });

    await this.audit.record({
      actorUserId: rec.userId,
      organizationId: app.organizationId,
      action: 'oauth.token.authorization_code',
      targetType: 'developer_application',
      targetId: app.id,
      outcome: 'success',
      details: { scopes: rec.scopes },
    });

    return issued;
  }

  private async exchangeClientCredentials(dto: OauthTokenDto) {
    if (!dto.clientId || !dto.clientSecret) {
      throw new UnauthorizedException({
        code: 'INVALID_CLIENT_CREDENTIALS',
        message: 'client_credentials requires clientId and clientSecret.',
      });
    }
    await this.rateLimiter.consumeOrThrow(`oauth:token:${dto.clientId}`, 40, 60);
    const app = this.requireActiveAppByClientId(dto.clientId);
    if (!verifyScryptSecret(dto.clientSecret, app.clientSecretHash)) {
      await this.audit.record({
        actorUserId: app.ownerUserId,
        organizationId: app.organizationId,
        action: 'oauth.token.client_credentials',
        targetType: 'developer_application',
        targetId: app.id,
        outcome: 'denied',
      });
      throw new UnauthorizedException({
        code: 'INVALID_CLIENT_CREDENTIALS',
        message: 'Invalid client credentials.',
      });
    }

    const scopes = assertScopeSubset(dto.scopes ?? app.allowedScopes, app.allowedScopes);
    const issued = this.mintTokenPair({
      app,
      userId: app.ownerUserId,
      organizationId: app.organizationId,
      scopes,
      familyId: randomUUID(),
      withRefreshToken: false,
    });

    await this.audit.record({
      actorUserId: app.ownerUserId,
      organizationId: app.organizationId,
      action: 'oauth.token.client_credentials',
      targetType: 'developer_application',
      targetId: app.id,
      outcome: 'success',
      details: { scopes },
    });

    return issued;
  }

  private async exchangeRefreshToken(dto: OauthTokenDto) {
    if (!dto.refreshToken) {
      throw new BadRequestException({
        code: 'INVALID_TOKEN_REQUEST',
        message: 'refreshToken is required.',
      });
    }
    const tokenId = this.tokenIdByRefreshHash.get(sha256Hex(dto.refreshToken));
    const rec = tokenId ? this.tokensById.get(tokenId) : undefined;
    if (!rec) {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Refresh token is invalid.',
      });
    }
    const app = this.requireActiveAppById(rec.applicationId);
    if (dto.clientId && dto.clientId !== app.clientId) {
      throw new UnauthorizedException({
        code: 'CLIENT_MISMATCH',
        message: 'clientId does not match refresh token issuer.',
      });
    }
    if (
      dto.clientSecret !== undefined &&
      !verifyScryptSecret(dto.clientSecret, app.clientSecretHash)
    ) {
      throw new UnauthorizedException({
        code: 'INVALID_CLIENT_CREDENTIALS',
        message: 'Invalid client secret.',
      });
    }

    if (rec.revokedAt !== null || rec.refreshUsedAt !== null) {
      // Refresh token reuse -> immediately revoke entire rotation family
      this.revokeFamilyOrAppTokens(app.id, rec.familyId);
      await this.audit.record({
        actorUserId: rec.userId,
        organizationId: rec.organizationId,
        action: 'oauth.refresh_reuse_detected',
        targetType: 'developer_application',
        targetId: app.id,
        outcome: 'denied',
        details: { familyId: rec.familyId },
      });
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_REUSE_DETECTED',
        message: 'Refresh token reuse detected; token family has been revoked.',
      });
    }

    if (!rec.refreshExpiresAt || rec.refreshExpiresAt <= Date.now()) {
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_EXPIRED',
        message: 'Refresh token has expired.',
      });
    }

    const scopes = dto.scopes ? assertScopeSubset(dto.scopes, rec.scopes) : rec.scopes;
    rec.refreshUsedAt = Date.now();
    rec.revokedAt = rec.refreshUsedAt;

    const rotated = this.mintTokenPair({
      app,
      userId: rec.userId,
      organizationId: rec.organizationId,
      scopes,
      familyId: rec.familyId,
      withRefreshToken: true,
    });

    await this.audit.record({
      actorUserId: rec.userId,
      organizationId: rec.organizationId,
      action: 'oauth.token.refresh_rotated',
      targetType: 'developer_application',
      targetId: app.id,
      outcome: 'success',
    });

    return rotated;
  }

  async revokeToken(dto: RevokeOauthTokenDto): Promise<{ revoked: true }> {
    const hash = sha256Hex(dto.token);
    const id = this.tokenIdByAccessHash.get(hash) ?? this.tokenIdByRefreshHash.get(hash);
    if (id) {
      const rec = this.tokensById.get(id);
      if (rec) {
        this.revokeFamilyOrAppTokens(rec.applicationId, rec.familyId);
        await this.audit.record({
          actorUserId: rec.userId,
          organizationId: rec.organizationId,
          action: 'oauth.token.revoked',
          targetType: 'developer_application',
          targetId: rec.applicationId,
          outcome: 'success',
        });
      }
    }
    return { revoked: true };
  }

  // ------------------------------------------------ Public API auth & quotas

  async authenticatePublicRequest(
    authorizationHeader: string | undefined,
    requiredScope: PublicApiScope,
  ): Promise<PublicApiPrincipal> {
    if (!authorizationHeader || !authorizationHeader.toLowerCase().startsWith('bearer ')) {
      throw new UnauthorizedException({
        code: 'MISSING_PUBLIC_BEARER_TOKEN',
        message: 'Authorization: Bearer <oauth_access_token> header is required.',
      });
    }
    const raw = authorizationHeader.slice(7).trim();
    const tokenId = this.tokenIdByAccessHash.get(sha256Hex(raw));
    const rec = tokenId ? this.tokensById.get(tokenId) : undefined;
    if (!rec || rec.revokedAt !== null) {
      throw new UnauthorizedException({
        code: 'INVALID_OR_REVOKED_TOKEN',
        message: 'OAuth access token is invalid or revoked.',
      });
    }
    if (rec.accessExpiresAt <= Date.now()) {
      throw new UnauthorizedException({
        code: 'TOKEN_EXPIRED',
        message: 'OAuth access token has expired.',
      });
    }

    const app = this.appsById.get(rec.applicationId);
    if (!app || app.status !== 'active') {
      throw new UnauthorizedException({
        code: 'APPLICATION_INACTIVE',
        message: 'Issuing developer application is suspended or revoked.',
      });
    }

    if (!rec.scopes.includes(requiredScope)) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_SCOPE',
        message: `Missing required OAuth scope "${requiredScope}".`,
        requiredScope,
      });
    }

    const entitlements = this.billing.getEntitlementsForUser(app.ownerUserId);
    await this.rateLimiter.consumeOrThrow(
      `public_api:min:${app.id}`,
      entitlements.publicApiRequestsPerMinute,
      60,
    );

    const monthKey = `${currentMonthKey()}:${app.id}`;
    const used = this.monthlyRequests.get(monthKey) ?? 0;
    if (used >= entitlements.publicApiMonthlyRequests) {
      throw new HttpException(
        {
          code: 'PUBLIC_API_MONTHLY_QUOTA_EXCEEDED',
          message: 'Monthly Public API request quota reached for current billing plan.',
          limit: entitlements.publicApiMonthlyRequests,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.monthlyRequests.set(monthKey, used + 1);

    return {
      tokenId: rec.id,
      applicationId: app.id,
      clientId: app.clientId,
      environment: rec.environment,
      ownerUserId: app.ownerUserId,
      userId: rec.userId,
      organizationId: rec.organizationId,
      scopes: [...rec.scopes],
    };
  }

  getCachedIdempotency<T>(scopeKey: string, key: string | undefined): T | undefined {
    if (!key) return undefined;
    const entry = this.idempotencyCache.get(`${scopeKey}:${key}`);
    if (!entry || entry.expiresAt <= Date.now()) return undefined;
    return entry.body as T;
  }

  setCachedIdempotency(
    scopeKey: string,
    key: string | undefined,
    status: number,
    body: unknown,
  ): void {
    if (!key || key.length > 128) return;
    this.idempotencyCache.set(`${scopeKey}:${key}`, {
      status,
      body,
      expiresAt: Date.now() + 24 * 3600 * 1000,
    });
  }

  // ----------------------------------------------------------------- helpers

  private mintTokenPair(params: {
    app: DeveloperApplicationRecord;
    userId: string;
    organizationId: string | null;
    scopes: PublicApiScope[];
    familyId: string;
    withRefreshToken: boolean;
  }) {
    const now = Date.now();
    const id = randomUUID();
    const accessToken = `rx_at_${randomBytes(32).toString('base64url')}`;
    const accessHash = sha256Hex(accessToken);
    const refreshToken = params.withRefreshToken
      ? `rx_rt_${randomBytes(32).toString('base64url')}`
      : null;
    const refreshHash = refreshToken ? sha256Hex(refreshToken) : null;

    const record: OauthTokenRecord = {
      id,
      applicationId: params.app.id,
      userId: params.userId,
      organizationId: params.organizationId,
      environment: params.app.environment,
      accessTokenHashHex: accessHash,
      refreshTokenHashHex: refreshHash,
      familyId: params.familyId,
      scopes: [...params.scopes],
      accessExpiresAt: now + ACCESS_TTL_MS,
      refreshExpiresAt: params.withRefreshToken ? now + REFRESH_TTL_MS : null,
      refreshUsedAt: null,
      revokedAt: null,
    };

    this.tokensById.set(id, record);
    this.tokenIdByAccessHash.set(accessHash, id);
    if (refreshHash) {
      this.tokenIdByRefreshHash.set(refreshHash, id);
    }

    return {
      tokenType: 'Bearer' as const,
      accessToken,
      expiresIn: Math.floor(ACCESS_TTL_MS / 1000),
      ...(refreshToken ? { refreshToken } : {}),
      scope: params.scopes.join(' '),
      environment: params.app.environment,
    };
  }

  private revokeFamilyOrAppTokens(applicationId: string, familyId: string | null): void {
    const now = Date.now();
    for (const tok of this.tokensById.values()) {
      if (
        tok.applicationId === applicationId &&
        (familyId === null || tok.familyId === familyId) &&
        tok.revokedAt === null
      ) {
        tok.revokedAt = now;
      }
    }
  }

  private requireActiveAppByClientId(clientId: string): DeveloperApplicationRecord {
    const id = this.appIdByClientId.get(clientId);
    if (!id) {
      throw new UnauthorizedException({
        code: 'UNKNOWN_CLIENT',
        message: 'Developer clientId is not registered.',
      });
    }
    return this.requireActiveAppById(id);
  }

  private requireActiveAppById(appId: string): DeveloperApplicationRecord {
    const app = this.appsById.get(appId);
    if (!app) {
      throw new NotFoundException({
        code: 'APPLICATION_NOT_FOUND',
        message: 'Developer application not found.',
      });
    }
    if (app.status !== 'active') {
      throw new UnauthorizedException({
        code: 'APPLICATION_INACTIVE',
        message: `Developer application is ${app.status}.`,
      });
    }
    return app;
  }

  private requireManageableApp(actor: OrgActor, appId: string): DeveloperApplicationRecord {
    const app = this.appsById.get(appId);
    if (!app) {
      throw new NotFoundException({ code: 'APPLICATION_NOT_FOUND', message: 'App not found.' });
    }
    if (app.ownerUserId === actor.id) {
      if (app.organizationId && this.orgs.isMfaEnforced(app.organizationId) && !actor.mfaEnabled) {
        this.orgs.assertPermission(actor, app.organizationId, 'org.manage');
      }
      return app;
    }
    if (app.organizationId) {
      this.orgs.assertPermission(actor, app.organizationId, 'org.manage');
      return app;
    }
    throw new ForbiddenException({
      code: 'FORBIDDEN_APPLICATION_ACCESS',
      message: 'Caller cannot manage this developer application.',
    });
  }

  private requireReadableApp(actor: OrgActor, appId: string): DeveloperApplicationRecord {
    const app = this.appsById.get(appId);
    if (!app) {
      throw new NotFoundException({ code: 'APPLICATION_NOT_FOUND', message: 'App not found.' });
    }
    if (
      app.ownerUserId === actor.id ||
      (app.organizationId && this.orgs.hasPermission(actor.id, app.organizationId, 'devices.view'))
    ) {
      return app;
    }
    throw new ForbiddenException({
      code: 'FORBIDDEN_APPLICATION_ACCESS',
      message: 'Caller cannot view this developer application.',
    });
  }
}

function validateRedirectUris(uris: string[], env: DeveloperEnvironment): string[] {
  const unique = [...new Set(uris.map((u) => u.trim()).filter(Boolean))];
  if (unique.length === 0) {
    throw new BadRequestException({
      code: 'REDIRECT_URI_REQUIRED',
      message: 'At least one redirect URI is required.',
    });
  }
  return unique.map((raw) => {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw new BadRequestException({
        code: 'INVALID_REDIRECT_URI',
        message: `Invalid redirect URI "${raw}".`,
      });
    }
    if (parsed.username || parsed.password || parsed.hash) {
      throw new BadRequestException({
        code: 'INVALID_REDIRECT_URI',
        message: 'Redirect URIs cannot contain credentials or fragments.',
      });
    }
    const host = parsed.hostname.toLowerCase();
    const isLoopback =
      host === '127.0.0.1' || host === '::1' || host === '[::1]' || host === 'localhost';
    if (parsed.protocol === 'https:') {
      if (env === 'production' && isLoopback) {
        throw new BadRequestException({
          code: 'INVALID_REDIRECT_URI',
          message: 'Production applications cannot register localhost redirect URIs.',
        });
      }
      return parsed.toString();
    }
    if (parsed.protocol === 'http:' && env === 'sandbox' && isLoopback) {
      return parsed.toString();
    }
    throw new BadRequestException({
      code: 'HTTPS_REDIRECT_REQUIRED',
      message: 'Redirect URIs must use https:// (http loopback is permitted only in sandbox).',
    });
  });
}

function assertScopeSubset(
  requested: PublicApiScope[],
  allowed: PublicApiScope[],
): PublicApiScope[] {
  const allowedSet = new Set(allowed);
  const unique = [...new Set(requested)];
  if (unique.length === 0) {
    throw new BadRequestException({
      code: 'INVALID_SCOPE',
      message: 'At least one scope required.',
    });
  }
  for (const s of unique) {
    if (!allowedSet.has(s)) {
      throw new ForbiddenException({
        code: 'INVALID_SCOPE',
        message: `Requested scope "${s}" is not enabled on this application.`,
      });
    }
  }
  return unique;
}

function hashScryptSecret(secret: string): string {
  const salt = randomBytes(16);
  const derived = scryptSync(secret, salt, SCRYPT_LEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

function verifyScryptSecret(secret: string, encoded: string): boolean {
  const parts = encoded.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4]!, 'base64');
  const expected = Buffer.from(parts[5]!, 'base64');
  if (!N || !r || !p || salt.length === 0 || expected.length === 0) return false;
  const actual = scryptSync(secret, salt, expected.length, { N, r, p });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function currentMonthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

function toPublicView(rec: DeveloperApplicationRecord): DeveloperApplicationView {
  return {
    id: rec.id,
    ownerUserId: rec.ownerUserId,
    organizationId: rec.organizationId,
    name: rec.name,
    description: rec.description,
    websiteUrl: rec.websiteUrl,
    environment: rec.environment,
    clientId: rec.clientId,
    secretPrefix: rec.secretPrefix,
    redirectUris: [...rec.redirectUris],
    allowedScopes: [...rec.allowedScopes],
    status: rec.status,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
}
