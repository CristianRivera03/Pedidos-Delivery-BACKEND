import 'reflect-metadata';
import request from 'supertest';
import { createApp } from '@main/app';
import { container } from '@infrastructure/config/di/container';
import { REPOSITORY_SYMBOLS, SERVICE_SYMBOLS } from '@infrastructure/config/di/symbols';
import { UserInMemoryRepository } from '@infrastructure/repositories/user.in-memory.repository';
import { RefreshTokenInMemoryRepository } from '@infrastructure/repositories/refresh-token.in-memory.repository';
import { CategoryInMemoryRepository } from '@infrastructure/repositories/category.in-memory.repository';
import { ProductInMemoryRepository } from '@infrastructure/repositories/product.in-memory.repository';
import { OrderInMemoryRepository } from '@infrastructure/repositories/order.in-memory.repository';
import { InMemoryEventPublisher } from '@infrastructure/realtime/in-memory.event-publisher';
import { TokenService } from '@core/services/token.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type App = any;

describe('Order Events E2E Test Suite (D2: emisión de eventos de dominio)', () => {
  let app: App;
  let categoryRepo: CategoryInMemoryRepository;
  let productRepo: ProductInMemoryRepository;
  let orderRepo: OrderInMemoryRepository;
  let userRepo: UserInMemoryRepository;
  let publisher: InMemoryEventPublisher;
  let tokenService: TokenService;

  let adminToken: string;
  let restaurantToken: string;
  let customerToken: string;

  let categoryId: string;
  let productId: string;

  let driverCounter = 0;

  beforeAll(async () => {
    categoryRepo = new CategoryInMemoryRepository();
    productRepo = new ProductInMemoryRepository();
    userRepo = new UserInMemoryRepository();
    orderRepo = new OrderInMemoryRepository(productRepo, userRepo);
    publisher = new InMemoryEventPublisher();

    container.registerInstance(REPOSITORY_SYMBOLS.UserRepository, userRepo);
    container.registerInstance(REPOSITORY_SYMBOLS.RefreshTokenRepository, new RefreshTokenInMemoryRepository());
    container.registerInstance(REPOSITORY_SYMBOLS.CategoryRepository, categoryRepo);
    container.registerInstance(REPOSITORY_SYMBOLS.ProductRepository, productRepo);
    container.registerInstance(REPOSITORY_SYMBOLS.OrderRepository, orderRepo);
    container.registerInstance(SERVICE_SYMBOLS.EventPublisher, publisher);
    // CASH (usado por createOrder()) nunca llama a PaymentService; CARD siempre
    // se rechaza aquí, para poder probar que un pago rechazado no emite eventos
    // sin necesitar re-registrar el singleton de CreateOrderUseCase a mitad del archivo.
    container.registerInstance(SERVICE_SYMBOLS.PaymentService, {
      charge: async () => ({ success: false, transactionId: '' }),
    });

    app = createApp();
    tokenService = container.resolve<TokenService>(SERVICE_SYMBOLS.TokenService);

    adminToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000001', role: 'ADMIN' });
    restaurantToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000002', role: 'RESTAURANT' });
    customerToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000004', role: 'CUSTOMER' });
  });

  beforeEach(async () => {
    categoryRepo.clear();
    productRepo.clear();
    orderRepo.clear();
    userRepo.clear();
    publisher.clear();

    const category = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Comida Rápida' });
    categoryId = category.body.data.id;

    const product = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId, name: 'Hamburguesa', price: 5.0, stock: 10 });
    productId = product.body.data.id;
  });

  async function createDriver(): Promise<{ id: string; token: string }> {
    driverCounter += 1;
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `Repartidor ${driverCounter}`,
        email: `repartidor${driverCounter}@pedidos.local`,
        phone: `7010${String(driverCounter).padStart(4, '0')}`,
        password: 'Password123!',
        role: 'DELIVERY',
      });
    const id = res.body.data.id as string;
    const token = tokenService.sign({ sub: id, role: 'DELIVERY' });
    return { id, token };
  }

  async function createOrder(): Promise<string> {
    const res = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        paymentMethod: 'CASH',
        deliveryAddress: 'Colonia Escalón, calle 3 #45, San Salvador',
        deliveryReferences: 'Portón negro frente a la tienda',
        items: [{ productId, quantity: 2 }],
      });
    return res.body.data.id as string;
  }

  it('checkout CASH emite order:created con la bolsa de repartidores y product:availability con el stock nuevo', async () => {
    const orderId = await createOrder();

    // Dos emisiones (contrato §3.2): completa para Admin, Cocina y el cliente; sin teléfono para la bolsa.
    // El repo en memoria no carga el cliente; la regla del teléfono se prueba en order.mapper.test.ts.
    const created = publisher.published.filter((e) => e.event === 'order:created');
    expect(created).toHaveLength(2);
    const [full, pool] = created;
    expect(full.audience.roles).toEqual(['ADMIN', 'RESTAURANT']);
    expect(full.audience.userIds).toContain('00000000-0000-0000-0000-000000000004');
    expect(full.audience.orderId).toBe(orderId);
    expect(pool.audience.roles).toEqual(['DELIVERY']);
    expect(pool.audience.exceptUserIds).toContain('00000000-0000-0000-0000-000000000004');

    const availability = publisher.published.filter((e) => e.event === 'product:availability');
    expect(availability).toHaveLength(1);
    expect(availability[0].data).toMatchObject({ productId, stock: 8 });
    expect(availability[0].audience.broadcast).toBe(true);
  });

  it('CONFIRMADO → EN_PREPARACION emite order:status-changed con previousStatus CONFIRMADO', async () => {
    const orderId = await createOrder();
    publisher.clear();

    await request(app)
      .patch(`/api/v1/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${restaurantToken}`)
      .send({ status: 'EN_PREPARACION' });

    // Pedido aún en la bolsa: versión completa y versión sin teléfono para los repartidores.
    const changed = publisher.published.filter((e) => e.event === 'order:status-changed');
    expect(changed).toHaveLength(2);
    expect(changed[0].data).toMatchObject({ previousStatus: 'CONFIRMADO' });
    expect(changed[1].audience.roles).toEqual(['DELIVERY']);
    expect(changed[1].audience.exceptUserIds).toContain('00000000-0000-0000-0000-000000000004');
  });

  it('el repartidor acepta y emite order:assigned (acceptedBy DELIVERY) con DELIVERY en la audiencia', async () => {
    const orderId = await createOrder();
    const driver = await createDriver();
    publisher.clear();

    await request(app).patch(`/api/v1/orders/${orderId}/accept`).set('Authorization', `Bearer ${driver.token}`);

    const assigned = publisher.published.filter((e) => e.event === 'order:assigned');
    expect(assigned).toHaveLength(2);
    const [full, others] = assigned;
    expect(full.data).toMatchObject({ previousDeliveryUserId: null, acceptedBy: 'DELIVERY' });
    // El repartidor que aceptó recibe la versión completa por su sala de usuario...
    expect(full.audience.userIds).toContain(driver.id);
    expect(full.audience.roles).not.toContain('DELIVERY');
    // ...y el resto de repartidores, la versión sin teléfono (sin repetírsela a él).
    expect(others.audience.roles).toEqual(['DELIVERY']);
    expect(others.audience.exceptUserIds).toContain(driver.id);
  });

  it('un segundo repartidor que intenta aceptar un pedido ya tomado (409) no emite ningún evento', async () => {
    const orderId = await createOrder();
    const driver1 = await createDriver();
    const driver2 = await createDriver();

    await request(app).patch(`/api/v1/orders/${orderId}/accept`).set('Authorization', `Bearer ${driver1.token}`);
    publisher.clear();

    const res = await request(app)
      .patch(`/api/v1/orders/${orderId}/accept`)
      .set('Authorization', `Bearer ${driver2.token}`);

    expect(res.status).toBe(409);
    expect(publisher.published).toHaveLength(0);
  });

  it('EN_PREPARACION de un pedido ya aceptado emite order:status-changed sin DELIVERY en la audiencia', async () => {
    const orderId = await createOrder();
    const driver = await createDriver();
    await request(app).patch(`/api/v1/orders/${orderId}/accept`).set('Authorization', `Bearer ${driver.token}`);
    publisher.clear();

    await request(app)
      .patch(`/api/v1/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${restaurantToken}`)
      .send({ status: 'EN_PREPARACION' });

    const changed = publisher.published.filter((e) => e.event === 'order:status-changed');
    expect(changed).toHaveLength(1);
    expect(changed[0].audience.roles).not.toContain('DELIVERY');
    expect(changed[0].audience.userIds).toContain(driver.id);
  });

  it('el admin reasigna y emite order:assigned (acceptedBy ADMIN) con el repartidor anterior en userIds', async () => {
    const orderId = await createOrder();
    const driver1 = await createDriver();
    const driver2 = await createDriver();
    await request(app).patch(`/api/v1/orders/${orderId}/accept`).set('Authorization', `Bearer ${driver1.token}`);
    publisher.clear();

    await request(app)
      .patch(`/api/v1/orders/${orderId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ deliveryUserId: driver2.id });

    const assigned = publisher.published.filter((e) => e.event === 'order:assigned');
    expect(assigned).toHaveLength(2);
    expect(assigned[0].data).toMatchObject({ previousDeliveryUserId: driver1.id, acceptedBy: 'ADMIN' });
    expect(assigned[0].audience.userIds).toEqual(expect.arrayContaining([driver1.id, driver2.id]));
    expect(assigned[1].audience.exceptUserIds).toEqual(expect.arrayContaining([driver1.id, driver2.id]));
  });

  it('cancelar emite order:status-changed y product:availability con el stock devuelto', async () => {
    const orderId = await createOrder();
    publisher.clear();

    await request(app)
      .patch(`/api/v1/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ status: 'CANCELADO' });

    expect(publisher.published.filter((e) => e.event === 'order:status-changed')).toHaveLength(2);
    const availability = publisher.published.filter((e) => e.event === 'product:availability');
    expect(availability).toHaveLength(1);
    expect(availability[0].data).toMatchObject({ productId, stock: 10 });
  });

  it('PATCH /availability emite product:availability con broadcast true', async () => {
    publisher.clear();

    await request(app)
      .patch(`/api/v1/products/${productId}/availability`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isAvailable: false });

    const availability = publisher.published.filter((e) => e.event === 'product:availability');
    expect(availability).toHaveLength(1);
    expect(availability[0].data).toMatchObject({ productId, isAvailable: false });
    expect(availability[0].audience.broadcast).toBe(true);
  });

  it('una petición que termina en 4xx (403) no emite ningún evento', async () => {
    const orderId = await createOrder();
    publisher.clear();

    const res = await request(app)
      .patch(`/api/v1/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ status: 'EN_PREPARACION' });

    expect(res.status).toBe(403);
    expect(publisher.published).toHaveLength(0);
  });

  it('un pago con tarjeta rechazado no emite ningún evento', async () => {
    publisher.clear();

    const res = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        paymentMethod: 'CARD',
        deliveryAddress: 'Colonia Escalón, calle 3 #45, San Salvador',
        deliveryReferences: 'Portón negro frente a la tienda',
        items: [{ productId, quantity: 1 }],
      });

    expect(res.status).toBe(400);
    expect(publisher.published).toHaveLength(0);
  });
});
