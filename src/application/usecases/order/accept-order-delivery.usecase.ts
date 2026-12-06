import { inject, injectable } from 'tsyringe';
import { Order } from '@core/entities/order.entity';
import { Role } from '@core/entities/user.entity';
import { OrderRepository } from '@core/repositories/order.repository';
import { UserRepository } from '@core/repositories/user.repository';
import { EventPublisher } from '@core/services/event-publisher.service';
import { ForbiddenError } from '@core/errors/forbidden.error';
import { NotFoundError } from '@core/errors/not-found.error';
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
  ) {}

  public async execute(orderId: string, requester: { id: string; role: Role }): Promise<Order> {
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

    // Ixar usa este valor para el log order.accepted (fromStatus).
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const fromStatus = before.getStatus();

    const updated = await this.orderRepository.acceptDelivery(orderId, requester.id);

    this.events.publish<OrderAssignedPayload>(
      'order:assigned',
      { order: OrderMapper.toDto(updated), previousDeliveryUserId: null, acceptedBy: 'DELIVERY' },
      orderAudience(updated, [], { includeDeliveryRole: true }),
    );

    return updated;
  }
}
