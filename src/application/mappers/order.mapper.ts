import { toElSalvadorIsoString } from '@application/utils/el-salvador-date.util';
import { OrderDto, OrderItemDto, OrderPartyDto } from '@application/dto/order.dto';
import { Order, OrderParty } from '@core/entities/order.entity';
import { OrderItem } from '@core/entities/order-item.entity';

export class OrderMapper {
  public static toItemDto(item: OrderItem): OrderItemDto {
    return {
      id: item.getId().getValue(),
      productId: item.getProductId().getValue(),
      productName: item.getProductName(),
      unitPrice: item.getUnitPrice(),
      quantity: item.getQuantity(),
      subtotal: item.getSubtotal(),
    };
  }

  public static toPartyDto(party: OrderParty | null): OrderPartyDto | null {
    return party ? { id: party.id, name: party.name, phone: party.phone } : null;
  }

  public static toDto(order: Order): OrderDto {
    return {
      id: order.getId().getValue(),
      userId: order.getUserId().getValue(),
      customer: this.toPartyDto(order.getCustomer()),
      deliveryUserId: order.getDeliveryUserId()?.getValue() ?? null,
      deliveryUser: this.toPartyDto(order.getDeliveryUser()),
      status: order.getStatus(),
      paymentMethod: order.getPaymentMethod(),
      deliveryAddress: order.getDeliveryAddress(),
      deliveryReferences: order.getDeliveryReferences(),
      items: order.getItems().map((item) => this.toItemDto(item)),
      subtotal: order.getSubtotal(),
      taxAmount: order.getTaxAmount(),
      total: order.getTotal(),
      cashCollectedAt: order.getCashCollectedAt()
        ? toElSalvadorIsoString(order.getCashCollectedAt()!)
        : null,
      deliveredAt: order.getDeliveredAt() ? toElSalvadorIsoString(order.getDeliveredAt()!) : null,
      deliveryAcceptedAt: order.getDeliveryAcceptedAt()
        ? toElSalvadorIsoString(order.getDeliveryAcceptedAt()!)
        : null,
      createdAt: toElSalvadorIsoString(order.getCreatedAt()),
      updatedAt: toElSalvadorIsoString(order.getUpdatedAt()),
    };
  }

  public static toDtoList(orders: Order[]): OrderDto[] {
    return orders.map((o) => this.toDto(o));
  }

  /**
   * Contrato §3.2: el teléfono del cliente solo lo ve el repartidor asignado. Para cualquier otro
   * repartidor (pedido en la bolsa o tomado por otro) se devuelve sin teléfono.
   */
  public static redactForOtherDrivers(dto: OrderDto): OrderDto {
    return dto.customer ? { ...dto, customer: { ...dto.customer, phone: null } } : dto;
  }

  public static toDtoFor(order: Order, viewer: { id: string; role: string }): OrderDto {
    const dto = this.toDto(order);
    const isOtherDriver =
      viewer.role === 'DELIVERY' && order.getDeliveryUserId()?.getValue() !== viewer.id;
    return isOtherDriver ? this.redactForOtherDrivers(dto) : dto;
  }

  public static toDtoListFor(orders: Order[], viewer: { id: string; role: string }): OrderDto[] {
    return orders.map((o) => this.toDtoFor(o, viewer));
  }
}
