import { inject, injectable } from 'tsyringe';
import { Product } from '@core/entities/product.entity';
import { ProductRepository } from '@core/repositories/product.repository';
import { EventPublisher } from '@core/services/event-publisher.service';
import { LoggerService } from '@core/services/logger.service';
import { NotFoundError } from '@core/errors/not-found.error';
import { REPOSITORY_SYMBOLS, SERVICE_SYMBOLS } from '@infrastructure/config/di/symbols';
import { ProductAvailabilityPayload } from '@application/realtime/realtime-events';

@injectable()
export class UpdateProductAvailabilityUseCase {
  constructor(
    @inject(REPOSITORY_SYMBOLS.ProductRepository)
    private readonly productRepository: ProductRepository,
    @inject(SERVICE_SYMBOLS.EventPublisher)
    private readonly events: EventPublisher,
    @inject(SERVICE_SYMBOLS.LoggerService)
    private readonly logger: LoggerService,
  ) {}

  public async execute(
    id: string,
    isAvailable: boolean,
  ): Promise<Product> {
    const product = await this.productRepository.setAvailability(
      id,
      isAvailable,
    );

    if (!product) {
      throw new NotFoundError('Producto', id);
    }

    this.logger.info('product.availability_changed', {
      event: 'product.availability_changed',
      productId: product.getId().getValue(),
      isAvailable: product.isAvailable(),
    });

    this.events.publish<ProductAvailabilityPayload>(
      'product:availability',
      {
        productId: product.getId().getValue(),
        isAvailable: product.isAvailable(),
        stock: product.getStock(),
      },
      { broadcast: true },
    );

    return product;
  }
}