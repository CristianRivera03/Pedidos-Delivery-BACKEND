import { inject, injectable } from 'tsyringe';
import { Order } from '@core/entities/order.entity';
import { Role } from '@core/entities/user.entity';
import { OrderRepository } from '@core/repositories/order.repository';
import { UserRepository } from '@core/repositories/user.repository';
import { EventPublisher } from '@core/services/event-publisher.service';
import { LoggerService } from '@core/services/logger.service';
import { ForbiddenError } from '@core/errors/forbidden.error';
import { NotFoundError } from '@core/errors/not-found.error';
import { ConflictError } from '@core/errors/conflict.error';
import { ValidationError } from '@core/errors/validation.error';
import { REPOSITORY_SYMBOLS, SERVICE_SYMBOLS } from '@infrastructure/config/di/symbols';
import { OrderMapper } from '@application/mappers/order.mapper';
import { OrderAssignedPayload } from '@application/realtime/realtime-events';
import { orderAudience } from '@application/realtime/order-audience';

@injectable()
export class AcceptOrderDeliveryUseCase {
  constructor(
    @inject(REPOSITORY_SYMBOLS.OrderRepository)
    private readonly orderRepository: OrderRepository,
    @inject(REPOSITORY_SYMBOLS.UserRepository)
    private readonly userRepository: UserRepository,
    @inject(SERVICE_SYMBOLS.EventPublisher)
    private readonly events: EventPublisher,
    @inject(SERVICE_SYMBOLS.LoggerService)
    private readonly logger: LoggerService,
  ) {}

  public async execute(
    orderId: string,
    requester: { id: string; role: Role },
  ): Promise<Order> {
    if (requester.role !== 'DELIVERY') {
      throw new ForbiddenError('Solo los repartidores pueden aceptar pedidos');
    }

    const driver = await this.userRepository.findById(requester.id);

    if (!driver || !driver.isActive()) {
      throw new ForbiddenError('Solo los repartidores pueden aceptar pedidos');
    }

    const before = await this.orderRepository.findById(orderId);

    if (!before) {
      throw new NotFoundError('Pedido', orderId);
    }

    const fromStatus = before.getStatus();

    let updated: Order;

    try {
      updated = await this.orderRepository.acceptDelivery(
        orderId,
        requester.id,
      );
    } catch (error) {
      let reason: 'taken' | 'busy' | 'not_in_pool' | undefined;

      if (error instanceof ConflictError) {
        if (
          error.message ===
          'Ya tienes un pedido en curso; entrégalo antes de aceptar otro'
        ) {
          reason = 'busy';
        } else if (
          error.message === 'Otro repartidor ya tomó este pedido'
        ) {
          reason = 'taken';
        }
      } else if (
        error instanceof ValidationError &&
        error.message ===
          'Este pedido ya no está disponible para repartidores'
      ) {
        reason = 'not_in_pool';
      }

      if (reason) {
        this.logger.warn('order.accept_rejected', {
          event: 'order.accept_rejected',
          orderId,
          reason,
        });
      }

      throw error;
    }

    this.logger.info('order.accepted', {
      event: 'order.accepted',
      orderId: updated.getId().getValue(),
      deliveryUserId: requester.id,
      fromStatus,
    });

    this.events.publish<OrderAssignedPayload>(
      'order:assigned',
      {
        order: OrderMapper.toDto(updated),
        previousDeliveryUserId: null,
        acceptedBy: 'DELIVERY',
      },
      orderAudience(updated, [], { includeDeliveryRole: true }),
    );

    return updated;
  }
}