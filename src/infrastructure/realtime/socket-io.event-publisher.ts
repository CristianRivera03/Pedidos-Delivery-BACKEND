import { inject, injectable } from 'tsyringe';
import { Server } from 'socket.io';

import {
  EventAudience,
  EventPublisher,
  RealtimeEventName,
} from '@core/services/event-publisher.service';
import { LoggerService } from '@core/services/logger.service';

import { SERVICE_SYMBOLS } from '@infrastructure/config/di/symbols';
import {
  getCorrelationId,
  generateCorrelationId,
} from '@infrastructure/observability/request-context';
import { getElSalvadorNowIsoString } from '@application/utils/el-salvador-date.util';
import { roomForUser, roomsForAudience } from '@infrastructure/realtime/rooms';

@injectable()
export class SocketIoEventPublisher implements EventPublisher {
  private io?: Server;

  constructor(
    @inject(SERVICE_SYMBOLS.LoggerService) private readonly logger: LoggerService,
  ) {}

  public attach(io: Server): void {
    this.io = io;
  }

  public publish<T>(event: RealtimeEventName, data: T, audience: EventAudience): void {
    if (!this.io) {
      return;
    }

    try {
      const envelope = {
        event,
        data,
        meta: {
          correlationId: getCorrelationId() ?? generateCorrelationId(),
          emittedAt: getElSalvadorNowIsoString(),
        },
      };

      const rooms = roomsForAudience(audience);
      const except = (audience.exceptUserIds ?? []).filter(Boolean).map(roomForUser);

      if (audience.broadcast) {
        this.io.except(except).emit(event, envelope);
      } else if (rooms.length > 0) {
        this.io.to(rooms).except(except).emit(event, envelope);
      }

      this.logger.debug('realtime.event_emitted', {
        event,
        rooms: rooms.length,
        orderId: audience.orderId,
        productId: (data as { productId?: string })?.productId,
      });
    } catch (err) {
      this.logger.error('realtime.publish_failed', { event, error: (err as Error).message });
    }
  }
}
