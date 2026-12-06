import { Order, OrderStatus } from '@core/entities/order.entity';
import { PaginatedResult } from '@core/repositories/pagination';

export interface OrderFilter {
  userId?: string;
  deliveryUserId?: string;
  deliveryScope?: string;
  status?: OrderStatus;
  statuses?: OrderStatus[];
  page?: number;
  limit?: number;
}

export interface OrderRepository {
  findById(id: string): Promise<Order | null>;
  findPaginated(filter?: OrderFilter): Promise<PaginatedResult<Order>>;
  createWithStockDeduction(order: Order): Promise<Order>;
  updateStatus(order: Order, expectedStatus: OrderStatus): Promise<Order>;
  saveAssignment(order: Order): Promise<Order>;
  acceptDelivery(orderId: string, deliveryUserId: string): Promise<Order>;
}
