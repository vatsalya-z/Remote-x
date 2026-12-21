import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, SupabaseAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  AcceptInvitationDto,
  AssignRoleDto,
  CreateOrganizationDto,
  CreateTeamDto,
  InviteMemberDto,
  UpdateOrganizationDto,
} from './organizations.dto';
import { OrganizationsService } from './organizations.service';

@Controller('organizations')
@UseGuards(SupabaseAuthGuard)
export class OrganizationsController {
  constructor(
    @Inject(OrganizationsService) private readonly orgs: OrganizationsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateOrganizationDto) {
    return this.orgs.createOrganization(user, dto);
  }

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return { items: this.orgs.listOrganizationsForUser(user.id) };
  }

  @Post('invitations/accept')
  @HttpCode(200)
  accept(@CurrentUser() user: AuthenticatedUser, @Body() dto: AcceptInvitationDto) {
    return this.orgs.acceptInvitation(user, dto.invitationId, dto.token);
  }

  @Get(':orgId')
  get(@CurrentUser() user: AuthenticatedUser, @Param('orgId', ParseUUIDPipe) orgId: string) {
    return this.orgs.getOrganizationForMember(user, orgId);
  }

  @Patch(':orgId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Body() dto: UpdateOrganizationDto,
  ) {
    return this.orgs.updateOrganization(user, orgId, dto);
  }

  @Get(':orgId/members')
  members(@CurrentUser() user: AuthenticatedUser, @Param('orgId', ParseUUIDPipe) orgId: string) {
    return { items: this.orgs.listMembers(user, orgId) };
  }

  @Post(':orgId/invitations')
  invite(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Body() dto: InviteMemberDto,
  ) {
    return this.orgs.inviteMember(user, orgId, dto);
  }

  @Put(':orgId/members/:userId/role')
  assignRole(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: AssignRoleDto,
  ) {
    return this.orgs.assignRole(user, orgId, userId, dto.role);
  }

  @Delete(':orgId/members/:userId')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    await this.orgs.removeMember(user, orgId, userId);
  }

  @Get(':orgId/teams')
  teams(@CurrentUser() user: AuthenticatedUser, @Param('orgId', ParseUUIDPipe) orgId: string) {
    return { items: this.orgs.listTeams(user, orgId) };
  }

  @Post(':orgId/teams')
  async createTeam(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Body() dto: CreateTeamDto,
  ) {
    const team = await this.orgs.createTeam(user, orgId, dto.name);
    return { ...team, memberUserIds: [...team.memberUserIds] };
  }

  @Put('teams/:teamId/members/:userId')
  @HttpCode(204)
  async addTeamMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('teamId', ParseUUIDPipe) teamId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    await this.orgs.setTeamMember(user, teamId, userId, true);
  }

  @Delete('teams/:teamId/members/:userId')
  @HttpCode(204)
  async removeTeamMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('teamId', ParseUUIDPipe) teamId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    await this.orgs.setTeamMember(user, teamId, userId, false);
  }

  /** Organization activity (metadata-only audit events). Requires `activity.view`. */
  @Get(':orgId/activity')
  activity(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orgId', ParseUUIDPipe) orgId: string,
    @Query('limit') limit?: string,
  ) {
    this.orgs.assertPermission(user, orgId, 'activity.view');
    return { items: this.audit.listForOrganization(orgId, Number(limit) || 50) };
  }
}
