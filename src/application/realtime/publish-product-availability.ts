import { EventPublisher } from '@core/services/event-publisher.service';
import { LoggerService } from '@core/services/logger.service';
import { ProductRepository } from '@core/repositories/product.repository';

import { ProductAvailabilityPayload } from '@application/realtime/realtime-events';

export async function publishProductAvailability(
  products: ProductRepository,
  events: EventPublisher,
  productIds: string[],
  logger: LoggerService,
): Promise<void> {
  for (const id of new Set(productIds)) {
    try {
      const product = await products.findById(id);
      if (product) {
        events.publish<ProductAvailabilityPayload>(
          'product:availability',
          { productId: id, isAvailable: product.isAvailable(), stock: product.getStock() },
          { broadcast: true },
        );
      }
    } catch (err) {
      logger.error('realtime.publish_failed', {
        event: 'product:availability',
        error: (err as Error).message,
      });
    }
  }
}
