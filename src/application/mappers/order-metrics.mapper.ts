import { getElSalvadorNowIsoString } from '@application/utils/el-salvador-date.util';
import { OrderMetricsDto } from '@application/dto/order-metrics.dto';
import { OrderMetrics } from '@core/repositories/order-metrics.repository';

export class OrderMetricsMapper {
  public static toDto(metrics: OrderMetrics): OrderMetricsDto {
    return {
      ...metrics,
      generatedAt: getElSalvadorNowIsoString(),
    };
  }
}
