import { inject, injectable } from 'tsyringe';
import { Role } from '@core/entities/user.entity';
import { KITCHEN_STATUSES, Order } from '@core/entities/order.entity';
import { OrderFilter, OrderRepository } from '@core/repositories/order.repository';
import { PaginatedResult } from '@core/repositories/pagination';
import { REPOSITORY_SYMBOLS } from '@infrastructure/config/di/symbols';

export interface OrderRequester {
  id: string;
  role: Role;
}

@injectable()
export class ListOrdersUseCase {
  constructor(
    @inject(REPOSITORY_SYMBOLS.OrderRepository)
    private readonly orderRepository: OrderRepository,
  ) {}

  public async execute(filter: OrderFilter, requester: OrderRequester): Promise<PaginatedResult<Order>> {
    const scopedFilter: OrderFilter = { ...filter };

    switch (requester.role) {
      case 'CUSTOMER':
        // El cliente solo puede ver sus propias órdenes, sin importar qué filtro envíe.
        scopedFilter.userId = requester.id;
        break;

      case 'DELIVERY':
        // Los suyos (cualquier estado) más la bolsa de pedidos sin repartidor.
        scopedFilter.deliveryScope = requester.id;
        delete scopedFilter.userId;
        break;

      case 'RESTAURANT':
        delete scopedFilter.userId;
        if (scopedFilter.status && !KITCHEN_STATUSES.includes(scopedFilter.status)) {
          return { items: [], total: 0, page: scopedFilter.page ?? 1, limit: scopedFilter.limit ?? 10 };
        }
        if (!scopedFilter.status) {
          scopedFilter.statuses = [...KITCHEN_STATUSES];
        }
        break;

      case 'ADMIN':
        break;
    }

    return this.orderRepository.findPaginated(scopedFilter);
  }
}
