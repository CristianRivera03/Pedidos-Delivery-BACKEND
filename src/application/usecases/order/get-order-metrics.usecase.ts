import { inject, injectable } from 'tsyringe';

import { OrderMetrics, OrderMetricsRepository } from '@core/repositories/order-metrics.repository';

import { getElSalvadorDayRange } from '@application/utils/el-salvador-date.util';

import { REPOSITORY_SYMBOLS } from '@infrastructure/config/di/symbols';

@injectable()
export class GetOrderMetricsUseCase {
  constructor(
    @inject(REPOSITORY_SYMBOLS.OrderMetricsRepository)
    private readonly orderMetricsRepository: OrderMetricsRepository,
  ) {}

  public async execute(now: Date = new Date()): Promise<OrderMetrics> {
    return this.orderMetricsRepository.getMetrics(getElSalvadorDayRange(now));
  }
}
