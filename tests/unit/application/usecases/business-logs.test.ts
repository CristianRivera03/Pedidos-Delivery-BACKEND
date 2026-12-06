
import 'reflect-metadata';
import { CreateOrderUseCase } from '@application/usecases/order/create-order.usecase';
import { UpdateOrderStatusUseCase } from '@application/usecases/order/update-order-status.usecase';
import { AcceptOrderDeliveryUseCase } from '@application/usecases/order/accept-order-delivery.usecase';
import { AssignOrderDeliveryUseCase } from '@application/usecases/order/assign-order-delivery.usecase';
import { UpdateProductAvailabilityUseCase } from '@application/usecases/product/update-product-availability.usecase';
import { Product } from '@core/entities/product.entity';
import { PaymentMethod } from '@core/entities/order.entity';
import { User } from '@core/entities/user.entity';
import { Uuid } from '@core/value-objects/uuid.value-object';
import { Email } from '@core/value-objects/email.value-object';
import { ConflictError } from '@core/errors/conflict.error';
import { ValidationError } from '@core/errors/validation.error';
import { ProductInMemoryRepository } from '@infrastructure/repositories/product.in-memory.repository';
import { OrderInMemoryRepository } from '@infrastructure/repositories/order.in-memory.repository';
import { UserInMemoryRepository } from '@infrastructure/repositories/user.in-memory.repository';
import { InMemoryEventPublisher } from '@infrastructure/realtime/in-memory.event-publisher';

describe('Observabilidad: logs de negocio', () => {
  const customerId = new Uuid().getValue();

  let products: ProductInMemoryRepository;
  let orders: OrderInMemoryRepository;
  let users: UserInMemoryRepository;
  let events: InMemoryEventPublisher;
  let product: Product;

  let logger: {
    info: jest.Mock;
    warn: jest.Mock;
    error: jest.Mock;
    debug: jest.Mock;
  };

  let createOrder: CreateOrderUseCase;
  let acceptOrder: AcceptOrderDeliveryUseCase;
  let updateStatus: UpdateOrderStatusUseCase;
  let assignOrder: AssignOrderDeliveryUseCase;
  let updateAvailability: UpdateProductAvailabilityUseCase;

  beforeEach(async () => {
    products = new ProductInMemoryRepository();
    users = new UserInMemoryRepository();
    orders = new OrderInMemoryRepository(products, users);
    events = new InMemoryEventPublisher();

    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      debug: jest.fn(),
    };

    product = await products.create(
      Product.create({
        categoryId: new Uuid(),
        name: 'Hamburguesa',
        price: 5,
        stock: 10,
      }),
    );

    createOrder = new CreateOrderUseCase(
      products,
      orders,
      {
        charge: async () => ({
          success: false,
          transactionId: '',
        }),
      },
      logger,
      events,
    );

    acceptOrder = new AcceptOrderDeliveryUseCase(
      orders, users, events, logger,
    );

    updateStatus = new UpdateOrderStatusUseCase(
      orders, products, logger, events,
    );

    assignOrder = new AssignOrderDeliveryUseCase(
      orders, users, events, logger,
    );

    updateAvailability = new UpdateProductAvailabilityUseCase(
      products, events, logger,
    );
  });

  const checkout = (paymentMethod: PaymentMethod = 'CASH') =>
    createOrder.execute({
      userId: customerId,
      paymentMethod,
      deliveryAddress: 'Colonia Escalón, San Salvador',
      deliveryReferences: 'Portón negro frente a la tienda',
      items: [
        {
          productId: product.getId().getValue(),
          quantity: 2,
        },
      ],
    });

  async function driver() {
    const id = new Uuid();

    await users.create(
      new User({
        id,
        email: new Email(
          `repartidor-${id.getValue()}@example.com`,
        ),
        name: 'Repartidor',
        phone: '70123456',
        passwordHash: 'hash-de-prueba',
        role: 'DELIVERY',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    );

    return {
      id: id.getValue(),
      role: 'DELIVERY' as const,
    };
  }

  it('registra creación y cancelación con cliente, estados y unidades restauradas', async () => {
    const order = await checkout();
    const orderId = order.getId().getValue();

    expect(logger.info).toHaveBeenCalledWith(
      'order.created',
      expect.objectContaining({
        orderId,
        customerId,
        total: 11.3,
        itemsCount: 1,
        paymentMethod: 'CASH',
      }),
    );

    await updateStatus.execute(orderId, 'CANCELADO', {
      id: customerId,
      role: 'CUSTOMER',
    });

    expect(logger.info).toHaveBeenCalledWith(
      'order.status_changed',
      expect.objectContaining({
        orderId,
        from: 'CONFIRMADO',
        to: 'CANCELADO',
      }),
    );

    expect(logger.info).toHaveBeenCalledWith(
      'order.cancelled',
      expect.objectContaining({
        orderId,
        from: 'CONFIRMADO',
        restoredItems: 2,
      }),
    );

    expect(product.getStock()).toBe(10);
  });

  it('registra el total del pago rechazado y la cancelación compensatoria', async () => {
    await expect(checkout('CARD')).rejects.toThrow(
      ValidationError,
    );

    expect(logger.warn).toHaveBeenCalledWith(
      'order.payment_rejected',
      expect.objectContaining({
        orderId: expect.any(String),
        total: 11.3,
      }),
    );

    expect(logger.info).toHaveBeenCalledWith(
      'order.cancelled',
      expect.objectContaining({
        from: 'CREADO',
        restoredItems: 2,
      }),
    );

    expect(product.getStock()).toBe(10);
    expect(events.published).toHaveLength(0);
  });

  it('registra aceptación sin cambiar el evento WebSocket', async () => {
    const orderId = (await checkout()).getId().getValue();
    const requester = await driver();

    await acceptOrder.execute(orderId, requester);

    expect(logger.info).toHaveBeenCalledWith(
      'order.accepted',
      expect.objectContaining({
        orderId,
        deliveryUserId: requester.id,
        fromStatus: 'CONFIRMADO',
      }),
    );

    expect(
      events.published.some(
        (event) => event.event === 'order:assigned',
      ),
    ).toBe(true);
  });

  it('registra taken si otro repartidor aceptó primero', async () => {
    const orderId = (await checkout()).getId().getValue();

    await acceptOrder.execute(orderId, await driver());

    await expect(
      acceptOrder.execute(orderId, await driver()),
    ).rejects.toThrow(ConflictError);

    expect(logger.warn).toHaveBeenCalledWith(
      'order.accept_rejected',
      expect.objectContaining({
        orderId,
        reason: 'taken',
      }),
    );
  });

  it('registra busy si el repartidor tiene otro pedido', async () => {
    const requester = await driver();

    await acceptOrder.execute(
      (await checkout()).getId().getValue(),
      requester,
    );

    const orderId = (await checkout()).getId().getValue();

    await expect(
      acceptOrder.execute(orderId, requester),
    ).rejects.toThrow(ConflictError);

    expect(logger.warn).toHaveBeenCalledWith(
      'order.accept_rejected',
      expect.objectContaining({
        orderId,
        reason: 'busy',
      }),
    );
  });

  it('registra not_in_pool si el pedido fue cancelado', async () => {
    const orderId = (await checkout()).getId().getValue();

    await updateStatus.execute(orderId, 'CANCELADO', {
      id: customerId,
      role: 'CUSTOMER',
    });

    await expect(
      acceptOrder.execute(orderId, await driver()),
    ).rejects.toThrow(ValidationError);

    expect(logger.warn).toHaveBeenCalledWith(
      'order.accept_rejected',
      expect.objectContaining({
        orderId,
        reason: 'not_in_pool',
      }),
    );
  });

  it('registra el repartidor anterior cuando ADMIN reasigna', async () => {
    const orderId = (await checkout()).getId().getValue();

    const first = await driver();
    const second = await driver();

    await acceptOrder.execute(orderId, first);
    await assignOrder.execute(orderId, second.id);

    expect(logger.info).toHaveBeenCalledWith(
      'order.assigned',
      expect.objectContaining({
        orderId,
        deliveryUserId: second.id,
        previousDeliveryUserId: first.id,
      }),
    );
  });

  it('registra cambios de disponibilidad sin modificar el stock', async () => {
    const productId = product.getId().getValue();

    await updateAvailability.execute(productId, false);

    expect(logger.info).toHaveBeenCalledWith(
      'product.availability_changed',
      expect.objectContaining({
        productId,
        isAvailable: false,
      }),
    );

    expect(product.getStock()).toBe(10);
  });
});
