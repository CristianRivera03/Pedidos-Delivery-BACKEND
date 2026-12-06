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
import { TokenService } from '@core/services/token.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type App = any;

describe('Order Payment Rejection E2E Test Suite (1.8)', () => {
  let app: App;
  let categoryRepo: CategoryInMemoryRepository;
  let productRepo: ProductInMemoryRepository;
  let orderRepo: OrderInMemoryRepository;

  let adminToken: string;
  let customerToken: string;

  let categoryId: string;
  let productId: string;

  beforeAll(async () => {
    categoryRepo = new CategoryInMemoryRepository();
    productRepo = new ProductInMemoryRepository();
    orderRepo = new OrderInMemoryRepository(productRepo);

    container.registerInstance(REPOSITORY_SYMBOLS.UserRepository, new UserInMemoryRepository());
    container.registerInstance(REPOSITORY_SYMBOLS.RefreshTokenRepository, new RefreshTokenInMemoryRepository());
    container.registerInstance(REPOSITORY_SYMBOLS.CategoryRepository, categoryRepo);
    container.registerInstance(REPOSITORY_SYMBOLS.ProductRepository, productRepo);
    container.registerInstance(REPOSITORY_SYMBOLS.OrderRepository, orderRepo);
    container.registerInstance(SERVICE_SYMBOLS.PaymentService, {
      charge: async () => ({ success: false, transactionId: '' }),
    });

    app = createApp();
    const tokenService = container.resolve<TokenService>(SERVICE_SYMBOLS.TokenService);

    adminToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000001', role: 'ADMIN' });
    customerToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000004', role: 'CUSTOMER' });
  });

  beforeEach(async () => {
    categoryRepo.clear();
    productRepo.clear();
    orderRepo.clear();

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

  it('un pago con tarjeta rechazado responde 400, devuelve el stock y deja el pedido CANCELADO', async () => {
    const checkoutRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        paymentMethod: 'CARD',
        deliveryAddress: 'Colonia Escalón, calle 3 #45, San Salvador',
        deliveryReferences: 'Portón negro frente a la tienda',
        items: [{ productId, quantity: 2 }],
      });

    expect(checkoutRes.status).toBe(400);
    expect(checkoutRes.body.error.message).toBe('Pago con tarjeta rechazado');

    const product = await request(app).get(`/api/v1/products/${productId}`);
    expect(product.body.data.stock).toBe(10);

    const listRes = await request(app).get('/api/v1/orders').set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].status).toBe('CANCELADO');
  });
});
