import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { DevicesService, type RegisteredDeviceRecord } from '../devices/devices.service';
import { OrganizationsService, type OrgActor } from '../organizations/organizations.service';
import { PresenceService } from '../presence/presence.service';
import { SessionsService } from '../sessions/sessions.service';

export interface DeviceGroupRecord {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  assignedTeamId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryFilter {
  search?: string;
  os?: 'windows' | 'macos' | 'linux';
  groupId?: string;
  status?: 'online' | 'offline' | 'revoked';
}

export interface InventoryItem {
  deviceUuid: string;
  publicDeviceId: string;
  deviceName: string;
  os: string;
  osVersion: string;
  appVersion: string;
  ownerUserId: string;
  groupId: string | null;
  groupName: string | null;
  assignedTeamId: string | null;
  presenceState: string;
  lastSeenAt: string;
  isRevoked: boolean;
  /**
   * Honest capability reporting: the control plane does not yet receive device
   * capability reports, and native capture/input engines are not implemented
   * (see PHASE_5_ENTRY_READINESS_AUDIT.md).
   */
  capabilities: 'unreported';
  securityStatus: 'revoked' | 'active';
}

const MAX_BULK = 500;

@Injectable()
export class DeviceGroupsService {
  private readonly groups = new Map<string, DeviceGroupRecord>();
  private readonly groupByDevice = new Map<string, string>();

  constructor(
    @Inject(OrganizationsService) private readonly orgs: OrganizationsService,
    @Inject(DevicesService) private readonly devices: DevicesService,
    @Inject(PresenceService) private readonly presence: PresenceService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ groups

  async createGroup(
    actor: OrgActor,
    organizationId: string,
    input: { name: string; description?: string; assignedTeamId?: string },
  ): Promise<DeviceGroupRecord> {
    this.orgs.assertPermission(actor, organizationId, 'devices.manage');
    const name = input.name.trim();
    this.assertUniqueName(organizationId, name);
    if (input.assignedTeamId) this.assertTeamInOrg(input.assignedTeamId, organizationId);
    const now = new Date().toISOString();
    const group: DeviceGroupRecord = {
      id: randomUUID(),
      organizationId,
      name,
      description: input.description?.trim() || null,
      assignedTeamId: input.assignedTeamId ?? null,
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    };
    this.groups.set(group.id, group);
    await this.record(actor, organizationId, 'device_group.create', group.id, { name });
    return group;
  }

  listGroups(actor: OrgActor, organizationId: string) {
    this.orgs.assertPermission(actor, organizationId, 'devices.view');
    return [...this.groups.values()]
      .filter((g) => g.organizationId === organizationId)
      .map((g) => ({ ...g, deviceCount: this.devicesInGroup(g.id).length }));
  }

  async updateGroup(
    actor: OrgActor,
    groupId: string,
    patch: { name?: string; description?: string | null; assignedTeamId?: string | null },
  ): Promise<DeviceGroupRecord> {
    const group = this.requireGroup(groupId);
    this.orgs.assertPermission(actor, group.organizationId, 'devices.manage');
    if (patch.name !== undefined && patch.name.trim() !== group.name) {
      this.assertUniqueName(group.organizationId, patch.name.trim());
      group.name = patch.name.trim();
    }
    if (patch.description !== undefined) group.description = patch.description?.trim() || null;
    if (patch.assignedTeamId !== undefined) {
      if (patch.assignedTeamId) this.assertTeamInOrg(patch.assignedTeamId, group.organizationId);
      group.assignedTeamId = patch.assignedTeamId;
    }
    group.updatedAt = new Date().toISOString();
    await this.record(actor, group.organizationId, 'device_group.update', groupId, {
      fields: Object.keys(patch),
    });
    return group;
  }

  /**
   * Safe delete: a non-empty group is only deleted with explicit confirmation.
   * Member devices are moved to `reassignToGroupId` or become ungrouped — never revoked.
   */
  async deleteGroup(
    actor: OrgActor,
    groupId: string,
    opts: { confirm?: boolean; reassignToGroupId?: string },
  ): Promise<{ deleted: true; movedDevices: number }> {
    const group = this.requireGroup(groupId);
    this.orgs.assertPermission(actor, group.organizationId, 'devices.manage');
    const members = this.devicesInGroup(groupId);
    if (members.length > 0 && opts.confirm !== true) {
      throw new ConflictException({
        code: 'GROUP_NOT_EMPTY',
        message: `Group contains ${members.length} device(s). Re-submit with confirm=true.`,
        deviceCount: members.length,
      });
    }
    let target: DeviceGroupRecord | null = null;
    if (opts.reassignToGroupId) {
      target = this.requireGroup(opts.reassignToGroupId);
      if (target.organizationId !== group.organizationId || target.id === groupId) {
        throw new BadRequestException({ code: 'INVALID_TARGET_GROUP', message: 'Invalid target.' });
      }
    }
    for (const uuid of members) {
      if (target) this.groupByDevice.set(uuid, target.id);
      else this.groupByDevice.delete(uuid);
    }
    this.groups.delete(groupId);
    await this.record(actor, group.organizationId, 'device_group.delete', groupId, {
      movedDevices: members.length,
      reassignedTo: target?.id ?? null,
    });
    return { deleted: true, movedDevices: members.length };
  }

  // --------------------------------------------------------- device actions

  /** Bulk assign/move devices into a group (or ungroup with groupId=null). */
  async assignDevices(
    actor: OrgActor,
    organizationId: string,
    deviceUuids: string[],
    groupId: string | null,
  ): Promise<{ updated: number }> {
    this.orgs.assertPermission(actor, organizationId, 'devices.manage');
    if (groupId) {
      const g = this.requireGroup(groupId);
      if (g.organizationId !== organizationId) {
        throw new ForbiddenException({ code: 'CROSS_TENANT_GROUP', message: 'Group not in org.' });
      }
    }
    const devices = this.requireOrgDevices(organizationId, deviceUuids);
    for (const d of devices) {
      if (groupId) this.groupByDevice.set(d.deviceUuid, groupId);
      else this.groupByDevice.delete(d.deviceUuid);
    }
    await this.record(actor, organizationId, 'device_group.assign', groupId ?? 'ungrouped', {
      deviceCount: devices.length,
      deviceUuids: devices.map((d) => d.deviceUuid),
    });
    return { updated: devices.length };
  }

  async renameDevice(actor: OrgActor, organizationId: string, deviceUuid: string, name: string) {
    this.orgs.assertPermission(actor, organizationId, 'devices.manage');
    const [device] = this.requireOrgDevices(organizationId, [deviceUuid]);
    const clean = name.trim();
    if (!clean || clean.length > 64) {
      throw new BadRequestException({ code: 'INVALID_NAME', message: 'Invalid device name.' });
    }
    device!.deviceName = clean;
    await this.record(actor, organizationId, 'device.rename', deviceUuid, {});
    return { deviceUuid, deviceName: clean };
  }

  async removeFromOrganization(actor: OrgActor, organizationId: string, deviceUuid: string) {
    this.orgs.assertPermission(actor, organizationId, 'devices.manage');
    this.requireOrgDevices(organizationId, [deviceUuid]);
    this.groupByDevice.delete(deviceUuid);
    await this.sessions.terminateAllForDevice(deviceUuid, 'removed_from_organization');
    await this.devices.detachFromOrganization(actor.id, deviceUuid);
    return { removed: true };
  }

  async disconnectActiveSessions(actor: OrgActor, organizationId: string, deviceUuid: string) {
    this.orgs.assertPermission(actor, organizationId, 'devices.manage');
    this.requireOrgDevices(organizationId, [deviceUuid]);
    await this.sessions.terminateAllForDevice(deviceUuid, 'admin_disconnect');
    await this.record(actor, organizationId, 'device.admin_disconnect', deviceUuid, {});
    return { disconnected: true };
  }

  /**
   * Bulk revoke requires typed confirmation `REVOKE <n> DEVICES`, so a stray click or
   * replayed request with a different selection size cannot revoke devices.
   */
  async bulkRevoke(
    actor: OrgActor,
    organizationId: string,
    deviceUuids: string[],
    confirmation: string,
  ): Promise<{ revoked: number }> {
    this.orgs.assertPermission(actor, organizationId, 'devices.manage');
    const devices = this.requireOrgDevices(organizationId, deviceUuids);
    const expected = `REVOKE ${devices.length} DEVICES`;
    if (confirmation !== expected) {
      throw new BadRequestException({
        code: 'CONFIRMATION_REQUIRED',
        message: `Type exactly "${expected}" to confirm.`,
      });
    }
    let revoked = 0;
    for (const d of devices) {
      if (!d.isRevoked) {
        // DevicesService re-checks `devices.manage` for non-owners and runs revocation hooks.
        await this.devices.revokeDevice(actor.id, d.deviceUuid);
        revoked += 1;
      }
    }
    await this.record(actor, organizationId, 'device.bulk_revoke', 'bulk', {
      deviceCount: revoked,
    });
    return { revoked };
  }

  /** Bulk update of attended-session default permissions (least privilege defaults). */
  async bulkUpdatePolicy(
    actor: OrgActor,
    organizationId: string,
    deviceUuids: string[],
    policy: {
      allowIncomingInteractive?: boolean;
      defaultAllowControl?: boolean;
      defaultAllowClipboard?: boolean;
      defaultAllowFileTransfer?: boolean;
    },
    confirm: boolean,
  ): Promise<{ updated: number }> {
    this.orgs.assertPermission(actor, organizationId, 'device_policy.manage');
    if (!confirm) {
      throw new BadRequestException({ code: 'CONFIRMATION_REQUIRED', message: 'confirm=true.' });
    }
    const devices = this.requireOrgDevices(organizationId, deviceUuids).filter((d) => !d.isRevoked);
    for (const d of devices) {
      if (policy.allowIncomingInteractive !== undefined) {
        d.allowIncomingInteractive = policy.allowIncomingInteractive;
      }
      if (policy.defaultAllowControl !== undefined)
        d.defaultAllowControl = policy.defaultAllowControl;
      if (policy.defaultAllowClipboard !== undefined) {
        d.defaultAllowClipboard = policy.defaultAllowClipboard;
      }
      if (policy.defaultAllowFileTransfer !== undefined) {
        d.defaultAllowFileTransfer = policy.defaultAllowFileTransfer;
      }
    }
    await this.record(actor, organizationId, 'device.bulk_policy_update', 'bulk', {
      deviceCount: devices.length,
      fields: Object.keys(policy),
    });
    return { updated: devices.length };
  }

  // -------------------------------------------------------------- inventory

  async inventory(
    actor: OrgActor,
    organizationId: string,
    filter: InventoryFilter = {},
  ): Promise<InventoryItem[]> {
    this.orgs.assertPermission(actor, organizationId, 'devices.view');
    const search = filter.search?.trim().toLowerCase();
    const items: InventoryItem[] = [];
    for (const d of this.devices.listDevicesInOrganization(organizationId)) {
      const groupId = this.groupByDevice.get(d.deviceUuid) ?? null;
      const group = groupId ? this.groups.get(groupId) : undefined;
      const presenceState = d.isRevoked
        ? 'offline'
        : (await this.presence.getDevicePresence(d.deviceUuid)).state;
      const item: InventoryItem = {
        deviceUuid: d.deviceUuid,
        publicDeviceId: d.publicDeviceId,
        deviceName: d.deviceName,
        os: d.os,
        osVersion: d.osVersion,
        appVersion: d.appVersion,
        ownerUserId: d.ownerUserId,
        groupId,
        groupName: group?.name ?? null,
        assignedTeamId: group?.assignedTeamId ?? null,
        presenceState,
        lastSeenAt: d.lastSeenAt,
        isRevoked: d.isRevoked,
        capabilities: 'unreported',
        securityStatus: d.isRevoked ? 'revoked' : 'active',
      };
      if (filter.os && item.os !== filter.os) continue;
      if (filter.groupId && item.groupId !== filter.groupId) continue;
      if (filter.status === 'revoked' && !item.isRevoked) continue;
      if (filter.status === 'online' && (item.isRevoked || item.presenceState === 'offline'))
        continue;
      if (filter.status === 'offline' && item.presenceState !== 'offline') continue;
      if (
        search &&
        !item.deviceName.toLowerCase().includes(search) &&
        !item.publicDeviceId.includes(search)
      ) {
        continue;
      }
      items.push(item);
    }
    return items;
  }

  async exportInventory(
    actor: OrgActor,
    organizationId: string,
    format: 'csv' | 'json',
  ): Promise<{ contentType: string; body: string }> {
    const items = await this.inventory(actor, organizationId);
    await this.record(actor, organizationId, 'device.inventory_export', 'inventory', {
      format,
      deviceCount: items.length,
    });
    if (format === 'json') {
      return { contentType: 'application/json', body: JSON.stringify(items, null, 2) };
    }
    const cols: Array<keyof InventoryItem> = [
      'publicDeviceId',
      'deviceName',
      'os',
      'osVersion',
      'appVersion',
      'groupName',
      'presenceState',
      'lastSeenAt',
      'securityStatus',
    ];
    const lines = [cols.join(',')];
    for (const it of items) lines.push(cols.map((c) => csvCell(it[c])).join(','));
    return { contentType: 'text/csv; charset=utf-8', body: lines.join('\n') + '\n' };
  }

  /** Used by unattended/session authorization: is the user assigned to the device's group team? */
  isUserAssignedToDevice(userId: string, deviceUuid: string): boolean {
    const groupId = this.groupByDevice.get(deviceUuid);
    const teamId = groupId ? this.groups.get(groupId)?.assignedTeamId : null;
    return teamId ? this.orgs.getUserTeamIds(userId).includes(teamId) : false;
  }

  // ---------------------------------------------------------------- helpers

  private devicesInGroup(groupId: string): string[] {
    return [...this.groupByDevice.entries()].filter(([, g]) => g === groupId).map(([d]) => d);
  }

  private requireGroup(groupId: string): DeviceGroupRecord {
    const g = this.groups.get(groupId);
    if (!g) throw new NotFoundException({ code: 'GROUP_NOT_FOUND', message: 'Group not found.' });
    return g;
  }

  private assertUniqueName(organizationId: string, name: string): void {
    if (!name || name.length > 100) {
      throw new BadRequestException({ code: 'INVALID_NAME', message: 'Invalid group name.' });
    }
    if (
      [...this.groups.values()].some((g) => g.organizationId === organizationId && g.name === name)
    ) {
      throw new ConflictException({ code: 'GROUP_EXISTS', message: 'Group name already exists.' });
    }
  }

  private assertTeamInOrg(teamId: string, organizationId: string): void {
    if (this.orgs.getTeam(teamId)?.organizationId !== organizationId) {
      throw new ForbiddenException({ code: 'CROSS_TENANT_TEAM', message: 'Team not in org.' });
    }
  }

  /** Every device must belong to the organization; otherwise the whole request fails. */
  private requireOrgDevices(
    organizationId: string,
    deviceUuids: string[],
  ): RegisteredDeviceRecord[] {
    const unique = [...new Set(deviceUuids)];
    if (unique.length === 0 || unique.length > MAX_BULK) {
      throw new BadRequestException({
        code: 'INVALID_SELECTION',
        message: `Select between 1 and ${MAX_BULK} devices.`,
      });
    }
    return unique.map((uuid) => {
      const d = this.devices.findByUuidOrPublicId(uuid);
      if (!d || d.organizationId !== organizationId) {
        throw new ForbiddenException({
          code: 'DEVICE_NOT_IN_ORGANIZATION',
          message: 'One or more devices do not belong to this organization.',
        });
      }
      return d;
    });
  }

  private async record(
    actor: OrgActor,
    organizationId: string,
    action: string,
    targetId: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    await this.audit.record({
      actorUserId: actor.id,
      organizationId,
      action,
      targetType: 'device_group',
      targetId,
      outcome: 'success',
      details,
    });
  }
}

/** CSV cell with quoting and spreadsheet formula-injection neutralisation. */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r']/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
