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
import { OrderMetricsInMemoryRepository } from '@infrastructure/repositories/order-metrics.in-memory.repository';
import { TokenService } from '@core/services/token.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type App = any;

describe('Order Metrics E2E Test Suite (D2: GET /orders/metrics)', () => {
  let app: App;
  let categoryRepo: CategoryInMemoryRepository;
  let productRepo: ProductInMemoryRepository;
  let orderRepo: OrderInMemoryRepository;
  let userRepo: UserInMemoryRepository;
  let tokenService: TokenService;

  let adminToken: string;
  let restaurantToken: string;
  let customerToken: string;
  let driverToken: string;

  let categoryId: string;
  let productId: string;

  beforeAll(async () => {
    categoryRepo = new CategoryInMemoryRepository();
    productRepo = new ProductInMemoryRepository();
    userRepo = new UserInMemoryRepository();
    orderRepo = new OrderInMemoryRepository(productRepo, userRepo);

    container.registerInstance(REPOSITORY_SYMBOLS.UserRepository, userRepo);
    container.registerInstance(REPOSITORY_SYMBOLS.RefreshTokenRepository, new RefreshTokenInMemoryRepository());
    container.registerInstance(REPOSITORY_SYMBOLS.CategoryRepository, categoryRepo);
    container.registerInstance(REPOSITORY_SYMBOLS.ProductRepository, productRepo);
    container.registerInstance(REPOSITORY_SYMBOLS.OrderRepository, orderRepo);
    container.registerInstance(
      REPOSITORY_SYMBOLS.OrderMetricsRepository,
      new OrderMetricsInMemoryRepository(orderRepo, userRepo),
    );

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

    const category = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Comida Rápida' });
    categoryId = category.body.data.id;

    const product = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId, name: 'Hamburguesa', price: 5.0, stock: 100 });
    productId = product.body.data.id;

    const driver = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Repartidor Metrics',
        email: 'repartidor-metrics@pedidos.local',
        phone: '70100099',
        password: 'Password123!',
        role: 'DELIVERY',
      });
    driverToken = tokenService.sign({ sub: driver.body.data.id, role: 'DELIVERY' });
  });

  async function createOrder(): Promise<string> {
    const res = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        paymentMethod: 'CASH',
        deliveryAddress: 'Colonia Escalón, calle 3 #45, San Salvador',
        deliveryReferences: 'Portón negro frente a la tienda',
        items: [{ productId, quantity: 1 }],
      });
    return res.body.data.id as string;
  }

  it('calcula las métricas del día con 1 entregado, 1 cancelado y 1 confirmado', async () => {
    // Pedido entregado.
    const deliveredId = await createOrder();
    await request(app)
      .patch(`/api/v1/orders/${deliveredId}/status`)
      .set('Authorization', `Bearer ${restaurantToken}`)
      .send({ status: 'EN_PREPARACION' });
    await request(app)
      .patch(`/api/v1/orders/${deliveredId}/status`)
      .set('Authorization', `Bearer ${restaurantToken}`)
      .send({ status: 'LISTO' });
    await request(app).patch(`/api/v1/orders/${deliveredId}/accept`).set('Authorization', `Bearer ${driverToken}`);
    await request(app)
      .patch(`/api/v1/orders/${deliveredId}/status`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ status: 'EN_CAMINO' });
    const deliveredRes = await request(app)
      .patch(`/api/v1/orders/${deliveredId}/status`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ status: 'ENTREGADO' });
    const deliveredTotal = deliveredRes.body.data.total as number;

    // Pedido cancelado.
    const cancelledId = await createOrder();
    await request(app)
      .patch(`/api/v1/orders/${cancelledId}/status`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ status: 'CANCELADO' });

    // Pedido activo (CONFIRMADO).
    await createOrder();

    const res = await request(app).get('/api/v1/orders/metrics').set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.ordersToday).toBe(3);
    expect(res.body.data.deliveredToday).toBe(1);
    expect(res.body.data.cancelledToday).toBe(1);
    expect(res.body.data.activeByStatus.CONFIRMADO).toBe(1);
    expect(res.body.data.revenueToday).toBe(deliveredTotal);
    expect(typeof res.body.data.avgDeliveryMinutesToday).toBe('number');
    expect(res.body.data.generatedAt).toBeDefined();
  });

  it('rechaza con 403 a CUSTOMER, RESTAURANT y DELIVERY', async () => {
    for (const token of [customerToken, restaurantToken, driverToken]) {
      const res = await request(app).get('/api/v1/orders/metrics').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
    }
  });

  it('la ruta /orders/metrics no responde 400 por validación de uuid', async () => {
    const res = await request(app).get('/api/v1/orders/metrics').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).not.toBe(400);
  });
});
