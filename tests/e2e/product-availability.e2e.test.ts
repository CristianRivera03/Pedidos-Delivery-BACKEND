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

describe('Product Availability E2E Test Suite (1.7)', () => {
  let app: App;
  let categoryRepo: CategoryInMemoryRepository;
  let productRepo: ProductInMemoryRepository;
  let orderRepo: OrderInMemoryRepository;

  let adminToken: string;
  let restaurantToken: string;
  let customerToken: string;
  let deliveryToken: string;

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

    app = createApp();
    const tokenService = container.resolve<TokenService>(SERVICE_SYMBOLS.TokenService);

    adminToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000001', role: 'ADMIN' });
    restaurantToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000002', role: 'RESTAURANT' });
    deliveryToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000003', role: 'DELIVERY' });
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

  describe('PATCH /products/:id/availability', () => {
    it('ADMIN marca un producto como agotado (200, isAvailable: false, stock sin cambios)', async () => {
      const res = await request(app)
        .patch(`/api/v1/products/${productId}/availability`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isAvailable: false });

      expect(res.status).toBe(200);
      expect(res.body.data.isAvailable).toBe(false);
      expect(res.body.data.stock).toBe(10);
    });

    it('RESTAURANT (Cocina) también puede marcar agotado/disponible (200)', async () => {
      const res = await request(app)
        .patch(`/api/v1/products/${productId}/availability`)
        .set('Authorization', `Bearer ${restaurantToken}`)
        .send({ isAvailable: false });

      expect(res.status).toBe(200);
      expect(res.body.data.isAvailable).toBe(false);
    });

    it('CUSTOMER o DELIVERY no pueden cambiar la disponibilidad (403)', async () => {
      for (const token of [customerToken, deliveryToken]) {
        const res = await request(app)
          .patch(`/api/v1/products/${productId}/availability`)
          .set('Authorization', `Bearer ${token}`)
          .send({ isAvailable: false });
        expect(res.status).toBe(403);
      }
    });

    it('rechaza sin token (401)', async () => {
      const res = await request(app)
        .patch(`/api/v1/products/${productId}/availability`)
        .send({ isAvailable: false });
      expect(res.status).toBe(401);
    });

    it('rechaza body sin booleano (400)', async () => {
      const res = await request(app)
        .patch(`/api/v1/products/${productId}/availability`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isAvailable: 'no' });
      expect(res.status).toBe(400);
    });

    it('retorna 404 sobre un producto inexistente', async () => {
      const res = await request(app)
        .patch('/api/v1/products/00000000-0000-0000-0000-000000009999/availability')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isAvailable: false });
      expect(res.status).toBe(404);
    });

    it('GET /products/:id refleja la disponibilidad actual', async () => {
      await request(app)
        .patch(`/api/v1/products/${productId}/availability`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isAvailable: false });

      const res = await request(app).get(`/api/v1/products/${productId}`);
      expect(res.body.data.isAvailable).toBe(false);
    });
  });

  describe('Checkout de un producto agotado', () => {
    const checkoutBody = () => ({
      paymentMethod: 'CASH',
      deliveryAddress: 'Colonia Escalón, calle 3 #45, San Salvador',
      deliveryReferences: 'Portón negro frente a la tienda',
      items: [{ productId, quantity: 1 }],
    });

    it('un producto agotado responde 409 en el checkout y no descuenta stock', async () => {
      await request(app)
        .patch(`/api/v1/products/${productId}/availability`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isAvailable: false });

      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(checkoutBody());

      expect(res.status).toBe(409);
      expect(res.body.error.message).toBe("El producto 'Hamburguesa' está agotado");

      const product = await request(app).get(`/api/v1/products/${productId}`);
      expect(product.body.data.stock).toBe(10);
    });

    it('al volver a marcarlo disponible, el checkout funciona (201)', async () => {
      await request(app)
        .patch(`/api/v1/products/${productId}/availability`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isAvailable: false });
      await request(app)
        .patch(`/api/v1/products/${productId}/availability`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isAvailable: true });

      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(checkoutBody());

      expect(res.status).toBe(201);
    });
  });
});
