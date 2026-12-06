import { inject, injectable } from 'tsyringe';
import { Order } from '@core/entities/order.entity';
import { OrderRepository } from '@core/repositories/order.repository';
import { UserRepository } from '@core/repositories/user.repository';
import { EventPublisher } from '@core/services/event-publisher.service';
import { LoggerService } from '@core/services/logger.service';
import { NotFoundError } from '@core/errors/not-found.error';
import { ValidationError } from '@core/errors/validation.error';
import { Uuid } from '@core/value-objects/uuid.value-object';
import { REPOSITORY_SYMBOLS, SERVICE_SYMBOLS } from '@infrastructure/config/di/symbols';
import { OrderMapper } from '@application/mappers/order.mapper';
import { OrderAssignedPayload } from '@application/realtime/realtime-events';
import { orderAudience } from '@application/realtime/order-audience';

@injectable()
export class AssignOrderDeliveryUseCase {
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
    deliveryUserId: string,
  ): Promise<Order> {
    const order = await this.orderRepository.findById(orderId);

    if (!order) {
      throw new NotFoundError('Pedido', orderId);
    }

    const driver = await this.userRepository.findById(deliveryUserId);

    if (!driver) {
      throw new NotFoundError('Repartidor', deliveryUserId);
    }

    if (driver.getRole() !== 'DELIVERY' || !driver.isActive()) {
      throw new ValidationError('El usuario no es un repartidor activo');
    }

    const previousDeliveryUserId =
      order.getDeliveryUserId()?.getValue() ?? null;

    order.assignDelivery(new Uuid(deliveryUserId));

    const updated = await this.orderRepository.saveAssignment(order);

    this.logger.info('order.assigned', {
      event: 'order.assigned',
      orderId: updated.getId().getValue(),
      deliveryUserId,
      previousDeliveryUserId,
    });

    this.events.publish<OrderAssignedPayload>(
      'order:assigned',
      {
        order: OrderMapper.toDto(updated),
        previousDeliveryUserId,
        acceptedBy: 'ADMIN',
      },
      orderAudience(updated, [previousDeliveryUserId], {
        includeDeliveryRole: true,
      }),
    );

    return updated;
  }
}