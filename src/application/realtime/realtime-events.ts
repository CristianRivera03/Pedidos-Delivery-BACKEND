import { OrderDto } from '@application/dto/order.dto';
import { OrderStatus } from '@core/entities/order.entity';

export type OrderCreatedPayload = OrderDto;

export interface OrderStatusChangedPayload {
  order: OrderDto;
  previousStatus: OrderStatus;
}

export interface OrderAssignedPayload {
  order: OrderDto;
  previousDeliveryUserId: string | null;
  acceptedBy: 'DELIVERY' | 'ADMIN';
}

export interface ProductAvailabilityPayload {
  productId: string;
  isAvailable: boolean;
  stock: number;
}
