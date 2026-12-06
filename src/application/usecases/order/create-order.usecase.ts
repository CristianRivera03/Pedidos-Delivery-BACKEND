
import { inject, injectable } from 'tsyringe';
import { Order, PaymentMethod } from '@core/entities/order.entity';
import { OrderRepository } from '@core/repositories/order.repository';
import { ProductRepository } from '@core/repositories/product.repository';
import { PaymentService } from '@core/services/payment.service';
import { LoggerService } from '@core/services/logger.service';
import { NotFoundError } from '@core/errors/not-found.error';
import { ConflictError } from '@core/errors/conflict.error';
import { ValidationError } from '@core/errors/validation.error';
import { Uuid } from '@core/value-objects/uuid.value-object';
import { REPOSITORY_SYMBOLS, SERVICE_SYMBOLS } from '@infrastructure/config/di/symbols';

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
  ) {}

  public async execute(input: CreateOrderInput): Promise<Order> {
    if (input.items.length === 0) {
      throw new ValidationError('El pedido debe tener al menos un producto');
    }

    // Pre-validación antes de la transacción.
    const lines = [];

    for (const item of input.items) {
      const product = await this.productRepository.findById(item.productId);

      if (!product || !product.isActive()) {
        throw new NotFoundError('Producto', item.productId);
      }

      if (!product.isAvailable()) {
        throw new ConflictError(`El producto '${product.getName()}' está agotado`);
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

    // CASH: pago contra entrega, se confirma de una vez, en una sola escritura.
    if (input.paymentMethod === 'CASH') {
      order.transitionTo('CONFIRMADO');

      const persisted = await this.orderRepository.createWithStockDeduction(order);

      // Observabilidad: pedido creado.
      this.logger.info('order.created', {
        event: 'order.created',
        orderId: persisted.getId().getValue(),
        userId: input.userId,
        status: persisted.getStatus(),
        paymentMethod: persisted.getPaymentMethod(),
        itemsCount: input.items.length,
        total: persisted.getTotal(),
      });

      return persisted;
    }

    // CARD: se persiste en CREADO, se cobra, y luego se confirma.
    const persisted = await this.orderRepository.createWithStockDeduction(order);

    // Observabilidad: pedido creado.
    this.logger.info('order.created', {
      event: 'order.created',
      orderId: persisted.getId().getValue(),
      userId: input.userId,
      status: persisted.getStatus(),
      paymentMethod: persisted.getPaymentMethod(),
      itemsCount: input.items.length,
      total: persisted.getTotal(),
    });

    let chargeSucceeded: boolean;
    try {
      const result = await this.paymentService.charge(persisted.getTotal());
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
        reason: 'payment_rejected',
      });

      // Revierte: el pedido queda CANCELADO y updateStatus devuelve el stock en la misma transacción.
      persisted.transitionTo('CANCELADO');
      await this.orderRepository.updateStatus(persisted, 'CREADO');

      throw new ValidationError('Pago con tarjeta rechazado');
    }

    const previousStatus = persisted.getStatus();

    persisted.transitionTo('CONFIRMADO');

    const updatedOrder = await this.orderRepository.updateStatus(persisted, previousStatus);

    // Observabilidad: cambio de estado durante el checkout.
    this.logger.info('order.status_changed', {
      event: 'order.status_changed',
      orderId: updatedOrder.getId().getValue(),
      previousStatus,
      newStatus: updatedOrder.getStatus(),
    });

    return updatedOrder;
  }
}
