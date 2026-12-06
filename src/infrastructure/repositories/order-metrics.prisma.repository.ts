import { inject, injectable } from 'tsyringe';

import { ACTIVE_STATUSES } from '@core/entities/order.entity';
import { OrderMetrics, OrderMetricsRepository } from '@core/repositories/order-metrics.repository';

import { PrismaClient } from '@infrastructure/database/prisma/prisma.client';
import { SERVICE_SYMBOLS } from '@infrastructure/config/di/symbols';

type ActiveByStatus = OrderMetrics['activeByStatus'];

const ZERO_ACTIVE_BY_STATUS: ActiveByStatus = { CONFIRMADO: 0, EN_PREPARACION: 0, LISTO: 0, EN_CAMINO: 0 };

@injectable()
export class OrderMetricsPrismaRepository implements OrderMetricsRepository {
  constructor(
    @inject(SERVICE_SYMBOLS.PrismaClient) private readonly prisma: PrismaClient,
  ) {}

  public async getMetrics(range: { from: Date; to: Date }): Promise<OrderMetrics> {
    const [ordersToday, delivered, cancelledToday, activeGroups, customersTotal] = await Promise.all([
      this.prisma.order.count({
        where: { createdAt: { gte: range.from, lt: range.to }, status: { not: 'CREADO' } },
      }),
      this.prisma.order.findMany({
        where: { status: 'ENTREGADO', deliveredAt: { gte: range.from, lt: range.to } },
        select: { createdAt: true, deliveredAt: true, total: true },
      }),
      this.prisma.order.count({
        where: { status: 'CANCELADO', updatedAt: { gte: range.from, lt: range.to } },
      }),
      this.prisma.order.groupBy({
        by: ['status'],
        where: { status: { in: ACTIVE_STATUSES } },
        _count: { _all: true },
      }),
      this.prisma.user.count({ where: { role: 'CUSTOMER', isActive: true } }),
    ]);

    const revenueToday = Math.round(delivered.reduce((sum, o) => sum + Number(o.total), 0) * 100) / 100;

    const avgDeliveryMinutesToday =
      delivered.length === 0
        ? null
        : Math.round(
            (delivered.reduce(
              (sum, o) => sum + (o.deliveredAt!.getTime() - o.createdAt.getTime()) / 60_000,
              0,
            ) /
              delivered.length) *
              10,
          ) / 10;

    const activeByStatus = { ...ZERO_ACTIVE_BY_STATUS };
    for (const group of activeGroups) {
      activeByStatus[group.status as keyof typeof activeByStatus] = group._count._all;
    }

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
