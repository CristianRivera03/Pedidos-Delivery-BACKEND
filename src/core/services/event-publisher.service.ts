import { Role } from '@core/entities/user.entity';

export type RealtimeEventName =
  | 'order:created'
  | 'order:status-changed'
  | 'order:assigned'
  | 'product:availability';

export interface EventAudience {
  roles?: Role[];
  userIds?: string[];
  orderId?: string;
  broadcast?: boolean;
}

export interface EventPublisher {
  publish<T>(event: RealtimeEventName, data: T, audience: EventAudience): void;
}
