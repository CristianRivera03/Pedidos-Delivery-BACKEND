import { inject, injectable } from 'tsyringe';
import { Order } from '@core/entities/order.entity';
import { OrderRepository } from '@core/repositories/order.repository';
import { UserRepository } from '@core/repositories/user.repository';
import { NotFoundError } from '@core/errors/not-found.error';
import { ValidationError } from '@core/errors/validation.error';
import { Uuid } from '@core/value-objects/uuid.value-object';
import { REPOSITORY_SYMBOLS } from '@infrastructure/config/di/symbols';

@injectable()
export class AssignOrderDeliveryUseCase {
  constructor(
    @inject(REPOSITORY_SYMBOLS.OrderRepository)
    private readonly orderRepository: OrderRepository,
    @inject(REPOSITORY_SYMBOLS.UserRepository)
    private readonly userRepository: UserRepository,
  ) {}

  public async execute(orderId: string, deliveryUserId: string): Promise<Order> {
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

    // Denis emite order:assigned aquí; guarda el id previo antes de reasignar.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const previousDeliveryUserId = order.getDeliveryUserId()?.getValue() ?? null;

    order.assignDelivery(new Uuid(deliveryUserId));

    return this.orderRepository.saveAssignment(order);
  }
}
