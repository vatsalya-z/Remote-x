import { Injectable, type BeforeApplicationShutdown } from '@nestjs/common';

@Injectable()
export class HealthService implements BeforeApplicationShutdown {
  private draining = false;
  private readonly startedAtMs = Date.now();

  isDraining(): boolean {
    return this.draining;
  }

  setDraining(draining: boolean): void {
    this.draining = draining;
  }

  uptimeSeconds(): number {
    return Math.floor((Date.now() - this.startedAtMs) / 1000);
  }

  beforeApplicationShutdown(): void {
    this.draining = true;
  }
}
