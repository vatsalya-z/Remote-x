import { Body, Controller, Get, HttpCode, Inject, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, SupabaseAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { CreateConnectionRequestDto, RespondConnectionRequestDto } from './connection-requests.dto';
import { ConnectionRequestsService } from './connection-requests.service';

@Controller('sessions')
@UseGuards(SupabaseAuthGuard)
export class ConnectionRequestsController {
  constructor(
    @Inject(ConnectionRequestsService)
    private readonly requestsService: ConnectionRequestsService,
  ) {}

  @Post('request')
  @HttpCode(202)
  async createRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateConnectionRequestDto,
  ) {
    return this.requestsService.createRequest(user.id, dto);
  }

  @Get('requests/incoming')
  listIncoming(@CurrentUser() user: AuthenticatedUser) {
    return { items: this.requestsService.listIncomingPendingForHost(user.id) };
  }

  @Get('requests/:requestId')
  getOne(@CurrentUser() user: AuthenticatedUser, @Param('requestId') requestId: string) {
    return this.requestsService.getRequestForUser(user.id, requestId);
  }

  @Post('requests/:requestId/respond')
  @HttpCode(200)
  async respond(
    @CurrentUser() user: AuthenticatedUser,
    @Param('requestId') requestId: string,
    @Body() dto: RespondConnectionRequestDto,
  ) {
    return this.requestsService.respondToRequest(user.id, requestId, dto);
  }

  @Post('requests/:requestId/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() user: AuthenticatedUser, @Param('requestId') requestId: string) {
    return this.requestsService.cancelRequest(user.id, requestId);
  }
}
