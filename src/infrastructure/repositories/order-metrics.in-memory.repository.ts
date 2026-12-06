import { ACTIVE_STATUSES } from '@core/entities/order.entity';
import { OrderMetrics, OrderMetricsRepository } from '@core/repositories/order-metrics.repository';
import { OrderRepository } from '@core/repositories/order.repository';
import { UserRepository } from '@core/repositories/user.repository';

type ActiveByStatus = OrderMetrics['activeByStatus'];

const ZERO_ACTIVE_BY_STATUS: ActiveByStatus = { CONFIRMADO: 0, EN_PREPARACION: 0, LISTO: 0, EN_CAMINO: 0 };

function isWithin(date: Date, from: Date, to: Date): boolean {
  return date.getTime() >= from.getTime() && date.getTime() < to.getTime();
}

export class OrderMetricsInMemoryRepository implements OrderMetricsRepository {
  constructor(
    private readonly orders: OrderRepository,
    private readonly users: UserRepository,
  ) {}

  public async getMetrics(range: { from: Date; to: Date }): Promise<OrderMetrics> {
    const { items: orders } = await this.orders.findPaginated({ limit: 100_000 });
    const users = await this.users.findAll();

    const ordersToday = orders.filter(
      (o) => o.getStatus() !== 'CREADO' && isWithin(o.getCreatedAt(), range.from, range.to),
    ).length;

    const delivered = orders.filter(
      (o) => o.getStatus() === 'ENTREGADO' && o.getDeliveredAt() && isWithin(o.getDeliveredAt()!, range.from, range.to),
    );

    const cancelledToday = orders.filter(
      (o) => o.getStatus() === 'CANCELADO' && isWithin(o.getUpdatedAt(), range.from, range.to),
    ).length;

    const revenueToday = Math.round(delivered.reduce((sum, o) => sum + o.getTotal(), 0) * 100) / 100;

    const avgDeliveryMinutesToday =
      delivered.length === 0
        ? null
        : Math.round(
            (delivered.reduce(
              (sum, o) => sum + (o.getDeliveredAt()!.getTime() - o.getCreatedAt().getTime()) / 60_000,
              0,
            ) /
              delivered.length) *
              10,
          ) / 10;

    const activeByStatus = { ...ZERO_ACTIVE_BY_STATUS };
    for (const status of ACTIVE_STATUSES) {
      activeByStatus[status as keyof typeof activeByStatus] = orders.filter(
        (o) => o.getStatus() === status,
      ).length;
    }

    const customersTotal = users.filter((u) => u.getRole() === 'CUSTOMER' && u.isActive()).length;

    return {
      ordersToday,
      deliveredToday: delivered.length,
      cancelledToday,
      revenueToday,
      avgDeliveryMinutesToday,
      activeByStatus,
      customersTotal,
    };
  }
}
