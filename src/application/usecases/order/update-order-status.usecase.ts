
import { inject, injectable } from 'tsyringe';
import {
  CUSTOMER_CANCELLABLE_STATUSES,
  Order,
  OrderStatus,
} from '@core/entities/order.entity';
import { OrderRepository } from '@core/repositories/order.repository';
import { ProductRepository } from '@core/repositories/product.repository';
import { LoggerService } from '@core/services/logger.service';
import { EventPublisher } from '@core/services/event-publisher.service';
import { NotFoundError } from '@core/errors/not-found.error';
import { ForbiddenError } from '@core/errors/forbidden.error';
import { ValidationError } from '@core/errors/validation.error';
import {
  REPOSITORY_SYMBOLS,
  SERVICE_SYMBOLS,
} from '@infrastructure/config/di/symbols';
import { OrderRequester } from '@application/usecases/order/list-orders.usecase';
import { OrderMapper } from '@application/mappers/order.mapper';
import { OrderStatusChangedPayload } from '@application/realtime/realtime-events';
import { orderAudience } from '@application/realtime/order-audience';
import { publishProductAvailability } from '@application/realtime/publish-product-availability';

@injectable()
export class UpdateOrderStatusUseCase {
  constructor(
    @inject(REPOSITORY_SYMBOLS.OrderRepository)
    private readonly orderRepository: OrderRepository,
    @inject(REPOSITORY_SYMBOLS.ProductRepository)
    private readonly productRepository: ProductRepository,
    @inject(SERVICE_SYMBOLS.LoggerService)
    private readonly logger: LoggerService,
    @inject(SERVICE_SYMBOLS.EventPublisher)
    private readonly events: EventPublisher,
  ) {}

  public async execute(
    id: string,
    targetStatus: OrderStatus,
    requester: OrderRequester,
  ): Promise<Order> {
    const order = await this.orderRepository.findById(id);

    if (!order) {
      throw new NotFoundError('Pedido', id);
    }

    this.assertCanTransition(order, targetStatus, requester);

    const previousStatus = order.getStatus();

    order.transitionTo(targetStatus);

    const updatedOrder = await this.orderRepository.updateStatus(
      order,
      previousStatus,
    );

    // Observabilidad: cambio de estado.
    this.logger.info('order.status_changed', {
      event: 'order.status_changed',
      orderId: updatedOrder.getId().getValue(),
      from: previousStatus,
      to: updatedOrder.getStatus(),
      previousStatus,
      newStatus: updatedOrder.getStatus(),
      requesterId: requester.id,
      requesterRole: requester.role,
    });

    // Observabilidad: pedido cancelado.
    if (targetStatus === 'CANCELADO') {
      this.logger.info('order.cancelled', {
        event: 'order.cancelled',
        orderId: updatedOrder.getId().getValue(),
        from: previousStatus,
        restoredItems: updatedOrder
          .getItems()
          .reduce((sum, item) => sum + item.getQuantity(), 0),
        previousStatus,
        newStatus: updatedOrder.getStatus(),
        requesterId: requester.id,
        requesterRole: requester.role,
      });
    }

    this.events.publish<OrderStatusChangedPayload>(
      'order:status-changed',
      {
        order: OrderMapper.toDto(updatedOrder),
        previousStatus,
      },
      orderAudience(updatedOrder),
    );

    if (targetStatus === 'CANCELADO') {
      await publishProductAvailability(
        this.productRepository,
        this.events,
        updatedOrder
          .getItems()
          .map((item) => item.getProductId().getValue()),
        this.logger,
      );
    }

    return updatedOrder;
  }

  private assertCanTransition(
    order: Order,
    targetStatus: OrderStatus,
    requester: OrderRequester,
  ): void {
    switch (targetStatus) {
      case 'EN_PREPARACION':
      case 'LISTO':
        if (
          requester.role !== 'RESTAURANT' &&
          requester.role !== 'ADMIN'
        ) {
          throw new ForbiddenError(
            'Solo ADMIN o RESTAURANT pueden mover un pedido a EN_PREPARACION o LISTO',
          );
        }
        return;

      case 'EN_CAMINO':
      case 'ENTREGADO':
        if (requester.role === 'ADMIN') {
          return;
        }

        if (requester.role !== 'DELIVERY') {
          throw new ForbiddenError(
            'Solo ADMIN o DELIVERY pueden actualizar este estado',
          );
        }

        if (order.getDeliveryUserId()?.getValue() !== requester.id) {
          throw new ForbiddenError(
            'Este pedido no está asignado a ti',
          );
        }
        return;

      case 'CANCELADO':
        if (requester.role === 'ADMIN') {
          return;
        }

        if (
          requester.role !== 'CUSTOMER' ||
          order.getUserId().getValue() !== requester.id
        ) {
          throw new ForbiddenError(
            'Solo el dueño del pedido o ADMIN pueden cancelarlo',
          );
        }

        if (!CUSTOMER_CANCELLABLE_STATUSES.includes(order.getStatus())) {
          throw new ForbiddenError(
            'Solo puedes cancelar tu pedido mientras está confirmado',
          );
        }
        return;

      default:
        throw new ValidationError(
          `Estado destino inválido: ${targetStatus}`,
        );
    }
  }
}
