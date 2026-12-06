
import { inject, injectable } from 'tsyringe';
import { Order, OrderStatus } from '@core/entities/order.entity';
import { OrderRepository } from '@core/repositories/order.repository';
import { LoggerService } from '@core/services/logger.service';
import { NotFoundError } from '@core/errors/not-found.error';
import { ForbiddenError } from '@core/errors/forbidden.error';
import { ValidationError } from '@core/errors/validation.error';
import {
  REPOSITORY_SYMBOLS,
  SERVICE_SYMBOLS,
} from '@infrastructure/config/di/symbols';
import { OrderRequester } from '@application/usecases/order/list-orders.usecase';

@injectable()
export class UpdateOrderStatusUseCase {
  constructor(
    @inject(REPOSITORY_SYMBOLS.OrderRepository)
    private readonly orderRepository: OrderRepository,
    @inject(SERVICE_SYMBOLS.LoggerService)
    private readonly logger: LoggerService,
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

    const updatedOrder = await this.orderRepository.update(order);

    // Observabilidad: cambio de estado.
    this.logger.info('order.status_changed', {
      event: 'order.status_changed',
      orderId: updatedOrder.getId().getValue(),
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
        previousStatus,
        newStatus: updatedOrder.getStatus(),
        requesterId: requester.id,
        requesterRole: requester.role,
      });
    }

    return updatedOrder;
  }

  private assertCanTransition(
    order: Order,
    targetStatus: OrderStatus,
    requester: OrderRequester,
  ): void {
    if (requester.role === 'ADMIN') {
      return;
    }

    switch (targetStatus) {
      case 'EN_PREPARACION':
      case 'LISTO':
        if (requester.role !== 'RESTAURANT') {
          throw new ForbiddenError(
            'Solo ADMIN o RESTAURANT pueden mover un pedido a EN_PREPARACION o LISTO',
          );
        }
        return;

      case 'EN_CAMINO':
      case 'ENTREGADO':
        if (requester.role !== 'DELIVERY') {
          throw new ForbiddenError(
            'Solo ADMIN o DELIVERY pueden actualizar este estado',
          );
        }
        return;

      case 'CANCELADO':
        if (
          requester.role !== 'CUSTOMER' ||
          order.getUserId().getValue() !== requester.id
        ) {
          throw new ForbiddenError(
            'Solo el dueño del pedido o ADMIN pueden cancelarlo',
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
