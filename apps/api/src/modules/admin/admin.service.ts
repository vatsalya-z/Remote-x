import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { IsString, Length } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { BillingService } from '../billing/billing.service';
import { DevicesService } from '../devices/devices.service';
import { MetricsService } from '../metrics/metrics.service';
import { SupabaseService } from '../supabase/supabase.service';

export interface AbuseReportRecord {
  id: string;
  targetPublicDeviceId: string;
  reason: string;
  status: 'open' | 'resolved';
  reportedByUserId: string;
  createdAt: string;
}

export class CreateAbuseReportDto {
  @IsString()
  @Length(9, 15)
  targetPublicDeviceId!: string;

  @IsString()
  @Length(5, 300)
  reason!: string;
}

@Injectable()
export class AdminService {
  private readonly abuseReports: AbuseReportRecord[] = [];

  constructor(
    @Inject(SupabaseService) private readonly supabase: SupabaseService,
    @Inject(DevicesService) private readonly devices: DevicesService,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(MetricsService) private readonly metrics: MetricsService,
  ) {}

  async getOverview(adminUserId: string) {
    const dbHealth = await this.supabase.checkHealth();
    await this.audit.record({
      actorUserId: adminUserId,
      action: 'admin.overview.read',
      outcome: 'success',
    });

    return {
      apiStatus: 'ok',
      supabaseDatabase: dbHealth,
      activeSubscriptionsCount: this.billing.listAllSubscriptions().length,
      openAbuseReportsCount: this.abuseReports.filter((r) => r.status === 'open').length,
      metricsPreview: this.metrics.renderPrometheusText().split('\n').slice(0, 12),
    };
  }

  async revokeDeviceAsAdmin(adminUserId: string, deviceUuid: string) {
    const target = this.devices.findByUuidOrPublicId(deviceUuid);
    const targetOwner = target?.ownerUserId ?? adminUserId;
    const revoked = await this.devices.revokeDevice(targetOwner, deviceUuid);
    await this.audit.record({
      actorUserId: adminUserId,
      actorDeviceId: revoked.deviceUuid,
      action: 'admin.device.revoke',
      targetType: 'device',
      targetId: revoked.deviceUuid,
      outcome: 'success',
    });
    return revoked;
  }

  listAuditLogs(limit = 50) {
    return this.audit.recentAll(Math.max(1, Math.min(200, limit)));
  }

  listSubscriptions() {
    return this.billing.listAllSubscriptions();
  }

  listAbuseReports() {
    return this.abuseReports;
  }

  async createAbuseReport(adminUserId: string, dto: CreateAbuseReportDto) {
    const rec: AbuseReportRecord = {
      id: randomUUID(),
      targetPublicDeviceId: dto.targetPublicDeviceId.replace(/\s+/g, ''),
      reason: dto.reason.trim(),
      status: 'open',
      reportedByUserId: adminUserId,
      createdAt: new Date().toISOString(),
    };
    this.abuseReports.unshift(rec);
    await this.audit.record({
      actorUserId: adminUserId,
      action: 'admin.abuse_report.create',
      targetType: 'abuse_report',
      targetId: rec.id,
      outcome: 'success',
    });
    return rec;
  }
}
