import { Order } from '@core/entities/order.entity';
import { EventPublisher, RealtimeEventName } from '@core/services/event-publisher.service';

import { OrderDto } from '@application/dto/order.dto';
import { OrderMapper } from '@application/mappers/order.mapper';
import { orderAudience } from '@application/realtime/order-audience';

/**
 * Emite un evento de pedido respetando el contrato §3.2: el teléfono del cliente solo lo reciben
 * Admin, Cocina, el propio cliente y el repartidor asignado. El resto de repartidores (la bolsa)
 * recibe el mismo evento sin teléfono. Nadie recibe el evento dos veces.
 */
export function publishOrderEvent<T>(
  events: EventPublisher,
  event: RealtimeEventName,
  order: Order,
  buildPayload: (dto: OrderDto) => T,
  opts: { extraUserIds?: (string | null)[]; includeDeliveryRole?: boolean } = {},
): void {
  const audience = orderAudience(order, opts.extraUserIds ?? [], {
    includeDeliveryRole: opts.includeDeliveryRole,
  });
  const toDrivers = audience.roles?.includes('DELIVERY') ?? false;
  const dto = OrderMapper.toDto(order);

  events.publish<T>(event, buildPayload(dto), {
    ...audience,
    roles: (audience.roles ?? []).filter((role) => role !== 'DELIVERY'),
  });

  if (toDrivers) {
    events.publish<T>(event, buildPayload(OrderMapper.redactForOtherDrivers(dto)), {
      roles: ['DELIVERY'],
      exceptUserIds: audience.userIds,
    });
  }
}
