import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { DevicesService } from '../devices/devices.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { PresenceService, type DevicePresenceState } from '../presence/presence.service';
import { SessionsService } from '../sessions/sessions.service';
import { SupabaseService } from '../supabase/supabase.service';
import type { CreateAddressBookEntryDto, UpdateAddressBookEntryDto } from './address-book.dto';

export interface AddressBookRecord {
  id: string;
  ownerUserId: string;
  organizationId: string | null;
  targetDeviceUuid: string;
  targetPublicDeviceId: string;
  alias: string;
  notes: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

@Injectable()
export class AddressBookService {
  private readonly entries = new Map<string, AddressBookRecord>();

  constructor(
    @Inject(DevicesService) private readonly devices: DevicesService,
    @Inject(PresenceService) private readonly presence: PresenceService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(OrganizationsService) private readonly organizations: OrganizationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional() @Inject(SupabaseService) private readonly supabase?: SupabaseService,
  ) {}

  async createEntry(ownerUserId: string, dto: CreateAddressBookEntryDto) {
    const cleanId = dto.targetPublicDeviceId.replace(/\s+/g, '');
    const target = this.devices.findByUuidOrPublicId(cleanId);
    if (!target || target.isRevoked) {
      throw new NotFoundException({
        code: 'DEVICE_NOT_FOUND',
        message: 'Target device not found or unavailable.',
      });
    }

    const permitted =
      target.ownerUserId === ownerUserId ||
      this.organizations.sharesOrganization(ownerUserId, target.ownerUserId);
    if (!permitted) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_DEVICE_ACCESS',
        message: 'Cannot save another tenant private device without shared authorization.',
      });
    }

    for (const existing of this.entries.values()) {
      if (existing.ownerUserId === ownerUserId && existing.targetDeviceUuid === target.deviceUuid) {
        throw new ConflictException({
          code: 'DUPLICATE_ADDRESS_BOOK_ENTRY',
          message: 'Device is already saved in your address book.',
        });
      }
    }

    const now = new Date().toISOString();
    const record: AddressBookRecord = {
      id: randomUUID(),
      ownerUserId,
      organizationId: target.organizationId,
      targetDeviceUuid: target.deviceUuid,
      targetPublicDeviceId: target.publicDeviceId,
      alias: dto.alias.trim(),
      notes: dto.notes?.trim() ?? null,
      tags: dto.tags ?? [],
      createdAt: now,
      updatedAt: now,
    };

    this.entries.set(record.id, record);
    try {
      await this.supabase?.getAdminClient().from('address_book').insert({
        id: record.id,
        owner_user_id: ownerUserId,
        organization_id: record.organizationId,
        target_device_id: record.targetDeviceUuid,
        alias: record.alias,
        notes: record.notes,
        tags: record.tags,
      });
    } catch {
      // Safe best-effort persistence
    }

    await this.audit.record({
      actorUserId: ownerUserId,
      action: 'address_book.create',
      targetType: 'address_book',
      targetId: record.id,
      outcome: 'success',
    });

    return this.hydrateEntry(ownerUserId, record);
  }

  async listEntries(ownerUserId: string, search?: string) {
    const q = search?.trim().toLowerCase() ?? '';
    const owned = [...this.entries.values()].filter((e) => {
      if (e.ownerUserId !== ownerUserId) return false;
      if (!q) return true;
      return (
        e.alias.toLowerCase().includes(q) ||
        e.targetPublicDeviceId.includes(q) ||
        (e.notes?.toLowerCase().includes(q) ?? false) ||
        e.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
    return Promise.all(owned.map((e) => this.hydrateEntry(ownerUserId, e)));
  }

  async updateEntry(ownerUserId: string, entryId: string, dto: UpdateAddressBookEntryDto) {
    const entry = this.requireOwned(ownerUserId, entryId);
    if (dto.alias !== undefined) entry.alias = dto.alias.trim();
    if (dto.notes !== undefined) entry.notes = dto.notes.trim() || null;
    if (dto.tags !== undefined) entry.tags = dto.tags;
    entry.updatedAt = new Date().toISOString();
    return this.hydrateEntry(ownerUserId, entry);
  }

  async removeEntry(ownerUserId: string, entryId: string): Promise<{ deleted: true }> {
    const entry = this.requireOwned(ownerUserId, entryId);
    this.entries.delete(entry.id);
    try {
      await this.supabase?.getAdminClient().from('address_book').delete().eq('id', entry.id);
    } catch {
      // Best-effort
    }
    await this.audit.record({
      actorUserId: ownerUserId,
      action: 'address_book.delete',
      targetType: 'address_book',
      targetId: entry.id,
      outcome: 'success',
    });
    return { deleted: true };
  }

  private requireOwned(ownerUserId: string, entryId: string): AddressBookRecord {
    const entry = this.entries.get(entryId);
    if (!entry) {
      throw new NotFoundException({
        code: 'ADDRESS_BOOK_ENTRY_NOT_FOUND',
        message: 'Address book entry not found.',
      });
    }
    if (entry.ownerUserId !== ownerUserId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_ADDRESS_BOOK_ACCESS',
        message: 'Cannot access another user address book entry.',
      });
    }
    return entry;
  }

  private async hydrateEntry(ownerUserId: string, entry: AddressBookRecord) {
    const device = this.devices.findByUuidOrPublicId(entry.targetDeviceUuid);
    const presenceState: DevicePresenceState =
      !device || device.isRevoked
        ? 'offline'
        : (await this.presence.getDevicePresence(device.deviceUuid)).state;

    return {
      ...entry,
      presenceState,
      lastConnectedAt: this.sessions.lastEndedConnectionBetween(
        ownerUserId,
        entry.targetDeviceUuid,
      ),
    };
  }
}
