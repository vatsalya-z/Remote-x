import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';

/**
 * Seven Phase 5 roles. Legacy Phase 3 values are preserved:
 * `owner` = Organization Owner, `admin` = Organization Admin,
 * `member` = Standard Member, `auditor` = Read-only Auditor.
 */
export const ORG_ROLES = [
  'owner',
  'admin',
  'it_admin',
  'support_agent',
  'team_manager',
  'member',
  'auditor',
] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const ORG_PERMISSIONS = [
  'org.manage',
  'billing.manage',
  'members.manage',
  'roles.manage',
  'security_policy.manage',
  'teams.manage',
  'devices.view',
  'devices.manage',
  'devices.transfer_ownership',
  'device_policy.manage',
  'unattended.manage',
  'sessions.initiate_any',
  'sessions.initiate_assigned',
  'activity.view',
  'audit.view',
] as const;
export type OrgPermission = (typeof ORG_PERMISSIONS)[number];

/** Explicit, reviewable permission matrix. Anything not listed is denied. */
export const ROLE_PERMISSIONS: Readonly<Record<OrgRole, ReadonlySet<OrgPermission>>> = {
  owner: new Set<OrgPermission>(ORG_PERMISSIONS),
  admin: new Set<OrgPermission>([
    'members.manage',
    'roles.manage',
    'teams.manage',
    'devices.view',
    'devices.manage',
    'devices.transfer_ownership',
    'device_policy.manage',
    'unattended.manage',
    'sessions.initiate_any',
    'activity.view',
    'audit.view',
  ]),
  it_admin: new Set<OrgPermission>([
    'devices.view',
    'devices.manage',
    'device_policy.manage',
    'unattended.manage',
    'sessions.initiate_any',
    'activity.view',
  ]),
  support_agent: new Set<OrgPermission>(['devices.view', 'sessions.initiate_assigned']),
  team_manager: new Set<OrgPermission>([
    'teams.manage',
    'devices.view',
    'sessions.initiate_assigned',
    'activity.view',
  ]),
  member: new Set<OrgPermission>(['sessions.initiate_assigned']),
  auditor: new Set<OrgPermission>(['devices.view', 'activity.view', 'audit.view']),
};

/** Roles an actor may grant. Only owners can mint owners/admins. */
const GRANTABLE_BY: Readonly<Record<OrgRole, ReadonlySet<OrgRole>>> = {
  owner: new Set<OrgRole>(ORG_ROLES),
  admin: new Set<OrgRole>(['it_admin', 'support_agent', 'team_manager', 'member', 'auditor']),
  it_admin: new Set<OrgRole>(),
  support_agent: new Set<OrgRole>(),
  team_manager: new Set<OrgRole>(),
  member: new Set<OrgRole>(),
  auditor: new Set<OrgRole>(),
};

export interface OrganizationMembership {
  organizationId: string;
  userId: string;
  role: OrgRole;
}

export interface OrganizationRecord {
  id: string;
  name: string;
  slug: string;
  ownerUserId: string;
  enforceMfa: boolean;
  aiEnabled: boolean;
  aiMonthlyBudgetMicroUsd: number | null;
  createdAt: string;
}

export interface TeamRecord {
  id: string;
  organizationId: string;
  name: string;
  memberUserIds: Set<string>;
  createdAt: string;
}

interface InvitationRecord {
  id: string;
  organizationId: string;
  email: string;
  role: OrgRole;
  tokenSha256: Buffer;
  invitedBy: string;
  expiresAt: number;
  acceptedAt: string | null;
  revokedAt: string | null;
}

/** Minimal authenticated actor needed for authorization decisions. */
export interface OrgActor {
  id: string;
  email?: string;
  mfaEnabled: boolean;
}

const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;

@Injectable()
export class OrganizationsService {
  private readonly memberships: OrganizationMembership[] = [];
  private readonly orgs = new Map<string, OrganizationRecord>();
  private readonly teams = new Map<string, TeamRecord>();
  private readonly invitations = new Map<string, InvitationRecord>();

  constructor(@Optional() @Inject(AuditService) private readonly audit?: AuditService) {}

  // ---------------------------------------------------------------------
  // Phase 3 compatible API (used by devices, sessions, address book, etc.)
  // ---------------------------------------------------------------------

  /** Internal/system use only. Not exposed through any controller. */
  assignMembership(membership: OrganizationMembership): void {
    const exists = this.memberships.find(
      (m) => m.organizationId === membership.organizationId && m.userId === membership.userId,
    );
    if (exists) {
      exists.role = membership.role;
    } else {
      this.memberships.push({ ...membership });
    }
  }

  getUserOrganizationIds(userId: string): string[] {
    return this.memberships.filter((m) => m.userId === userId).map((m) => m.organizationId);
  }

  sharesOrganization(userA: string, userB: string): boolean {
    const aOrgs = new Set(this.getUserOrganizationIds(userA));
    return this.getUserOrganizationIds(userB).some((id) => aOrgs.has(id));
  }

  isUserInOrganization(userId: string, organizationId: string | null | undefined): boolean {
    if (!organizationId) return false;
    return this.memberships.some((m) => m.userId === userId && m.organizationId === organizationId);
  }

  // ---------------------------------------------------------------------
  // Authorization primitives
  // ---------------------------------------------------------------------

  getRole(userId: string, organizationId: string | null | undefined): OrgRole | null {
    if (!organizationId) return null;
    return (
      this.memberships.find((m) => m.userId === userId && m.organizationId === organizationId)
        ?.role ?? null
    );
  }

  hasPermission(
    userId: string,
    organizationId: string | null | undefined,
    permission: OrgPermission,
  ): boolean {
    const role = this.getRole(userId, organizationId);
    return role !== null && ROLE_PERMISSIONS[role].has(permission);
  }

  /**
   * Throws unless the actor is a member with the permission and satisfies the
   * organization's MFA enforcement policy. Non-members get the same 403 shape so
   * organization existence is not disclosed across tenants.
   */
  assertPermission(actor: OrgActor, organizationId: string, permission: OrgPermission): OrgRole {
    const role = this.getRole(actor.id, organizationId);
    if (!role) {
      throw new ForbiddenException({
        code: 'NOT_ORG_MEMBER',
        message: 'Caller is not a member of this organization.',
      });
    }
    const org = this.orgs.get(organizationId);
    if (org?.enforceMfa && !actor.mfaEnabled) {
      throw new ForbiddenException({
        code: 'ORG_MFA_REQUIRED',
        message: 'This organization requires multi-factor authentication.',
      });
    }
    if (!ROLE_PERMISSIONS[role].has(permission)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_ORG_PERMISSION',
        message: `Role '${role}' lacks permission '${permission}'.`,
      });
    }
    return role;
  }

  isMfaEnforced(organizationId: string | null | undefined): boolean {
    return organizationId ? (this.orgs.get(organizationId)?.enforceMfa ?? false) : false;
  }

  isAiEnabled(organizationId: string | null | undefined): boolean {
    return organizationId ? (this.orgs.get(organizationId)?.aiEnabled ?? true) : true;
  }

  getAiMonthlyBudgetMicroUsd(organizationId: string | null | undefined): number | null {
    return organizationId ? (this.orgs.get(organizationId)?.aiMonthlyBudgetMicroUsd ?? null) : null;
  }

  /** Team ids in which the user is a member (for unattended principal checks). */
  getUserTeamIds(userId: string): string[] {
    return [...this.teams.values()].filter((t) => t.memberUserIds.has(userId)).map((t) => t.id);
  }

  getTeam(teamId: string): TeamRecord | undefined {
    return this.teams.get(teamId);
  }

  // ---------------------------------------------------------------------
  // Organization lifecycle
  // ---------------------------------------------------------------------

  async createOrganization(
    actor: OrgActor,
    input: { name: string; slug: string },
  ): Promise<OrganizationRecord> {
    const slug = input.slug.trim().toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/.test(slug)) {
      throw new BadRequestException({
        code: 'INVALID_SLUG',
        message: 'Invalid organization slug.',
      });
    }
    if ([...this.orgs.values()].some((o) => o.slug === slug)) {
      throw new ConflictException({ code: 'SLUG_TAKEN', message: 'Slug already in use.' });
    }
    const org: OrganizationRecord = {
      id: randomUUID(),
      name: input.name.trim(),
      slug,
      ownerUserId: actor.id,
      enforceMfa: false,
      aiEnabled: true,
      aiMonthlyBudgetMicroUsd: null,
      createdAt: new Date().toISOString(),
    };
    this.orgs.set(org.id, org);
    this.assignMembership({ organizationId: org.id, userId: actor.id, role: 'owner' });
    await this.record(actor.id, org.id, 'org.create', 'organization', org.id, { slug });
    return org;
  }

  listOrganizationsForUser(userId: string): Array<OrganizationRecord & { role: OrgRole }> {
    return this.memberships
      .filter((m) => m.userId === userId)
      .map((m) => {
        const org = this.orgs.get(m.organizationId);
        return org ? { ...org, role: m.role } : null;
      })
      .filter((o): o is OrganizationRecord & { role: OrgRole } => o !== null);
  }

  getOrganizationForMember(actor: OrgActor, organizationId: string): OrganizationRecord {
    if (!this.isUserInOrganization(actor.id, organizationId)) {
      throw new ForbiddenException({ code: 'NOT_ORG_MEMBER', message: 'Not a member.' });
    }
    const org = this.orgs.get(organizationId);
    if (!org) throw new NotFoundException({ code: 'ORG_NOT_FOUND', message: 'Not found.' });
    return org;
  }

  async updateOrganization(
    actor: OrgActor,
    organizationId: string,
    patch: {
      name?: string;
      enforceMfa?: boolean;
      aiEnabled?: boolean;
      aiMonthlyBudgetMicroUsd?: number | null;
    },
  ): Promise<OrganizationRecord> {
    const org = this.getOrganizationForMember(actor, organizationId);
    if (patch.name !== undefined) {
      this.assertPermission(actor, organizationId, 'org.manage');
      org.name = patch.name.trim();
    }
    if (patch.enforceMfa !== undefined) {
      this.assertPermission(actor, organizationId, 'security_policy.manage');
      if (patch.enforceMfa && !actor.mfaEnabled) {
        throw new ForbiddenException({
          code: 'MFA_REQUIRED_TO_ENFORCE',
          message: 'Enable MFA on your own account before enforcing it for the organization.',
        });
      }
      org.enforceMfa = patch.enforceMfa;
    }
    if (patch.aiEnabled !== undefined) {
      this.assertPermission(actor, organizationId, 'security_policy.manage');
      org.aiEnabled = patch.aiEnabled;
    }
    if (patch.aiMonthlyBudgetMicroUsd !== undefined) {
      this.assertPermission(actor, organizationId, 'security_policy.manage');
      org.aiMonthlyBudgetMicroUsd = patch.aiMonthlyBudgetMicroUsd;
    }
    await this.record(actor.id, organizationId, 'org.update', 'organization', organizationId, {
      fields: Object.keys(patch),
    });
    return org;
  }

  listMembers(actor: OrgActor, organizationId: string): OrganizationMembership[] {
    this.getOrganizationForMember(actor, organizationId);
    return this.memberships
      .filter((m) => m.organizationId === organizationId)
      .map((m) => ({ ...m }));
  }

  // ---------------------------------------------------------------------
  // Invitations
  // ---------------------------------------------------------------------

  async inviteMember(
    actor: OrgActor,
    organizationId: string,
    input: { email: string; role: OrgRole },
  ): Promise<{ invitationId: string; token: string; expiresAt: string }> {
    const actorRole = this.assertPermission(actor, organizationId, 'members.manage');
    this.assertCanGrant(actorRole, input.role);
    const token = randomBytes(32).toString('base64url');
    const inv: InvitationRecord = {
      id: randomUUID(),
      organizationId,
      email: input.email.trim().toLowerCase(),
      role: input.role,
      tokenSha256: sha256(token),
      invitedBy: actor.id,
      expiresAt: Date.now() + INVITE_TTL_MS,
      acceptedAt: null,
      revokedAt: null,
    };
    this.invitations.set(inv.id, inv);
    await this.record(actor.id, organizationId, 'org.member.invite', 'invitation', inv.id, {
      role: input.role,
    });
    // The raw token is returned exactly once for out-of-band delivery and never stored.
    return { invitationId: inv.id, token, expiresAt: new Date(inv.expiresAt).toISOString() };
  }

  async acceptInvitation(
    actor: OrgActor,
    invitationId: string,
    token: string,
  ): Promise<OrganizationMembership> {
    const inv = this.invitations.get(invitationId);
    const presented = sha256(token);
    if (
      !inv ||
      inv.acceptedAt ||
      inv.revokedAt ||
      inv.expiresAt < Date.now() ||
      !timingSafeEqual(inv.tokenSha256, presented) ||
      (actor.email ?? '').trim().toLowerCase() !== inv.email
    ) {
      throw new ForbiddenException({
        code: 'INVALID_INVITATION',
        message: 'Invitation is invalid, expired, already used, or for a different account.',
      });
    }
    inv.acceptedAt = new Date().toISOString();
    const existingRole = this.getRole(actor.id, inv.organizationId);
    if (!existingRole) {
      this.assignMembership({
        organizationId: inv.organizationId,
        userId: actor.id,
        role: inv.role,
      });
    }
    await this.record(actor.id, inv.organizationId, 'org.member.join', 'invitation', inv.id, {
      role: existingRole ?? inv.role,
    });
    return { organizationId: inv.organizationId, userId: actor.id, role: existingRole ?? inv.role };
  }

  // ---------------------------------------------------------------------
  // Roles & membership
  // ---------------------------------------------------------------------

  async assignRole(
    actor: OrgActor,
    organizationId: string,
    targetUserId: string,
    role: OrgRole,
  ): Promise<OrganizationMembership> {
    const actorRole = this.assertPermission(actor, organizationId, 'roles.manage');
    const target = this.requireMembership(organizationId, targetUserId);
    this.assertCanGrant(actorRole, target.role); // cannot modify someone above your grant scope
    this.assertCanGrant(actorRole, role);
    if (target.role === 'owner' && role !== 'owner') {
      this.assertNotLastOwner(organizationId, targetUserId);
    }
    const previous = target.role;
    target.role = role;
    await this.record(actor.id, organizationId, 'org.member.role_change', 'user', targetUserId, {
      from: previous,
      to: role,
    });
    return { ...target };
  }

  async removeMember(actor: OrgActor, organizationId: string, targetUserId: string): Promise<void> {
    const target = this.requireMembership(organizationId, targetUserId);
    if (actor.id !== targetUserId) {
      const actorRole = this.assertPermission(actor, organizationId, 'members.manage');
      this.assertCanGrant(actorRole, target.role);
    }
    if (target.role === 'owner') {
      this.assertNotLastOwner(organizationId, targetUserId);
    }
    const idx = this.memberships.indexOf(target);
    this.memberships.splice(idx, 1);
    for (const team of this.teams.values()) {
      if (team.organizationId === organizationId) team.memberUserIds.delete(targetUserId);
    }
    await this.record(actor.id, organizationId, 'org.member.remove', 'user', targetUserId, {
      role: target.role,
    });
  }

  // ---------------------------------------------------------------------
  // Teams
  // ---------------------------------------------------------------------

  async createTeam(actor: OrgActor, organizationId: string, name: string): Promise<TeamRecord> {
    this.assertPermission(actor, organizationId, 'teams.manage');
    const clean = name.trim();
    if (
      [...this.teams.values()].some((t) => t.organizationId === organizationId && t.name === clean)
    ) {
      throw new ConflictException({ code: 'TEAM_EXISTS', message: 'Team name already exists.' });
    }
    const team: TeamRecord = {
      id: randomUUID(),
      organizationId,
      name: clean,
      memberUserIds: new Set(),
      createdAt: new Date().toISOString(),
    };
    this.teams.set(team.id, team);
    await this.record(actor.id, organizationId, 'org.team.create', 'team', team.id, {});
    return team;
  }

  listTeams(actor: OrgActor, organizationId: string) {
    this.getOrganizationForMember(actor, organizationId);
    return [...this.teams.values()]
      .filter((t) => t.organizationId === organizationId)
      .map((t) => ({ ...t, memberUserIds: [...t.memberUserIds] }));
  }

  async setTeamMember(
    actor: OrgActor,
    teamId: string,
    userId: string,
    present: boolean,
  ): Promise<void> {
    const team = this.teams.get(teamId);
    if (!team) throw new NotFoundException({ code: 'TEAM_NOT_FOUND', message: 'Team not found.' });
    this.assertPermission(actor, team.organizationId, 'teams.manage');
    if (present) {
      this.requireMembership(team.organizationId, userId); // no cross-tenant team members
      team.memberUserIds.add(userId);
    } else {
      team.memberUserIds.delete(userId);
    }
    await this.record(
      actor.id,
      team.organizationId,
      present ? 'org.team.member_add' : 'org.team.member_remove',
      'team',
      teamId,
      { userId },
    );
  }

  // ---------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------

  private requireMembership(organizationId: string, userId: string): OrganizationMembership {
    const m = this.memberships.find(
      (x) => x.organizationId === organizationId && x.userId === userId,
    );
    if (!m) {
      throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member not found.' });
    }
    return m;
  }

  private assertCanGrant(actorRole: OrgRole, role: OrgRole): void {
    if (!GRANTABLE_BY[actorRole].has(role)) {
      throw new ForbiddenException({
        code: 'ROLE_ESCALATION_DENIED',
        message: `Role '${actorRole}' cannot grant or modify role '${role}'.`,
      });
    }
  }

  private assertNotLastOwner(organizationId: string, userId: string): void {
    const owners = this.memberships.filter(
      (m) => m.organizationId === organizationId && m.role === 'owner' && m.userId !== userId,
    );
    if (owners.length === 0) {
      throw new ConflictException({
        code: 'LAST_OWNER',
        message: 'An organization must keep at least one owner.',
      });
    }
  }

  private async record(
    actorUserId: string,
    organizationId: string,
    action: string,
    targetType: string,
    targetId: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    await this.audit?.record({
      actorUserId,
      organizationId,
      action,
      targetType,
      targetId,
      outcome: 'success',
      details,
    });
  }
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}
