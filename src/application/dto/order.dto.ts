import { OrderStatus, PaymentMethod } from '@core/entities/order.entity';

export interface OrderPartyDto {
  id: string;
  name: string;
  /** null cuando quien consulta no debe verlo: repartidor viendo un pedido de la bolsa (contrato §3.2). */
  phone: string | null;
}

export interface OrderItemDto {
  id: string;
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
}

export interface OrderDto {
  id: string;
  userId: string;
  customer: OrderPartyDto | null;
  deliveryUserId: string | null;
  deliveryUser: OrderPartyDto | null;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  deliveryAddress: string;
  deliveryReferences: string | null;
  items: OrderItemDto[];
  subtotal: number;
  taxAmount: number;
  total: number;
  cashCollectedAt: string | null;
  deliveredAt: string | null;
  deliveryAcceptedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
