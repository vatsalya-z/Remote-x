import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional, type NestMiddleware } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NextFunction, Request, Response } from 'express';
import { MetricsService } from '../../modules/metrics/metrics.service';

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  private readonly region: string;
  private readonly instanceId: string;

  constructor(
    @Optional() @Inject(ConfigService) config?: ConfigService,
    @Optional() @Inject(MetricsService) private readonly metrics?: MetricsService,
  ) {
    this.region = config?.get<string>('REMOTEX_REGION') ?? 'ap-south-1';
    this.instanceId = config?.get<string>('REMOTEX_INSTANCE_ID') ?? `inst-${process.pid}`;
  }

  use(req: Request, res: Response, next: NextFunction): void {
    const incomingId = req.headers['x-request-id'];
    const reqId =
      typeof incomingId === 'string' && incomingId.length > 0 && incomingId.length <= 128
        ? incomingId
        : `req_${randomUUID()}`;
    res.setHeader('X-Request-Id', reqId);
    res.setHeader('X-RemoteX-Region', this.region);
    res.setHeader('X-RemoteX-Instance', this.instanceId);

    const startHr = process.hrtime.bigint();
    this.metrics?.incApiRequest();

    res.on('finish', () => {
      const elapsedMs = Number(process.hrtime.bigint() - startHr) / 1_000_000;
      this.metrics?.observeHttpLatencyMs(elapsedMs);
      if (res.statusCode >= 500) {
        this.metrics?.incHttpError();
      }
    });

    next();
  }
}
