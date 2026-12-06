import {
  ACTIVE_STATUSES,
  ASSIGNABLE_STATUSES,
  DELIVERY_POOL_STATUSES,
  Order,
  OrderParty,
  OrderStatus,
} from '@core/entities/order.entity';
import { OrderFilter, OrderRepository } from '@core/repositories/order.repository';
import { PaginatedResult } from '@core/repositories/pagination';
import { NotFoundError } from '@core/errors/not-found.error';
import { ConflictError } from '@core/errors/conflict.error';
import { Uuid } from '@core/value-objects/uuid.value-object';
import { ProductInMemoryRepository } from '@infrastructure/repositories/product.in-memory.repository';
import { UserInMemoryRepository } from '@infrastructure/repositories/user.in-memory.repository';

export class OrderInMemoryRepository implements OrderRepository {
  private orders: Map<string, Order> = new Map();

  constructor(
    private readonly productRepository: ProductInMemoryRepository,
    private readonly userRepository?: UserInMemoryRepository,
  ) {}

  private async toParty(userId: string | null | undefined): Promise<OrderParty | null> {
    if (!userId || !this.userRepository) {
      return null;
    }
    const user = await this.userRepository.findById(userId);
    return user ? { id: user.getId().getValue(), name: user.getName(), phone: user.getPhone() } : null;
  }

  // El repositorio Prisma siempre devuelve objetos frescos desde la consulta,
  // desacoplados de la fila en la base. Reconstruimos el Order aquí también
  // (con o sin userRepository) para que un caso de uso nunca mute por accidente
  // el objeto guardado en el Map antes de que el repositorio confirme el cambio.
  private async attachParties(order: Order): Promise<Order> {
    const customer = await this.toParty(order.getUserId().getValue());
    const deliveryUser = await this.toParty(order.getDeliveryUserId()?.getValue());

    return new Order({
      id: order.getId(),
      userId: order.getUserId(),
      deliveryUserId: order.getDeliveryUserId(),
      status: order.getStatus(),
      paymentMethod: order.getPaymentMethod(),
      deliveryAddress: order.getDeliveryAddress(),
      deliveryReferences: order.getDeliveryReferences(),
      items: order.getItems(),
      subtotal: order.getSubtotal(),
      taxAmount: order.getTaxAmount(),
      total: order.getTotal(),
      cashCollectedAt: order.getCashCollectedAt(),
      deliveredAt: order.getDeliveredAt(),
      deliveryAcceptedAt: order.getDeliveryAcceptedAt(),
      createdAt: order.getCreatedAt(),
      updatedAt: order.getUpdatedAt(),
      customer,
      deliveryUser,
    });
  }

  private isBusy(deliveryUserId: string): boolean {
    return Array.from(this.orders.values()).some(
      (o) => o.getDeliveryUserId()?.getValue() === deliveryUserId && ACTIVE_STATUSES.includes(o.getStatus()),
    );
  }

  public async findById(id: string): Promise<Order | null> {
    const order = this.orders.get(id);
    return order ? this.attachParties(order) : null;
  }

  public async findPaginated(filter?: OrderFilter): Promise<PaginatedResult<Order>> {
    let result = Array.from(this.orders.values());

    if (filter?.userId) {
      result = result.filter((o) => o.getUserId().getValue() === filter.userId);
    }
    if (filter?.deliveryUserId) {
      result = result.filter((o) => o.getDeliveryUserId()?.getValue() === filter.deliveryUserId);
    }
    if (filter?.deliveryScope) {
      const scope = filter.deliveryScope;
      result = result.filter(
        (o) =>
          o.getDeliveryUserId()?.getValue() === scope ||
          (o.getDeliveryUserId() === null && DELIVERY_POOL_STATUSES.includes(o.getStatus())),
      );
    }
    if (filter?.statuses) {
      const statuses = filter.statuses;
      result = result.filter((o) => statuses.includes(o.getStatus()));
    } else if (filter?.status) {
      result = result.filter((o) => o.getStatus() === filter.status);
    }

    result = result.sort((a, b) => b.getCreatedAt().getTime() - a.getCreatedAt().getTime());

    const page = filter?.page && filter.page > 0 ? filter.page : 1;
    const limit = filter?.limit && filter.limit > 0 ? filter.limit : 10;
    const startIndex = (page - 1) * limit;
    const sliced = result.slice(startIndex, startIndex + limit);

    return {
      items: await Promise.all(sliced.map((o) => this.attachParties(o))),
      total: result.length,
      page,
      limit,
    };
  }

  /**
   * Emula la transacción atómica del repositorio Prisma: valida todas las
   * líneas primero y solo después descuenta stock — válido en tests porque
   * JS es single-threaded, no es atomicidad real de base de datos.
   */
  public async createWithStockDeduction(order: Order): Promise<Order> {
    for (const item of order.getItems()) {
      const product = await this.productRepository.findById(item.getProductId().getValue());
      if (!product || !product.isActive()) {
        throw new NotFoundError('Producto', item.getProductId().getValue());
      }
      if (!product.isAvailable()) {
        throw new ConflictError(`El producto '${product.getName()}' está agotado`);
      }
      if (product.getStock() < item.getQuantity()) {
        throw new ConflictError(`Stock insuficiente para el producto '${product.getName()}'`);
      }
    }

    for (const item of order.getItems()) {
      const product = await this.productRepository.findById(item.getProductId().getValue());
      product!.adjustStock(-item.getQuantity());
      await this.productRepository.update(product!);
    }

    this.orders.set(order.getId().getValue(), order);
    return this.attachParties(order);
  }

  public async updateStatus(order: Order, expectedStatus: OrderStatus): Promise<Order> {
    const orderId = order.getId().getValue();
    const stored = this.orders.get(orderId);

    if (!stored || stored.getStatus() !== expectedStatus) {
      throw new ConflictError('El pedido cambió de estado; recarga e intenta de nuevo');
    }

    if (order.getStatus() === 'CANCELADO') {
      for (const item of order.getItems()) {
        const product = await this.productRepository.findById(item.getProductId().getValue());
        if (product) {
          product.adjustStock(item.getQuantity());
          await this.productRepository.update(product);
        }
      }
    }

    this.orders.set(orderId, order);
    return this.attachParties(order);
  }

  public async saveAssignment(order: Order): Promise<Order> {
    const orderId = order.getId().getValue();
    const deliveryUserId = order.getDeliveryUserId()!.getValue();
    const stored = this.orders.get(orderId);

    if (!stored) {
      throw new NotFoundError('Pedido', orderId);
    }
    if (this.isBusy(deliveryUserId)) {
      throw new ConflictError('El repartidor ya tiene un pedido en curso');
    }
    if (!ASSIGNABLE_STATUSES.includes(stored.getStatus())) {
      throw new ConflictError('El pedido cambió de estado; recarga e intenta de nuevo');
    }

    this.orders.set(orderId, order);
    return this.attachParties(order);
  }

  public async acceptDelivery(orderId: string, deliveryUserId: string): Promise<Order> {
    if (this.isBusy(deliveryUserId)) {
      throw new ConflictError('Ya tienes un pedido en curso; entrégalo antes de aceptar otro');
    }

    const order = this.orders.get(orderId);
    if (!order) {
      throw new NotFoundError('Pedido', orderId);
    }

    order.acceptDelivery(new Uuid(deliveryUserId));
    this.orders.set(orderId, order);
    return this.attachParties(order);
  }

  public clear(): void {
    this.orders.clear();
  }
}
