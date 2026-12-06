import { inject, injectable } from 'tsyringe';
import {
  ACTIVE_STATUSES,
  ASSIGNABLE_STATUSES,
  DELIVERY_POOL_STATUSES,
  Order,
  OrderStatus,
} from '@core/entities/order.entity';
import { OrderFilter, OrderRepository } from '@core/repositories/order.repository';
import { PaginatedResult } from '@core/repositories/pagination';
import { NotFoundError } from '@core/errors/not-found.error';
import { ConflictError } from '@core/errors/conflict.error';
import { ValidationError } from '@core/errors/validation.error';
import { PrismaClient } from '@infrastructure/database/prisma/prisma.client';
import { OrderPrismaMapper } from '@infrastructure/database/prisma/order.prisma.mapper';
import { SERVICE_SYMBOLS } from '@infrastructure/config/di/symbols';
import { Prisma } from '@prisma/client';

const ORDER_INCLUDE = {
  items: true,
  user: { select: { id: true, name: true, phone: true } },
  deliveryUser: { select: { id: true, name: true, phone: true } },
} as const;

@injectable()
export class OrderPrismaRepository implements OrderRepository {
  constructor(
    @inject(SERVICE_SYMBOLS.PrismaClient) private readonly prisma: PrismaClient,
  ) {}

  public async findById(id: string): Promise<Order | null> {
    const raw = await this.prisma.order.findUnique({
      where: { id },
      include: ORDER_INCLUDE,
    });
    return raw ? OrderPrismaMapper.toDomain(raw) : null;
  }

  public async findPaginated(filter?: OrderFilter): Promise<PaginatedResult<Order>> {
    const where: Prisma.OrderWhereInput = {};

    if (filter?.userId) {
      where.userId = filter.userId;
    }
    if (filter?.deliveryUserId) {
      where.deliveryUserId = filter.deliveryUserId;
    }
    if (filter?.deliveryScope) {
      where.OR = [
        { deliveryUserId: filter.deliveryScope },
        { deliveryUserId: null, status: { in: DELIVERY_POOL_STATUSES } },
      ];
    }
    if (filter?.statuses) {
      where.status = { in: filter.statuses };
    } else if (filter?.status) {
      where.status = filter.status;
    }

    const page = filter?.page && filter.page > 0 ? filter.page : 1;
    const limit = filter?.limit && filter.limit > 0 ? filter.limit : 10;
    const skip = (page - 1) * limit;

    const [total, raws] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        include: ORDER_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    return {
      items: raws.map((raw) => OrderPrismaMapper.toDomain(raw)),
      total,
      page,
      limit,
    };
  }

  public async createWithStockDeduction(order: Order): Promise<Order> {
    const created = await this.prisma.$transaction(async (tx) => {
      for (const item of order.getItems()) {
        const productId = item.getProductId().getValue();

        // Chequeo y descuento en un único UPDATE ... WHERE stock >= qty: Postgres
        // bloquea la fila y reevalúa la condición si otra transacción la modificó,
        // así dos checkouts concurrentes no pueden vender el mismo stock.
        const { count } = await tx.product.updateMany({
          where: {
            id: productId,
            isActive: true,
            isAvailable: true,
            deletedAt: null,
            stock: { gte: item.getQuantity() },
          },
          data: { stock: { decrement: item.getQuantity() } },
        });

        if (count === 0) {
          const product = await tx.product.findUnique({ where: { id: productId } });
          if (!product || product.deletedAt || !product.isActive) {
            throw new NotFoundError('Producto', productId);
          }
          if (!product.isAvailable) {
            throw new ConflictError(`El producto '${product.name}' está agotado`);
          }
          throw new ConflictError(`Stock insuficiente para el producto '${product.name}'`);
        }
      }

      return tx.order.create({
        data: OrderPrismaMapper.toCreateData(order),
        include: ORDER_INCLUDE,
      });
    });

    return OrderPrismaMapper.toDomain(created);
  }

  public async updateStatus(order: Order, expectedStatus: OrderStatus): Promise<Order> {
    const orderId = order.getId().getValue();

    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id: orderId, status: expectedStatus },
        data: OrderPrismaMapper.toStatusUpdateData(order),
      });

      if (count === 0) {
        throw new ConflictError('El pedido cambió de estado; recarga e intenta de nuevo');
      }

      if (order.getStatus() === 'CANCELADO') {
        for (const item of order.getItems()) {
          await tx.product.update({
            where: { id: item.getProductId().getValue() },
            data: { stock: { increment: item.getQuantity() } },
          });
        }
      }

      const updated = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: ORDER_INCLUDE });
      return OrderPrismaMapper.toDomain(updated);
    });
  }

  public async saveAssignment(order: Order): Promise<Order> {
    const orderId = order.getId().getValue();
    const deliveryUserId = order.getDeliveryUserId()!.getValue();

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${deliveryUserId}::uuid FOR UPDATE`;

      const activeCount = await tx.order.count({
        where: { deliveryUserId, status: { in: ACTIVE_STATUSES } },
      });
      if (activeCount > 0) {
        throw new ConflictError('El repartidor ya tiene un pedido en curso');
      }

      const { count } = await tx.order.updateMany({
        where: { id: orderId, status: { in: ASSIGNABLE_STATUSES } },
        data: {
          deliveryUserId,
          deliveryAcceptedAt: order.getDeliveryAcceptedAt(),
          updatedAt: order.getUpdatedAt(),
        },
      });

      if (count === 0) {
        throw new ConflictError('El pedido cambió de estado; recarga e intenta de nuevo');
      }

      const updated = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: ORDER_INCLUDE });
      return OrderPrismaMapper.toDomain(updated);
    });
  }

  public async acceptDelivery(orderId: string, deliveryUserId: string): Promise<Order> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${deliveryUserId}::uuid FOR UPDATE`;

      const activeCount = await tx.order.count({
        where: { deliveryUserId, status: { in: ACTIVE_STATUSES } },
      });
      if (activeCount > 0) {
        throw new ConflictError('Ya tienes un pedido en curso; entrégalo antes de aceptar otro');
      }

      const now = new Date();
      const { count } = await tx.order.updateMany({
        where: { id: orderId, deliveryUserId: null, status: { in: DELIVERY_POOL_STATUSES } },
        data: { deliveryUserId, deliveryAcceptedAt: now, updatedAt: now },
      });

      if (count === 0) {
        const existing = await tx.order.findUnique({ where: { id: orderId } });
        if (!existing) {
          throw new NotFoundError('Pedido', orderId);
        }
        if (existing.deliveryUserId) {
          throw new ConflictError('Otro repartidor ya tomó este pedido');
        }
        throw new ValidationError('Este pedido ya no está disponible para repartidores');
      }

      const updated = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: ORDER_INCLUDE });
      return OrderPrismaMapper.toDomain(updated);
    });
  }
}
