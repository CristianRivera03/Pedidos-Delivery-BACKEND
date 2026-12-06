
import { inject, injectable } from 'tsyringe';
import { Order, PaymentMethod } from '@core/entities/order.entity';
import { OrderRepository } from '@core/repositories/order.repository';
import { ProductRepository } from '@core/repositories/product.repository';
import { PaymentService } from '@core/services/payment.service';
import { LoggerService } from '@core/services/logger.service';
import { EventPublisher } from '@core/services/event-publisher.service';
import { NotFoundError } from '@core/errors/not-found.error';
import { ConflictError } from '@core/errors/conflict.error';
import { ValidationError } from '@core/errors/validation.error';
import { Uuid } from '@core/value-objects/uuid.value-object';
import { REPOSITORY_SYMBOLS, SERVICE_SYMBOLS } from '@infrastructure/config/di/symbols';
import { OrderMapper } from '@application/mappers/order.mapper';
import { OrderCreatedPayload } from '@application/realtime/realtime-events';
import { orderAudience } from '@application/realtime/order-audience';
import { publishProductAvailability } from '@application/realtime/publish-product-availability';

export interface CreateOrderInput {
  userId: string;
  paymentMethod: PaymentMethod;
  deliveryAddress: string;
  deliveryReferences: string;
  items: { productId: string; quantity: number }[];
}

@injectable()
export class CreateOrderUseCase {
  constructor(
    @inject(REPOSITORY_SYMBOLS.ProductRepository)
    private readonly productRepository: ProductRepository,
    @inject(REPOSITORY_SYMBOLS.OrderRepository)
    private readonly orderRepository: OrderRepository,
    @inject(SERVICE_SYMBOLS.PaymentService)
    private readonly paymentService: PaymentService,
    @inject(SERVICE_SYMBOLS.LoggerService)
    private readonly logger: LoggerService,
    @inject(SERVICE_SYMBOLS.EventPublisher)
    private readonly events: EventPublisher,
  ) {}

  private async emitOrderCreated(order: Order): Promise<void> {
    this.events.publish<OrderCreatedPayload>(
      'order:created',
      OrderMapper.toDto(order),
      orderAudience(order),
    );

    await publishProductAvailability(
      this.productRepository,
      this.events,
      order.getItems().map((item) => item.getProductId().getValue()),
      this.logger,
    );
  }

  public async execute(input: CreateOrderInput): Promise<Order> {
    if (input.items.length === 0) {
      throw new ValidationError('El pedido debe tener al menos un producto');
    }

    const lines = [];

    for (const item of input.items) {
      const product = await this.productRepository.findById(item.productId);

      if (!product || !product.isActive()) {
        throw new NotFoundError('Producto', item.productId);
      }

      if (!product.isAvailable()) {
        throw new ConflictError(
          `El producto '${product.getName()}' está agotado`,
        );
      }

      if (product.getStock() < item.quantity) {
        throw new ConflictError(
          `Stock insuficiente para el producto '${product.getName()}'`,
        );
      }

      lines.push({
        productId: new Uuid(item.productId),
        productName: product.getName(),
        unitPrice: product.getPrice(),
        quantity: item.quantity,
      });
    }

    const order = Order.create({
      userId: new Uuid(input.userId),
      paymentMethod: input.paymentMethod,
      deliveryAddress: input.deliveryAddress,
      deliveryReferences: input.deliveryReferences,
      items: lines,
    });

    // CASH: pago contra entrega.
    if (input.paymentMethod === 'CASH') {
      order.transitionTo('CONFIRMADO');

      const persisted =
        await this.orderRepository.createWithStockDeduction(order);

      // Observabilidad: pedido creado.
      this.logger.info('order.created', {
        event: 'order.created',
        orderId: persisted.getId().getValue(),
        userId: input.userId,
        customerId: input.userId,
        status: persisted.getStatus(),
        paymentMethod: persisted.getPaymentMethod(),
        itemsCount: input.items.length,
        total: persisted.getTotal(),
      });

      await this.emitOrderCreated(persisted);

      return persisted;
    }

    // CARD: se persiste, se cobra y se confirma.
    const persisted =
      await this.orderRepository.createWithStockDeduction(order);

    this.logger.info('order.created', {
      event: 'order.created',
      orderId: persisted.getId().getValue(),
      userId: input.userId,
      customerId: input.userId,
      status: persisted.getStatus(),
      paymentMethod: persisted.getPaymentMethod(),
      itemsCount: input.items.length,
      total: persisted.getTotal(),
    });

    let chargeSucceeded: boolean;

    try {
      const result = await this.paymentService.charge(
        persisted.getTotal(),
      );

      chargeSucceeded = result.success;
    } catch {
      chargeSucceeded = false;
    }

    if (!chargeSucceeded) {
      // Observabilidad: pago rechazado.
      this.logger.warn('order.payment_rejected', {
        event: 'order.payment_rejected',
        orderId: persisted.getId().getValue(),
        userId: input.userId,
        status: persisted.getStatus(),
        paymentMethod: 'CARD',
        total: persisted.getTotal(),
        reason: 'payment_rejected',
      });

      persisted.transitionTo('CANCELADO');

      const cancelled = await this.orderRepository.updateStatus(
        persisted,
        'CREADO',
      );

      this.logger.info('order.status_changed', {
        event: 'order.status_changed',
        orderId: cancelled.getId().getValue(),
        from: 'CREADO',
        to: cancelled.getStatus(),
      });

      this.logger.info('order.cancelled', {
        event: 'order.cancelled',
        orderId: cancelled.getId().getValue(),
        from: 'CREADO',
        restoredItems: cancelled
          .getItems()
          .reduce((sum, item) => sum + item.getQuantity(), 0),
      });

      throw new ValidationError('Pago con tarjeta rechazado');
    }

    const previousStatus = persisted.getStatus();

    persisted.transitionTo('CONFIRMADO');

    const updatedOrder = await this.orderRepository.updateStatus(
      persisted,
      previousStatus,
    );

    this.logger.info('order.status_changed', {
      event: 'order.status_changed',
      orderId: updatedOrder.getId().getValue(),
      from: previousStatus,
      to: updatedOrder.getStatus(),
      previousStatus,
      newStatus: updatedOrder.getStatus(),
    });

    await this.emitOrderCreated(updatedOrder);

    return updatedOrder;
  }
}
