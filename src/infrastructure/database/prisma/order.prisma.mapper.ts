import { Order as PrismaOrder, OrderItem as PrismaOrderItem, Prisma } from '@prisma/client';
import { Order, OrderParty } from '@core/entities/order.entity';
import { OrderItem } from '@core/entities/order-item.entity';
import { Uuid } from '@core/value-objects/uuid.value-object';

type PrismaOrderParty = { id: string; name: string; phone: string } | null;

type PrismaOrderWithItems = PrismaOrder & {
  items: PrismaOrderItem[];
  user?: PrismaOrderParty;
  deliveryUser?: PrismaOrderParty;
};

function toParty(party: PrismaOrderParty | undefined): OrderParty | null {
  return party ? { id: party.id, name: party.name, phone: party.phone } : null;
}

export class OrderPrismaMapper {
  public static toDomain(raw: PrismaOrderWithItems): Order {
    const items = raw.items.map(
      (item) =>
        new OrderItem({
          id: new Uuid(item.id),
          productId: new Uuid(item.productId),
          productName: item.productName,
          unitPrice: Number(item.unitPrice),
          quantity: item.quantity,
          subtotal: Number(item.subtotal),
        }),
    );

    return new Order({
      id: new Uuid(raw.id),
      userId: new Uuid(raw.userId),
      deliveryUserId: raw.deliveryUserId ? new Uuid(raw.deliveryUserId) : null,
      status: raw.status,
      paymentMethod: raw.paymentMethod,
      deliveryAddress: raw.deliveryAddress,
      deliveryReferences: raw.deliveryReferences,
      items,
      subtotal: Number(raw.subtotal),
      taxAmount: Number(raw.taxAmount),
      total: Number(raw.total),
      cashCollectedAt: raw.cashCollectedAt,
      deliveredAt: raw.deliveredAt,
      deliveryAcceptedAt: raw.deliveryAcceptedAt,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
      customer: toParty(raw.user),
      deliveryUser: toParty(raw.deliveryUser),
    });
  }

  public static toCreateData(order: Order): Prisma.OrderCreateInput {
    return {
      id: order.getId().getValue(),
      status: order.getStatus(),
      paymentMethod: order.getPaymentMethod(),
      deliveryAddress: order.getDeliveryAddress(),
      deliveryReferences: order.getDeliveryReferences(),
      subtotal: order.getSubtotal(),
      taxAmount: order.getTaxAmount(),
      total: order.getTotal(),
      cashCollectedAt: order.getCashCollectedAt(),
      user: {
        connect: { id: order.getUserId().getValue() },
      },
      items: {
        create: order.getItems().map((item) => ({
          id: item.getId().getValue(),
          productName: item.getProductName(),
          unitPrice: item.getUnitPrice(),
          quantity: item.getQuantity(),
          subtotal: item.getSubtotal(),
          product: {
            connect: { id: item.getProductId().getValue() },
          },
        })),
      },
    };
  }

  public static toStatusUpdateData(order: Order): Prisma.OrderUpdateInput {
    return {
      status: order.getStatus(),
      cashCollectedAt: order.getCashCollectedAt(),
      deliveredAt: order.getDeliveredAt(),
      updatedAt: order.getUpdatedAt(),
    };
  }
}
