import { Body, Controller, Get, Inject, Patch, Query, UseGuards } from '@nestjs/common';
import { IsString, Length } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, SupabaseAuthGuard } from '../auth/auth.guard';
import { AuthService, type AuthenticatedUser } from '../auth/auth.service';
import { SupabaseService } from '../supabase/supabase.service';

export class UpdateProfileDto {
  @IsString()
  @Length(2, 80)
  displayName!: string;
}

@Controller('account')
@UseGuards(SupabaseAuthGuard)
export class UsersController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Inject(SupabaseService) private readonly supabase: SupabaseService,
  ) {}

  @Get('me')
  async getMe(@CurrentUser() user: AuthenticatedUser) {
    const cached = this.authService.getCachedProfile(user.id);
    return {
      id: user.id,
      email: user.email,
      displayName: cached?.displayName ?? user.displayName,
      emailVerified: user.emailVerified,
      mfaEnabled: cached?.mfaEnabled ?? user.mfaEnabled,
      status: user.status,
    };
  }

  @Patch('me')
  async updateMe(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateProfileDto) {
    const cleanName = dto.displayName.trim();
    this.authService.updateCachedDisplayName(user.id, cleanName);
    try {
      await this.supabase
        .getAdminClient()
        .from('users')
        .update({ display_name: cleanName })
        .eq('id', user.id);
    } catch {
      // Non-fatal if DB row does not exist yet
    }
    await this.auditService.record({
      actorUserId: user.id,
      action: 'account.profile.update',
      targetType: 'user',
      targetId: user.id,
      outcome: 'success',
    });
    return {
      id: user.id,
      email: user.email,
      displayName: cleanName,
      emailVerified: user.emailVerified,
      mfaEnabled: user.mfaEnabled,
      status: user.status,
    };
  }

  @Get('audit-logs')
  getAuditLogs(@CurrentUser() user: AuthenticatedUser, @Query('limit') limitRaw?: string) {
    const limit = Number(limitRaw ?? '50');
    return {
      items: this.auditService.listForUser(user.id, Number.isFinite(limit) ? limit : 50),
    };
  }
}
