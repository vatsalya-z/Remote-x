import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { RateLimiterService } from '../../common/security/rate-limiter.service';
import { AuditService } from '../audit/audit.service';
import { SupabaseService } from '../supabase/supabase.service';
import type {
  LoginDto,
  PasswordResetDto,
  RefreshTokenDto,
  RegisterDto,
  VerifyMfaDto,
} from './auth.dto';

export interface AuthenticatedUser {
  id: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  status: 'active' | 'suspended' | 'deleted';
  accessToken: string;
}

@Injectable()
export class AuthService {
  private readonly profileCache = new Map<
    string,
    {
      id: string;
      email: string;
      displayName: string;
      emailVerified: boolean;
      mfaEnabled: boolean;
      status: 'active' | 'suspended' | 'deleted';
    }
  >();

  constructor(
    @Inject(SupabaseService) private readonly supabase: SupabaseService,
    @Inject(RateLimiterService) private readonly rateLimiter: RateLimiterService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async verifyAccessToken(token: string): Promise<AuthenticatedUser> {
    if (!token || !token.trim()) {
      throw new UnauthorizedException({
        code: 'MISSING_AUTH_TOKEN',
        message: 'Bearer access token is required.',
      });
    }
    const cleanToken = token.trim();
    const { data, error } = await this.supabase.getPublicClient().auth.getUser(cleanToken);
    if (error || !data?.user) {
      throw new UnauthorizedException({
        code: 'INVALID_OR_EXPIRED_TOKEN',
        message: 'Access token is invalid, expired, or revoked.',
      });
    }

    const user = data.user;
    const cached = this.profileCache.get(user.id);
    const displayName =
      cached?.displayName ??
      (typeof user.user_metadata?.display_name === 'string' &&
      user.user_metadata.display_name.trim()
        ? user.user_metadata.display_name.trim()
        : (user.email ?? 'RemoteX User').split('@')[0]);

    const status = cached?.status ?? 'active';
    if (status !== 'active') {
      throw new UnauthorizedException({
        code: 'ACCOUNT_DISABLED',
        message: 'User account is suspended or deleted.',
      });
    }

    const mfaEnabled =
      cached?.mfaEnabled ??
      (Array.isArray((user as { factors?: Array<{ status?: string }> }).factors)
        ? Boolean(
            (user as { factors?: Array<{ status?: string }> }).factors?.some(
              (f) => f.status === 'verified',
            ),
          )
        : false);

    return {
      id: user.id,
      email: user.email ?? '',
      displayName,
      emailVerified: Boolean(user.email_confirmed_at),
      mfaEnabled,
      status,
      accessToken: cleanToken,
    };
  }

  async register(dto: RegisterDto, clientKey: string) {
    await this.rateLimiter.consumeOrThrow(`auth:register:${clientKey}`, 5, 60);
    const email = dto.email.trim().toLowerCase();

    const { data, error } = await this.supabase.getPublicClient().auth.signUp({
      email,
      password: dto.password,
      options: {
        data: {
          display_name: dto.displayName.trim(),
        },
      },
    });

    if (error) {
      if (error.message.toLowerCase().includes('already')) {
        throw new ConflictException({ code: 'EMAIL_EXISTS', message: 'Email already registered.' });
      }
      throw new BadRequestException({ code: 'REGISTER_FAILED', message: error.message });
    }

    const userId = data.user?.id;
    if (userId) {
      this.profileCache.set(userId, {
        id: userId,
        email,
        displayName: dto.displayName.trim(),
        emailVerified: Boolean(data.user?.email_confirmed_at),
        mfaEnabled: false,
        status: 'active',
      });

      try {
        await this.supabase
          .getAdminClient()
          .from('users')
          .upsert(
            {
              id: userId,
              email,
              display_name: dto.displayName.trim(),
              email_verified_at: data.user?.email_confirmed_at ?? null,
              password_hash: 'managed_by_supabase_auth',
              status: 'active',
            },
            { onConflict: 'id' },
          );
      } catch {
        // Non-fatal if DB migration 0002 is pending
      }

      await this.audit.record({
        actorUserId: userId,
        action: 'auth.register',
        targetType: 'user',
        targetId: userId,
        outcome: 'success',
      });
    }

    return {
      user: {
        id: userId ?? '',
        email,
        displayName: dto.displayName.trim(),
        emailVerified: Boolean(data.user?.email_confirmed_at),
        mfaEnabled: false,
      },
      requiresEmailVerification: !data.session,
      session: data.session
        ? {
            accessToken: data.session.access_token,
            refreshToken: data.session.refresh_token,
            expiresAt: data.session.expires_at ?? null,
          }
        : null,
    };
  }

  async login(dto: LoginDto, clientKey: string) {
    const email = dto.email.trim().toLowerCase();
    await this.rateLimiter.consumeOrThrow(`auth:login:${clientKey}:${email}`, 10, 900);

    const { data, error } = await this.supabase.getPublicClient().auth.signInWithPassword({
      email,
      password: dto.password,
    });

    if (error || !data?.user || !data?.session) {
      await this.audit.record({
        action: 'auth.login',
        outcome: 'denied',
        details: { reason: 'invalid_credentials' },
      });
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    const displayName =
      typeof data.user.user_metadata?.display_name === 'string'
        ? data.user.user_metadata.display_name
        : email.split('@')[0];

    this.profileCache.set(data.user.id, {
      id: data.user.id,
      email,
      displayName,
      emailVerified: Boolean(data.user.email_confirmed_at),
      mfaEnabled: false,
      status: 'active',
    });

    await this.audit.record({
      actorUserId: data.user.id,
      action: 'auth.login',
      targetType: 'user',
      targetId: data.user.id,
      outcome: 'success',
    });

    return {
      user: {
        id: data.user.id,
        email,
        displayName,
        emailVerified: Boolean(data.user.email_confirmed_at),
        mfaEnabled: false,
      },
      session: {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresAt: data.session.expires_at ?? null,
      },
    };
  }

  async refresh(dto: RefreshTokenDto, clientKey: string) {
    await this.rateLimiter.consumeOrThrow(`auth:refresh:${clientKey}`, 30, 60);
    const { data, error } = await this.supabase.getPublicClient().auth.refreshSession({
      refresh_token: dto.refreshToken,
    });
    if (error || !data?.session) {
      throw new UnauthorizedException({
        code: 'REFRESH_FAILED',
        message: 'Refresh token is invalid or expired.',
      });
    }
    return {
      session: {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresAt: data.session.expires_at ?? null,
      },
    };
  }

  async logout(user: AuthenticatedUser): Promise<{ revoked: true }> {
    try {
      const scoped = this.supabase.createUserScopedClient(user.accessToken);
      await scoped.auth.signOut();
    } catch {
      // Proceed to audit event cleanly
    }
    await this.audit.record({
      actorUserId: user.id,
      action: 'auth.logout',
      targetType: 'user',
      targetId: user.id,
      outcome: 'success',
    });
    return { revoked: true };
  }

  async requestPasswordReset(dto: PasswordResetDto, clientKey: string) {
    await this.rateLimiter.consumeOrThrow(`auth:pwreset:${clientKey}`, 5, 300);
    const { error } = await this.supabase
      .getPublicClient()
      .auth.resetPasswordForEmail(dto.email.trim().toLowerCase());
    if (error) {
      throw new BadRequestException({ code: 'PASSWORD_RESET_FAILED', message: error.message });
    }
    return { sent: true };
  }

  async enrollTotpMfa(user: AuthenticatedUser) {
    await this.rateLimiter.consumeOrThrow(`auth:mfa:enroll:${user.id}`, 5, 3600);
    const scoped = this.supabase.createUserScopedClient(user.accessToken);
    const { data, error } = await scoped.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'RemoteX Authenticator',
    });
    if (error || !data) {
      throw new BadRequestException({
        code: 'MFA_ENROLL_FAILED',
        message: error?.message ?? 'Unable to enroll TOTP MFA factor.',
      });
    }
    return {
      factorId: data.id,
      type: data.type,
      totpUri: data.totp?.uri ?? '',
      qrCodeSvg: data.totp?.qr_code ?? '',
    };
  }

  async verifyTotpMfa(user: AuthenticatedUser, dto: VerifyMfaDto) {
    await this.rateLimiter.consumeOrThrow(`auth:mfa:verify:${user.id}`, 10, 300);
    const scoped = this.supabase.createUserScopedClient(user.accessToken);

    let challengeId = dto.challengeId;
    if (!challengeId) {
      const chRes = await scoped.auth.mfa.challenge({ factorId: dto.factorId });
      if (chRes.error || !chRes.data) {
        throw new BadRequestException({
          code: 'MFA_CHALLENGE_FAILED',
          message: chRes.error?.message ?? 'Unable to create MFA challenge.',
        });
      }
      challengeId = chRes.data.id;
    }

    const { data, error } = await scoped.auth.mfa.verify({
      factorId: dto.factorId,
      challengeId,
      code: dto.code,
    });
    if (error || !data) {
      await this.audit.record({
        actorUserId: user.id,
        action: 'auth.mfa.verify',
        outcome: 'denied',
      });
      throw new UnauthorizedException({
        code: 'INVALID_MFA',
        message: error?.message ?? 'Invalid TOTP verification code.',
      });
    }

    const existing = this.profileCache.get(user.id);
    if (existing) {
      existing.mfaEnabled = true;
    }

    await this.audit.record({
      actorUserId: user.id,
      action: 'auth.mfa.verify',
      outcome: 'success',
    });

    return {
      verified: true,
      accessToken: data.access_token ?? null,
      refreshToken: data.refresh_token ?? null,
    };
  }

  getCachedProfile(userId: string) {
    return this.profileCache.get(userId);
  }

  updateCachedDisplayName(userId: string, displayName: string): void {
    const existing = this.profileCache.get(userId);
    if (existing) {
      existing.displayName = displayName;
    }
  }
}
