import {
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedRequest } from '../auth/auth.guard';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class AdminGuard implements CanActivate {
  private readonly adminEmails: Set<string>;

  constructor(
    @Optional() @Inject(ConfigService) config?: ConfigService,
    @Optional() @Inject(AuditService) private readonly audit?: AuditService,
  ) {
    const list = config?.get<string[]>('ADMIN_USER_EMAILS') ?? [];
    this.adminEmails = new Set(list.map((e) => e.toLowerCase()));
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = req.user;
    if (!user) {
      throw new ForbiddenException({
        code: 'ADMIN_ACCESS_REQUIRED',
        message: 'Authenticated admin user required.',
      });
    }

    if (!this.adminEmails.has(user.email.toLowerCase())) {
      await this.audit?.record({
        actorUserId: user.id,
        action: 'admin.access.attempt',
        outcome: 'denied',
        details: { reason: 'not_in_admin_allowlist' },
      });
      throw new ForbiddenException({
        code: 'ADMIN_ACCESS_REQUIRED',
        message: 'Account does not hold internal operator privileges.',
      });
    }

    if (!user.mfaEnabled) {
      await this.audit?.record({
        actorUserId: user.id,
        action: 'admin.access.attempt',
        outcome: 'denied',
        details: { reason: 'mfa_not_verified' },
      });
      throw new ForbiddenException({
        code: 'ADMIN_MFA_REQUIRED',
        message: 'Verified MFA factor is mandatory for internal admin operations.',
      });
    }

    return true;
  }
}
