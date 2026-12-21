import 'reflect-metadata';
import { generateKeyPairSync, randomUUID, sign as cryptoSign, type KeyObject } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  canonicalDevicePopPayload,
  parseEd25519PublicKeyB64,
} from '../common/security/ed25519.util';
import { SecurityModule } from '../common/security/security.module';
import { AddressBookModule } from '../modules/address-book/address-book.module';
import { AuditModule } from '../modules/audit/audit.module';
import { AuditService } from '../modules/audit/audit.service';
import { AuthModule } from '../modules/auth/auth.module';
import { ConnectionRequestsModule } from '../modules/connection-requests/connection-requests.module';
import { DeviceGroupsModule } from '../modules/device-groups/device-groups.module';
import { DeviceGroupsService } from '../modules/device-groups/device-groups.service';
import { DevicesModule } from '../modules/devices/devices.module';
import { DevicesService } from '../modules/devices/devices.service';
import { NotificationsModule } from '../modules/notifications/notifications.module';
import { NotificationsService } from '../modules/notifications/notifications.service';
import { OrganizationsModule } from '../modules/organizations/organizations.module';
import {
  ORG_ROLES,
  OrganizationsService,
  ROLE_PERMISSIONS,
  type OrgActor,
} from '../modules/organizations/organizations.service';
import { PresenceModule } from '../modules/presence/presence.module';
import { PresenceService } from '../modules/presence/presence.service';
import { RelayModule } from '../modules/relay/relay.module';
import { SessionsModule } from '../modules/sessions/sessions.module';
import { SessionsService } from '../modules/sessions/sessions.service';
import { SupabaseModule } from '../modules/supabase/supabase.module';
import { SupabaseService } from '../modules/supabase/supabase.service';
import { UnattendedAccessModule } from '../modules/unattended-access/unattended-access.module';
import { UnattendedAccessService } from '../modules/unattended-access/unattended-access.service';

interface TestKeyPair {
  publicKeyB64: string;
  privateKey: KeyObject;
}

function makeEd25519Pair(): TestKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' }) as Buffer;
  return { publicKeyB64: spki.subarray(spki.length - 32).toString('base64'), privateKey };
}

function signPop(
  kp: TestKeyPair,
  deviceId: string,
  keyId: string,
  purpose: string,
  timestampUnix: number,
  nonce: string,
): string {
  const payload = canonicalDevicePopPayload({
    deviceId,
    keyId,
    purpose,
    timestampUnix,
    nonce,
  });
  return cryptoSign(null, Buffer.from(payload, 'utf8'), kp.privateKey).toString('base64');
}

function createSupabaseMock() {
  const tokens = new Map<string, { id: string; email: string; mfa: boolean }>();
  return {
    registerUser(token: string, id: string, email: string, mfa: boolean) {
      tokens.set(token, { id, email, mfa });
    },
    getAdminClient() {
      return {
        from: () => ({
          insert: async () => ({ error: null }),
          upsert: async () => ({ error: null }),
          update: () => ({ eq: async () => ({ error: null }) }),
          delete: () => ({ eq: async () => ({ error: null }) }),
          select: () => ({ limit: async () => ({ data: [], error: null }) }),
        }),
      };
    },
    getPublicClient() {
      return {
        auth: {
          getUser: async (token: string) => {
            const u = tokens.get(token);
            if (!u) {
              return { data: { user: null }, error: { message: 'Invalid token' } };
            }
            return {
              data: {
                user: {
                  id: u.id,
                  email: u.email,
                  email_confirmed_at: new Date().toISOString(),
                  factors: u.mfa ? [{ id: 'f1', status: 'verified', factor_type: 'totp' }] : [],
                  user_metadata: { display_name: u.email.split('@')[0] },
                },
              },
              error: null,
            };
          },
        },
      };
    },
    createUserScopedClient() {
      return { auth: { signOut: async () => ({ error: null }) } };
    },
  };
}

describe('Phase 5 Enterprise RBAC, Device Groups & Opt-In Unattended Access', () => {
  const supabaseMock = createSupabaseMock();
  let app: INestApplication;
  let baseUrl = '';

  let orgsService: OrganizationsService;
  let devicesService: DevicesService;
  let presenceService: PresenceService;
  let deviceGroupsService: DeviceGroupsService;
  let unattendedService: UnattendedAccessService;
  let sessionsService: SessionsService;
  let notificationsService: NotificationsService;
  let auditService: AuditService;

  const ownerA: OrgActor = { id: randomUUID(), email: 'owner-a@org-a.test', mfaEnabled: true };
  const adminA: OrgActor = { id: randomUUID(), email: 'admin-a@org-a.test', mfaEnabled: true };
  const itAdminA: OrgActor = { id: randomUUID(), email: 'it-a@org-a.test', mfaEnabled: true };
  const supportA: OrgActor = { id: randomUUID(), email: 'support-a@org-a.test', mfaEnabled: true };
  const teamMgrA: OrgActor = { id: randomUUID(), email: 'mgr-a@org-a.test', mfaEnabled: true };
  const memberA: OrgActor = { id: randomUUID(), email: 'member-a@org-a.test', mfaEnabled: false };
  const auditorA: OrgActor = { id: randomUUID(), email: 'auditor-a@org-a.test', mfaEnabled: true };
  const ownerB: OrgActor = { id: randomUUID(), email: 'owner-b@org-b.test', mfaEnabled: true };

  beforeAll(async () => {
    supabaseMock.registerUser('tok-owner-a', ownerA.id, ownerA.email!, true);
    supabaseMock.registerUser('tok-admin-a', adminA.id, adminA.email!, true);
    supabaseMock.registerUser('tok-it-a', itAdminA.id, itAdminA.email!, true);
    supabaseMock.registerUser('tok-support-a', supportA.id, supportA.email!, true);
    supabaseMock.registerUser('tok-mgr-a', teamMgrA.id, teamMgrA.email!, true);
    supabaseMock.registerUser('tok-member-a', memberA.id, memberA.email!, false);
    supabaseMock.registerUser('tok-auditor-a', auditorA.id, auditorA.email!, true);
    supabaseMock.registerUser('tok-owner-b', ownerB.id, ownerB.email!, true);

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              APP_VERSION: '0.1.0',
              PORT: 0,
              SUPABASE_URL: 'https://example.supabase.co',
              SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
              SUPABASE_SECRET_KEY: 'sb_secret_test',
              TURN_SHARED_SECRET: 'sec-test-coturn-hmac',
              TURN_CREDENTIAL_TTL_SECONDS: 600,
              CORS_ORIGINS: ['http://localhost:1420'],
            }),
          ],
        }),
        SecurityModule,
        SupabaseModule,
        AuditModule,
        OrganizationsModule,
        NotificationsModule,
        PresenceModule,
        RelayModule,
        AuthModule,
        DevicesModule,
        DeviceGroupsModule,
        SessionsModule,
        ConnectionRequestsModule,
        UnattendedAccessModule,
        AddressBookModule,
      ],
    })
      .overrideProvider(SupabaseService)
      .useValue(supabaseMock)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.listen(0);
    const server = app.getHttpServer() as HttpServer;
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}/api/v1`;

    orgsService = moduleRef.get(OrganizationsService);
    devicesService = moduleRef.get(DevicesService);
    presenceService = moduleRef.get(PresenceService);
    deviceGroupsService = moduleRef.get(DeviceGroupsService);
    unattendedService = moduleRef.get(UnattendedAccessService);
    sessionsService = moduleRef.get(SessionsService);
    notificationsService = moduleRef.get(NotificationsService);
    auditService = moduleRef.get(AuditService);
  });

  afterAll(async () => {
    await app?.close();
  });

  async function apiCall(token: string, method: string, path: string, body?: unknown) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      json = null;
    }
    return { status: res.status, text, json };
  }

  async function registerOrgDevice(
    userId: string,
    orgId: string,
    name: string,
  ): Promise<{ kp: TestKeyPair; dev: Awaited<ReturnType<DevicesService['registerDevice']>> }> {
    const kp = makeEd25519Pair();
    const now = Math.floor(Date.now() / 1000);
    const nonce = `reg-${randomUUID()}`;
    const dev = await devicesService.registerDevice(userId, {
      publicKeyB64: kp.publicKeyB64,
      keyId: 'k1',
      deviceName: name,
      os: 'macos',
      osVersion: '26.6',
      arch: 'arm64',
      appVersion: '0.1.0',
      organizationId: orgId,
      timestampUnix: now,
      nonce,
      signatureB64: signPop(kp, 'register', 'k1', 'device_register', now, nonce),
    });
    await presenceService.heartbeat({
      deviceUuid: dev.deviceUuid,
      publicDeviceId: dev.publicDeviceId,
      ownerUserId: userId,
      state: 'online',
    });
    return { kp, dev };
  }

  it('5.3: enforces 7-role RBAC permission matrix, grant hierarchy, invitations, org MFA and tenant isolation', async () => {
    expect(ORG_ROLES).toHaveLength(7);
    expect(ROLE_PERMISSIONS.owner.has('billing.manage')).toBe(true);
    expect(ROLE_PERMISSIONS.admin.has('billing.manage')).toBe(false);
    expect(ROLE_PERMISSIONS.auditor.has('audit.view')).toBe(true);
    expect(ROLE_PERMISSIONS.auditor.has('devices.manage')).toBe(false);
    expect(ROLE_PERMISSIONS.auditor.has('sessions.initiate_any')).toBe(false);
    expect(ROLE_PERMISSIONS.auditor.has('sessions.initiate_assigned')).toBe(false);

    // Owner A creates Org A via HTTP
    const createA = await apiCall('tok-owner-a', 'POST', '/organizations', {
      name: 'Acme Support',
      slug: `acme-${randomUUID().slice(0, 8)}`,
    });
    expect(createA.status).toBe(201);
    const orgAId = createA.json!.id as string;

    // Owner B creates Org B
    const createB = await apiCall('tok-owner-b', 'POST', '/organizations', {
      name: 'Beta Corp',
      slug: `beta-${randomUUID().slice(0, 8)}`,
    });
    expect(createB.status).toBe(201);
    const orgBId = createB.json!.id as string;

    // Invitation lifecycle: single-use & email-bound
    const inviteRes = await apiCall('tok-owner-a', 'POST', `/organizations/${orgAId}/invitations`, {
      email: adminA.email,
      role: 'admin',
    });
    expect(inviteRes.status).toBe(201);
    const { invitationId, token } = inviteRes.json as { invitationId: string; token: string };

    // Wrong account cannot accept invitation
    const wrongAccept = await apiCall('tok-member-a', 'POST', '/organizations/invitations/accept', {
      invitationId,
      token,
    });
    expect(wrongAccept.status).toBe(403);

    // Admin A accepts invitation, replay rejected
    const goodAccept = await apiCall('tok-admin-a', 'POST', '/organizations/invitations/accept', {
      invitationId,
      token,
    });
    expect(goodAccept.status).toBe(200);
    const replayAccept = await apiCall('tok-admin-a', 'POST', '/organizations/invitations/accept', {
      invitationId,
      token,
    });
    expect(replayAccept.status).toBe(403);

    // Add remaining 5 roles
    orgsService.assignMembership({ organizationId: orgAId, userId: itAdminA.id, role: 'it_admin' });
    orgsService.assignMembership({
      organizationId: orgAId,
      userId: supportA.id,
      role: 'support_agent',
    });
    orgsService.assignMembership({
      organizationId: orgAId,
      userId: teamMgrA.id,
      role: 'team_manager',
    });
    orgsService.assignMembership({ organizationId: orgAId, userId: memberA.id, role: 'member' });
    orgsService.assignMembership({ organizationId: orgAId, userId: auditorA.id, role: 'auditor' });

    // Role escalation defense: Admin cannot grant owner or admin, nor modify owner
    await expect(
      orgsService.inviteMember(adminA, orgAId, { email: 'x@org-a.test', role: 'owner' }),
    ).rejects.toMatchObject({ response: { code: 'ROLE_ESCALATION_DENIED' } });
    await expect(
      orgsService.inviteMember(adminA, orgAId, { email: 'x@org-a.test', role: 'admin' }),
    ).rejects.toMatchObject({ response: { code: 'ROLE_ESCALATION_DENIED' } });
    await expect(orgsService.assignRole(adminA, orgAId, ownerA.id, 'member')).rejects.toMatchObject(
      { response: { code: 'ROLE_ESCALATION_DENIED' } },
    );

    // Last owner protection
    await expect(orgsService.assignRole(ownerA, orgAId, ownerA.id, 'admin')).rejects.toMatchObject({
      response: { code: 'LAST_OWNER' },
    });
    await expect(orgsService.removeMember(ownerA, orgAId, ownerA.id)).rejects.toMatchObject({
      response: { code: 'LAST_OWNER' },
    });

    // Cross-tenant isolation: Owner B cannot access Org A resources
    const crossRead = await apiCall('tok-owner-b', 'GET', `/organizations/${orgAId}/members`);
    expect(crossRead.status).toBe(403);
    const crossGroup = await apiCall(
      'tok-owner-b',
      'POST',
      `/organizations/${orgAId}/devices/groups`,
      {
        name: 'Cross',
      },
    );
    expect(crossGroup.status).toBe(403);

    // Read-only auditor can read inventory & activity, but is denied all mutations
    const auditorActivity = await apiCall(
      'tok-auditor-a',
      'GET',
      `/organizations/${orgAId}/activity`,
    );
    expect(auditorActivity.status).toBe(200);
    const auditorInventory = await apiCall(
      'tok-auditor-a',
      'GET',
      `/organizations/${orgAId}/devices`,
    );
    expect(auditorInventory.status).toBe(200);
    const auditorInvite = await apiCall(
      'tok-auditor-a',
      'POST',
      `/organizations/${orgAId}/invitations`,
      {
        email: 'nope@org-a.test',
        role: 'member',
      },
    );
    expect(auditorInvite.status).toBe(403);
    const auditorGroup = await apiCall(
      'tok-auditor-a',
      'POST',
      `/organizations/${orgAId}/devices/groups`,
      {
        name: 'AuditorGroup',
      },
    );
    expect(auditorGroup.status).toBe(403);

    // Org MFA enforcement blocks member without MFA (memberA has mfaEnabled=false)
    const enforceMfa = await apiCall('tok-owner-a', 'PATCH', `/organizations/${orgAId}`, {
      enforceMfa: true,
    });
    expect(enforceMfa.status).toBe(200);
    expect(() =>
      orgsService.assertPermission(memberA, orgAId, 'sessions.initiate_assigned'),
    ).toThrow(/multi-factor/i);
    // Turning off org MFA for an actor without MFA fails if actor themselves lacks MFA
    await expect(
      orgsService.updateOrganization(memberA, orgBId, { enforceMfa: true }),
    ).rejects.toThrow();
  });

  it('5.2: enforces flat device groups, safe delete, typed bulk revocation, RBAC device hardening & formula-safe CSV', async () => {
    const org = await orgsService.createOrganization(ownerA, {
      name: 'Fleet Org',
      slug: `fleet-${randomUUID().slice(0, 8)}`,
    });
    orgsService.assignMembership({ organizationId: org.id, userId: itAdminA.id, role: 'it_admin' });
    orgsService.assignMembership({ organizationId: org.id, userId: auditorA.id, role: 'auditor' });
    orgsService.assignMembership({
      organizationId: org.id,
      userId: supportA.id,
      role: 'support_agent',
    });

    const team = await orgsService.createTeam(ownerA, org.id, 'Tier-1 Support');
    await orgsService.setTeamMember(ownerA, team.id, supportA.id, true);

    const { dev: dev1 } = await registerOrgDevice(ownerA.id, org.id, '=1+1+cmd|Workstation');
    const { dev: dev2 } = await registerOrgDevice(itAdminA.id, org.id, '@SUM(1,2) Kiosk');

    // Device hardening: Auditor & Support Agent cannot revoke or rename devices they do not own
    const auditorRevoke = await apiCall(
      'tok-auditor-a',
      'POST',
      `/devices/${dev1.deviceUuid}/revoke`,
    );
    expect(auditorRevoke.status).toBe(403);
    const auditorRename = await apiCall(
      'tok-auditor-a',
      'PATCH',
      `/organizations/${org.id}/devices/${dev1.deviceUuid}`,
      { deviceName: 'Pwned' },
    );
    expect(auditorRename.status).toBe(403);
    const supportRevoke = await apiCall(
      'tok-support-a',
      'POST',
      `/organizations/${org.id}/devices/bulk-revoke`,
      { deviceUuids: [dev1.deviceUuid], confirmation: 'REVOKE 1 DEVICES' },
    );
    expect(supportRevoke.status).toBe(403);

    // IT Admin creates group & assigns both devices
    const grpRes = await apiCall('tok-it-a', 'POST', `/organizations/${org.id}/devices/groups`, {
      name: 'POS Kiosks',
      assignedTeamId: team.id,
    });
    expect(grpRes.status).toBe(201);
    const groupId = grpRes.json!.id as string;

    const assignRes = await apiCall('tok-it-a', 'POST', `/organizations/${org.id}/devices/assign`, {
      deviceUuids: [dev1.deviceUuid, dev2.deviceUuid],
      groupId,
    });
    expect(assignRes.status).toBe(200);
    expect(assignRes.json!.updated).toBe(2);
    expect(deviceGroupsService.isUserAssignedToDevice(supportA.id, dev1.deviceUuid)).toBe(true);

    // CSV export neutralizes spreadsheet formula prefixes
    const csvRes = await apiCall(
      'tok-auditor-a',
      'GET',
      `/organizations/${org.id}/devices/export?format=csv`,
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain("'=1+1+cmd|Workstation");
    expect(csvRes.text).toContain("'@SUM(1,2) Kiosk");

    // Non-empty group delete requires confirm=true
    const delBlocked = await apiCall(
      'tok-it-a',
      'DELETE',
      `/organizations/${org.id}/devices/groups/${groupId}`,
      {},
    );
    expect(delBlocked.status).toBe(409);

    const delConfirm = await apiCall(
      'tok-it-a',
      'DELETE',
      `/organizations/${org.id}/devices/groups/${groupId}`,
      { confirm: true },
    );
    expect(delConfirm.status).toBe(200);
    expect(delConfirm.json!.movedDevices).toBe(2);
    // Devices stay active after safe group deletion
    expect(devicesService.requireActiveDeviceByUuid(dev1.deviceUuid).isRevoked).toBe(false);

    // Bulk policy requires confirm=true
    await expect(
      deviceGroupsService.bulkUpdatePolicy(
        itAdminA,
        org.id,
        [dev1.deviceUuid],
        { defaultAllowClipboard: false },
        false,
      ),
    ).rejects.toMatchObject({ response: { code: 'CONFIRMATION_REQUIRED' } });

    const policyOk = await deviceGroupsService.bulkUpdatePolicy(
      itAdminA,
      org.id,
      [dev1.deviceUuid, dev2.deviceUuid],
      { defaultAllowClipboard: false, defaultAllowFileTransfer: false },
      true,
    );
    expect(policyOk.updated).toBe(2);

    // Bulk revoke requires exact confirmation string `REVOKE <n> DEVICES`
    const badConfirmRevoke = await apiCall(
      'tok-it-a',
      'POST',
      `/organizations/${org.id}/devices/bulk-revoke`,
      { deviceUuids: [dev1.deviceUuid, dev2.deviceUuid], confirmation: 'yes' },
    );
    expect(badConfirmRevoke.status).toBe(400);

    const goodBulkRevoke = await apiCall(
      'tok-it-a',
      'POST',
      `/organizations/${org.id}/devices/bulk-revoke`,
      { deviceUuids: [dev1.deviceUuid, dev2.deviceUuid], confirmation: 'REVOKE 2 DEVICES' },
    );
    expect(goodBulkRevoke.status).toBe(200);
    expect(goodBulkRevoke.json!.revoked).toBe(2);
    expect(() => devicesService.requireActiveDeviceByUuid(dev1.deviceUuid)).toThrow();
    expect(() => devicesService.requireActiveDeviceByUuid(dev2.deviceUuid)).toThrow();
  });

  it('5.1: enforces opt-in unattended access, scrypt, MFA, trusted-device keyVersion, time windows, lockout, host visibility & instant revoke', async () => {
    const org = await orgsService.createOrganization(ownerA, {
      name: 'Unattended Org',
      slug: `unatt-${randomUUID().slice(0, 8)}`,
    });
    orgsService.assignMembership({
      organizationId: org.id,
      userId: supportA.id,
      role: 'support_agent',
    });
    orgsService.assignMembership({ organizationId: org.id, userId: auditorA.id, role: 'auditor' });
    orgsService.assignMembership({ organizationId: org.id, userId: memberA.id, role: 'member' });

    const team = await orgsService.createTeam(ownerA, org.id, 'On-Call');
    await orgsService.setTeamMember(ownerA, team.id, supportA.id, true);

    const { dev: hostDev } = await registerOrgDevice(ownerA.id, org.id, 'Server-01');
    const { kp: viewerKp, dev: viewerDev } = await registerOrgDevice(
      supportA.id,
      org.id,
      'Support-Mac',
    );
    const group = await deviceGroupsService.createGroup(ownerA, org.id, {
      name: 'Prod Servers',
      assignedTeamId: team.id,
    });
    await deviceGroupsService.assignDevices(ownerA, org.id, [hostDev.deviceUuid], group.id);

    const strongSecret = 'StrongPass!9876';

    // Default: disabled
    expect(unattendedService.listEnabledDevices(ownerA)).toHaveLength(0);

    // Must acknowledge security warning
    await expect(
      unattendedService.enableUnattendedAccess(ownerA, hostDev.deviceUuid, {
        securityWarningAcknowledged: false,
        credential: strongSecret,
      }),
    ).rejects.toMatchObject({ response: { code: 'SECURITY_WARNING_REQUIRED' } });

    // Weak password rejected
    await expect(
      unattendedService.enableUnattendedAccess(ownerA, hostDev.deviceUuid, {
        securityWarningAcknowledged: true,
        credential: 'weak',
      }),
    ).rejects.toMatchObject({ response: { code: 'WEAK_UNATTENDED_CREDENTIAL' } });

    // Auditor denied
    const auditorEnable = await apiCall(
      'tok-auditor-a',
      'PUT',
      `/unattended-access/devices/${hostDev.deviceUuid}`,
      { securityWarningAcknowledged: true, credential: strongSecret },
    );
    expect(auditorEnable.status).toBe(403);

    // Owner without MFA denied when requireMfa defaults true
    await expect(
      unattendedService.enableUnattendedAccess(
        { id: ownerA.id, email: ownerA.email, mfaEnabled: false },
        hostDev.deviceUuid,
        { securityWarningAcknowledged: true, credential: strongSecret },
      ),
    ).rejects.toMatchObject({ response: { code: 'MFA_REQUIRED' } });

    // Enable unattended access for the current UTC day so issued tokens are live during redemption
    const allowedTime = new Date();
    const todayUtcDay = allowedTime.getUTCDay();
    const outsideTime = new Date(allowedTime.getTime() + 24 * 3600 * 1000);

    const enableRes = await apiCall(
      'tok-owner-a',
      'PUT',
      `/unattended-access/devices/${hostDev.deviceUuid}`,
      {
        securityWarningAcknowledged: true,
        credential: strongSecret,
        requireMfa: true,
        allowControl: true,
        allowClipboard: false,
        allowFileTransfer: true,
        allowMultiMonitor: false,
        allowedTeamIds: [team.id],
        timeWindows: [{ daysOfWeek: [todayUtcDay], startMinuteUtc: 0, endMinuteUtc: 1440 }],
      },
    );
    expect(enableRes.status).toBe(200);
    // Credential hash & plaintext never returned or logged in audit entries
    expect(JSON.stringify(enableRes.json)).not.toContain(strongSecret);
    expect(JSON.stringify(enableRes.json)).not.toContain('scrypt$');

    const signViewerPop = (purpose: string, keyObj = viewerKp) => {
      const ts = Math.floor(Date.now() / 1000);
      const nonce = `pop-${randomUUID()}`;
      return {
        timestampUnix: ts,
        nonce,
        signatureB64: signPop(
          keyObj,
          viewerDev.publicDeviceId,
          viewerDev.keyId,
          purpose,
          ts,
          nonce,
        ),
      };
    };

    // Untrusted viewer rejected
    await expect(
      unattendedService.requestAuthorizationToken(
        supportA,
        hostDev.deviceUuid,
        {
          viewerDeviceUuid: viewerDev.deviceUuid,
          credential: strongSecret,
          ...signViewerPop('unattended_auth'),
        },
        allowedTime,
      ),
    ).rejects.toMatchObject({ response: { code: 'UNTRUSTED_DEVICE' } });

    // Register viewer device with explicit least-privilege scopes
    const trustRes = await apiCall(
      'tok-owner-a',
      'POST',
      `/unattended-access/devices/${hostDev.deviceUuid}/trusted-devices`,
      {
        viewerDeviceUuid: viewerDev.deviceUuid,
        allowControl: true,
        allowClipboard: true, // policy says false -> intersection will drop clipboard!
        allowFileTransfer: false, // policy says true, trust says false -> intersection drops fileTransfer!
        allowMultiMonitor: false,
        ...signViewerPop('trusted_device_bind'),
      },
    );
    expect(trustRes.status).toBe(201);

    // Out-of-window UTC attempt denied
    await expect(
      unattendedService.requestAuthorizationToken(
        supportA,
        hostDev.deviceUuid,
        {
          viewerDeviceUuid: viewerDev.deviceUuid,
          credential: strongSecret,
          ...signViewerPop('unattended_auth'),
        },
        outsideTime,
      ),
    ).rejects.toMatchObject({ response: { code: 'OUTSIDE_ALLOWED_TIME_WINDOW' } });

    // Unauthorized principal: memberA owns their own trusted device, has MFA, yet is NOT in allowedTeamIds/allowedUserIds
    const { kp: memberKp, dev: memberDev } = await registerOrgDevice(
      memberA.id,
      org.id,
      'Member-Laptop',
    );
    const bindTs = Math.floor(Date.now() / 1000);
    const bindNonce = `mbind-${randomUUID()}`;
    await unattendedService.registerTrustedDevice(ownerA, hostDev.deviceUuid, {
      viewerDeviceUuid: memberDev.deviceUuid,
      timestampUnix: bindTs,
      nonce: bindNonce,
      signatureB64: signPop(
        memberKp,
        memberDev.publicDeviceId,
        memberDev.keyId,
        'trusted_device_bind',
        bindTs,
        bindNonce,
      ),
    });

    const mAuthTs = Math.floor(Date.now() / 1000);
    const mAuthNonce = `mauth-${randomUUID()}`;
    await expect(
      unattendedService.requestAuthorizationToken(
        { id: memberA.id, email: memberA.email, mfaEnabled: true },
        hostDev.deviceUuid,
        {
          viewerDeviceUuid: memberDev.deviceUuid,
          credential: strongSecret,
          timestampUnix: mAuthTs,
          nonce: mAuthNonce,
          signatureB64: signPop(
            memberKp,
            memberDev.publicDeviceId,
            memberDev.keyId,
            'unattended_auth',
            mAuthTs,
            mAuthNonce,
          ),
        },
        allowedTime,
      ),
    ).rejects.toMatchObject({ response: { code: 'PRINCIPAL_NOT_AUTHORIZED' } });

    // Unauthorized viewer device: memberA trying to hijack supportA's viewerDev fails
    await expect(
      unattendedService.requestAuthorizationToken(
        { id: memberA.id, email: memberA.email, mfaEnabled: true },
        hostDev.deviceUuid,
        {
          viewerDeviceUuid: viewerDev.deviceUuid,
          credential: strongSecret,
          ...signViewerPop('unattended_auth'),
        },
        allowedTime,
      ),
    ).rejects.toMatchObject({ response: { code: 'FORBIDDEN_VIEWER_DEVICE' } });

    // Expired trusted device binding rejected
    const expBindTs = Math.floor(Date.now() / 1000);
    const expBindNonce = `exp-${randomUUID()}`;
    const shortExpiry = new Date(Date.now() + 60_000).toISOString();
    await unattendedService.registerTrustedDevice(ownerA, hostDev.deviceUuid, {
      viewerDeviceUuid: memberDev.deviceUuid,
      expiresAt: shortExpiry,
      timestampUnix: expBindTs,
      nonce: expBindNonce,
      signatureB64: signPop(
        memberKp,
        memberDev.publicDeviceId,
        memberDev.keyId,
        'trusted_device_bind',
        expBindTs,
        expBindNonce,
      ),
    });
    const expAuthTs = Math.floor(Date.now() / 1000);
    const expAuthNonce = `expauth-${randomUUID()}`;
    await expect(
      unattendedService.requestAuthorizationToken(
        { id: memberA.id, email: memberA.email, mfaEnabled: true },
        hostDev.deviceUuid,
        {
          viewerDeviceUuid: memberDev.deviceUuid,
          credential: strongSecret,
          timestampUnix: expAuthTs,
          nonce: expAuthNonce,
          signatureB64: signPop(
            memberKp,
            memberDev.publicDeviceId,
            memberDev.keyId,
            'unattended_auth',
            expAuthTs,
            expAuthNonce,
          ),
        },
        new Date(Date.now() + 3600_000),
      ),
    ).rejects.toMatchObject({ response: { code: 'TRUSTED_DEVICE_EXPIRED' } });

    // Brute-force protection: 5 wrong credentials lock out the 6th attempt even with right password
    for (let i = 0; i < 5; i += 1) {
      await expect(
        unattendedService.requestAuthorizationToken(
          supportA,
          hostDev.deviceUuid,
          {
            viewerDeviceUuid: viewerDev.deviceUuid,
            credential: 'WrongPass!1234',
            ...signViewerPop('unattended_auth'),
          },
          allowedTime,
        ),
      ).rejects.toMatchObject({ response: { code: 'INVALID_UNATTENDED_CREDENTIAL' } });
    }
    await expect(
      unattendedService.requestAuthorizationToken(
        supportA,
        hostDev.deviceUuid,
        {
          viewerDeviceUuid: viewerDev.deviceUuid,
          credential: strongSecret,
          ...signViewerPop('unattended_auth'),
        },
        allowedTime,
      ),
    ).rejects.toMatchObject({ response: { code: 'UNATTENDED_LOCKED' } });

    // Rotate credential clears lockout & bumps credentialVersion
    const rotatedSecret = 'RotatedPass!4321';
    const rotRes = await apiCall(
      'tok-owner-a',
      'POST',
      `/unattended-access/devices/${hostDev.deviceUuid}/rotate-credential`,
      { newCredential: rotatedSecret },
    );
    expect(rotRes.status).toBe(200);
    expect(rotRes.json!.credentialVersion).toBe(2);

    // Valid token issuance returns intersection scopes & single-use token
    const issued = await unattendedService.requestAuthorizationToken(
      supportA,
      hostDev.deviceUuid,
      {
        viewerDeviceUuid: viewerDev.deviceUuid,
        credential: rotatedSecret,
        ...signViewerPop('unattended_auth'),
      },
      allowedTime,
    );
    expect(issued.effectivePermissions).toEqual({
      view: true,
      control: true,
      clipboard: false,
      fileTransfer: false,
      multiMonitor: false,
    });

    // Capture host notifications for active session visibility
    const hostEvents: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const unsubscribe = notificationsService.registerSink((ev) => {
      if (ev.targetDeviceUuid === hostDev.deviceUuid) {
        hostEvents.push({ type: ev.type, payload: ev.payload });
      }
    });

    // Redeem single-use token via HTTP -> creates session + emits visible host notification
    const redeemRes = await apiCall('tok-support-a', 'POST', '/unattended-access/sessions/redeem', {
      authorizationToken: issued.authorizationToken,
    });
    expect(redeemRes.status).toBe(200);
    const sessionId = (redeemRes.json!.session as { id: string }).id;
    expect(hostEvents.some((e) => e.type === 'unattended.session_started')).toBe(true);
    const startedEvent = hostEvents.find((e) => e.type === 'unattended.session_started')!;
    expect(startedEvent.payload.connectedAccountEmail).toBe(supportA.email);
    expect(startedEvent.payload.viewerDeviceUuid).toBe(viewerDev.deviceUuid);

    // Replay of authorization token is rejected (401)
    const replayRedeem = await apiCall(
      'tok-support-a',
      'POST',
      '/unattended-access/sessions/redeem',
      { authorizationToken: issued.authorizationToken },
    );
    expect(replayRedeem.status).toBe(401);
    expect(replayRedeem.json!.code).toBe('AUTHORIZATION_TOKEN_REPLAYED');

    // Host emergency revoke immediately terminates the active session and revokes trust
    const emergRes = await apiCall(
      'tok-owner-a',
      'POST',
      `/unattended-access/devices/${hostDev.deviceUuid}/emergency-revoke`,
      { disableUnattended: false, revokeViewerDeviceUuid: viewerDev.deviceUuid },
    );
    expect(emergRes.status).toBe(200);
    unsubscribe();
    expect(sessionsService.getSessionForUser(sessionId, ownerA.id).status).toBe('force_terminated');

    // Re-trust viewer device, then rotate viewer Ed25519 key -> trust invalidated on keyVersion mismatch
    await unattendedService.registerTrustedDevice(ownerA, hostDev.deviceUuid, {
      viewerDeviceUuid: viewerDev.deviceUuid,
      allowControl: true,
      ...signViewerPop('trusted_device_bind'),
    });
    const nextViewerKp = makeEd25519Pair();
    const nextViewerInfo = parseEd25519PublicKeyB64(nextViewerKp.publicKeyB64);
    const rotTs = Math.floor(Date.now() / 1000);
    const rotNonce = `krot-${randomUUID()}`;
    await devicesService.rotateKey(supportA.id, viewerDev.deviceUuid, {
      newPublicKeyB64: nextViewerKp.publicKeyB64,
      newKeyId: 'k2',
      timestampUnix: rotTs,
      nonce: rotNonce,
      signatureB64: signPop(
        viewerKp,
        viewerDev.publicDeviceId,
        viewerDev.keyId,
        `rotate:${nextViewerInfo.fingerprintHex}`,
        rotTs,
        rotNonce,
      ),
    });
    const afterRotTs = Math.floor(Date.now() / 1000);
    const afterRotNonce = `after-${randomUUID()}`;
    await expect(
      unattendedService.requestAuthorizationToken(
        supportA,
        hostDev.deviceUuid,
        {
          viewerDeviceUuid: viewerDev.deviceUuid,
          credential: rotatedSecret,
          timestampUnix: afterRotTs,
          nonce: afterRotNonce,
          signatureB64: signPop(
            nextViewerKp,
            viewerDev.publicDeviceId,
            'k2',
            'unattended_auth',
            afterRotTs,
            afterRotNonce,
          ),
        },
        allowedTime,
      ),
    ).rejects.toMatchObject({ response: { code: 'TRUSTED_DEVICE_KEY_ROTATED' } });

    // Confirm audit logs never store secrets or scrypt hashes
    const auditDump = JSON.stringify(auditService.recentAll(200));
    expect(auditDump).not.toContain(strongSecret);
    expect(auditDump).not.toContain(rotatedSecret);
    expect(auditDump).not.toContain('scrypt$');
    expect(auditDump).not.toContain(issued.authorizationToken);
  });
});
