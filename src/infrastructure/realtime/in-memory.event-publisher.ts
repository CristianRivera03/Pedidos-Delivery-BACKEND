import { injectable } from 'tsyringe';

import {
  EventAudience,
  EventPublisher,
  RealtimeEventName,
} from '@core/services/event-publisher.service';

export interface PublishedEvent {
  event: RealtimeEventName;
  data: unknown;
  audience: EventAudience;
}

@injectable()
export class InMemoryEventPublisher implements EventPublisher {
  public published: PublishedEvent[] = [];

  public publish<T>(event: RealtimeEventName, data: T, audience: EventAudience): void {
    this.published.push({ event, data, audience });
  }

  public clear(): void {
    this.published = [];
  }
}
