import { Body, Controller, HttpCode, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { CurrentUser, SupabaseAuthGuard, type AuthenticatedRequest } from './auth.guard';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { LoginDto, PasswordResetDto, RefreshTokenDto, RegisterDto, VerifyMfaDto } from './auth.dto';
import { AuthService, type AuthenticatedUser } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Post('register')
  async register(@Body() dto: RegisterDto, @Req() req: AuthenticatedRequest) {
    return this.authService.register(dto, req.ip ?? 'unknown');
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() req: AuthenticatedRequest) {
    return this.authService.login(dto, req.ip ?? 'unknown');
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Body() dto: RefreshTokenDto, @Req() req: AuthenticatedRequest) {
    return this.authService.refresh(dto, req.ip ?? 'unknown');
  }

  @Post('logout')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(200)
  async logout(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.logout(user);
  }

  @Post('password-reset')
  @HttpCode(200)
  async passwordReset(@Body() dto: PasswordResetDto, @Req() req: AuthenticatedRequest) {
    return this.authService.requestPasswordReset(dto, req.ip ?? 'unknown');
  }

  @Post('mfa/enroll')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(200)
  async enrollMfa(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.enrollTotpMfa(user);
  }

  @Post('mfa/verify')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(200)
  async verifyMfa(@CurrentUser() user: AuthenticatedUser, @Body() dto: VerifyMfaDto) {
    return this.authService.verifyTotpMfa(user, dto);
  }
}
