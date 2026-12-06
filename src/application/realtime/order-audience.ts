import { Order } from '@core/entities/order.entity';
import { EventAudience } from '@core/services/event-publisher.service';

export function orderAudience(
  order: Order,
  extraUserIds: (string | null)[] = [],
  opts: { includeDeliveryRole?: boolean } = {},
): EventAudience {
  const includeDelivery = opts.includeDeliveryRole || order.getDeliveryUserId() === null;

  return {
    roles: ['ADMIN', 'RESTAURANT', ...(includeDelivery ? (['DELIVERY'] as const) : [])],
    userIds: [
      ...new Set(
        [order.getUserId().getValue(), order.getDeliveryUserId()?.getValue() ?? null, ...extraUserIds].filter(
          (id): id is string => Boolean(id),
        ),
      ),
    ],
    orderId: order.getId().getValue(),
  };
}
