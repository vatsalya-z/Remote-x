import { Injectable } from '@nestjs/common';

export type NotificationSink = (event: {
  targetDeviceUuid: string;
  type: string;
  sessionId?: string;
  payload: Record<string, unknown>;
  closeCode?: number;
  closeReason?: string;
}) => void;

@Injectable()
export class NotificationsService {
  private readonly sinks = new Set<NotificationSink>();

  registerSink(sink: NotificationSink): () => void {
    this.sinks.add(sink);
    return () => {
      this.sinks.delete(sink);
    };
  }

  pushToDevice(
    targetDeviceUuid: string,
    type: string,
    payload: Record<string, unknown>,
    sessionId?: string,
  ): void {
    for (const sink of this.sinks) {
      sink({ targetDeviceUuid, type, sessionId, payload });
    }
  }

  kickDeviceSocket(targetDeviceUuid: string, code: number, reason: string): void {
    for (const sink of this.sinks) {
      sink({
        targetDeviceUuid,
        type: 'device.revoked',
        payload: { reason },
        closeCode: code,
        closeReason: reason,
      });
    }
  }
}
