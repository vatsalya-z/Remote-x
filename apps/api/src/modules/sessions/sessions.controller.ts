import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, SupabaseAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
import { SessionsService, type SessionStatus } from './sessions.service';

export class TerminateSessionDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  reason?: string;
}

export class RefreshTurnDto {
  @IsOptional()
  @IsString()
  deviceUuid?: string;
}

@Controller('sessions')
@UseGuards(SupabaseAuthGuard)
export class SessionsController {
  constructor(@Inject(SessionsService) private readonly sessionsService: SessionsService) {}

  @Get()
  listHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limitRaw?: string,
    @Query('offset') offsetRaw?: string,
    @Query('status') status?: SessionStatus,
  ) {
    const limit = limitRaw ? Number(limitRaw) : 25;
    const offset = offsetRaw ? Number(offsetRaw) : 0;
    return this.sessionsService.listHistoryForUser(user.id, {
      limit: Number.isFinite(limit) ? limit : 25,
      offset: Number.isFinite(offset) ? offset : 0,
      status,
    });
  }

  @Get(':sessionId')
  getSession(@CurrentUser() user: AuthenticatedUser, @Param('sessionId') sessionId: string) {
    return this.sessionsService.getSessionForUser(sessionId, user.id);
  }

  @Post(':sessionId/turn-credentials')
  @HttpCode(200)
  refreshTurn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
    @Body() dto: RefreshTurnDto,
  ) {
    return this.sessionsService.refreshTurnForParticipant(sessionId, user.id, dto?.deviceUuid);
  }

  @Post(':sessionId/terminate')
  @HttpCode(200)
  async terminate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
    @Body() dto: TerminateSessionDto,
  ) {
    return this.sessionsService.terminateSessionByUser(
      sessionId,
      user.id,
      dto?.reason ?? 'user_disconnect',
    );
  }
}
