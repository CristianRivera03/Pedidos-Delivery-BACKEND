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

describe('Orders E2E Test Suite (RF-04/05/06/10, 1.15, 1.16)', () => {
  let app: App;
  let productRepo: ProductInMemoryRepository;
  let categoryRepo: CategoryInMemoryRepository;
  let orderRepo: OrderInMemoryRepository;
  let userRepo: UserInMemoryRepository;
  let tokenService: TokenService;

  let adminToken: string;
  let restaurantToken: string;
  let customerToken: string;
  let customer2Token: string;

  let categoryId: string;
  let productId: string; // stock 10, price 5.00
  let lowStockProductId: string; // stock 1, price 3.50

  let driverCounter = 0;
  let customerCounter = 0;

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

    app = createApp();
    tokenService = container.resolve<TokenService>(SERVICE_SYMBOLS.TokenService);

    adminToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000001', role: 'ADMIN' });
    restaurantToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000002', role: 'RESTAURANT' });
    customerToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000004', role: 'CUSTOMER' });
    customer2Token = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000005', role: 'CUSTOMER' });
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
      .send({ categoryId, name: 'Hamburguesa', price: 5.0, stock: 10 });
    productId = product.body.data.id;

    const lowStockProduct = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId, name: 'Papas Fritas', price: 3.5, stock: 1 });
    lowStockProductId = lowStockProduct.body.data.id;
  });

  // Crea un repartidor real (ADMIN crea la cuenta) para los flujos que requieren
  // un registro verdadero en userRepo (accept/assign lo consultan por id).
  async function createDriver(name = 'Repartidor'): Promise<{ id: string; token: string }> {
    driverCounter += 1;
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name,
        email: `repartidor${driverCounter}@pedidos.local`,
        phone: `7010${String(driverCounter).padStart(4, '0')}`,
        password: 'Password123!',
        role: 'DELIVERY',
      });
    const id = res.body.data.id as string;
    const token = tokenService.sign({ sub: id, role: 'DELIVERY' });
    return { id, token };
  }

  // Registra un cliente real (en vez del customerToken fijo) para los casos donde
  // se necesita que customer.name/phone aparezcan poblados en el OrderDto.
  async function registerCustomer(name = 'María López'): Promise<{ id: string; token: string }> {
    customerCounter += 1;
    const res = await request(app).post('/api/v1/auth/register').send({
      name,
      email: `cliente${customerCounter}@pedidos.local`,
      phone: `7020${String(customerCounter).padStart(4, '0')}`,
      password: 'Password123!',
      role: 'CUSTOMER',
    });
    return { id: res.body.data.user.id as string, token: res.body.data.token as string };
  }

  const validCheckoutBody = (overrides: Record<string, unknown> = {}) => ({
    paymentMethod: 'CASH',
    deliveryAddress: 'Colonia Escalón, calle 3 #45, San Salvador',
    deliveryReferences: 'Portón negro frente a la tienda',
    items: [{ productId, quantity: 2 }],
    ...overrides,
  });

  async function createOrder(token: string, overrides: Record<string, unknown> = {}) {
    const res = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${token}`)
      .send(validCheckoutBody(overrides));
    return res.body.data.id as string;
  }

  async function toEnPreparacion(orderId: string) {
    await request(app)
      .patch(`/api/v1/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${restaurantToken}`)
      .send({ status: 'EN_PREPARACION' });
  }

  async function toListo(orderId: string) {
    await toEnPreparacion(orderId);
    await request(app)
      .patch(`/api/v1/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${restaurantToken}`)
      .send({ status: 'LISTO' });
  }

  async function toEnCamino(orderId: string, driverToken: string) {
    await toListo(orderId);
    await request(app)
      .patch(`/api/v1/orders/${orderId}/accept`)
      .set('Authorization', `Bearer ${driverToken}`);
    await request(app)
      .patch(`/api/v1/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ status: 'EN_CAMINO' });
  }

  async function toEntregado(orderId: string, driverToken: string) {
    await toEnCamino(orderId, driverToken);
    await request(app)
      .patch(`/api/v1/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ status: 'ENTREGADO' });
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // POST /orders — CHECKOUT
  // ──────────────────────────────────────────────────────────────────────────────
  describe('POST /orders', () => {
    it('CUSTOMER puede hacer checkout con CASH — queda CONFIRMADO, cashCollectedAt null, stock descontado (201)', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(validCheckoutBody());

      expect(res.status).toBe(201);
      expect(res.body.data.status).toBe('CONFIRMADO');
      expect(res.body.data.paymentMethod).toBe('CASH');
      expect(res.body.data.cashCollectedAt).toBeNull();
      expect(res.body.data.deliveryReferences).toBe('Portón negro frente a la tienda');
      expect(res.body.data.subtotal).toBe(10);
      expect(res.body.data.taxAmount).toBe(1.3);
      expect(res.body.data.total).toBe(11.3);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].productName).toBe('Hamburguesa');

      const productRes = await request(app).get(`/api/v1/products/${productId}`);
      expect(productRes.body.data.stock).toBe(8);
    });

    it('CUSTOMER puede hacer checkout con CARD — queda CONFIRMADO, cashCollectedAt null (201)', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(validCheckoutBody({ paymentMethod: 'CARD' }));

      expect(res.status).toBe(201);
      expect(res.body.data.status).toBe('CONFIRMADO');
      expect(res.body.data.paymentMethod).toBe('CARD');
      expect(res.body.data.cashCollectedAt).toBeNull();
    });

    it('calcula correctamente el IVA (13%) con múltiples líneas', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(
          validCheckoutBody({
            items: [
              { productId, quantity: 2 }, // 2 * 5.00 = 10.00
              { productId: lowStockProductId, quantity: 1 }, // 1 * 3.50 = 3.50
            ],
          }),
        );

      expect(res.status).toBe(201);
      expect(res.body.data.subtotal).toBe(13.5);
      expect(res.body.data.taxAmount).toBe(1.76);
      expect(res.body.data.total).toBe(15.26);
    });

    it('rechaza checkout sin token de autenticación (401)', async () => {
      const res = await request(app).post('/api/v1/orders').send(validCheckoutBody());
      expect(res.status).toBe(401);
    });

    it('rechaza checkout de un rol distinto a CUSTOMER (403)', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validCheckoutBody());
      expect(res.status).toBe(403);
    });

    it('rechaza checkout con items vacío (400)', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(validCheckoutBody({ items: [] }));
      expect(res.status).toBe(400);
    });

    it('rechaza dirección de entrega demasiado corta (400)', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(validCheckoutBody({ deliveryAddress: 'abc' }));
      expect(res.status).toBe(400);
    });

    it('rechaza cantidad inválida (0 o negativa) (400)', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(validCheckoutBody({ items: [{ productId, quantity: 0 }] }));
      expect(res.status).toBe(400);
    });

    it('retorna 404 si algún producto no existe', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(validCheckoutBody({ items: [{ productId: '00000000-0000-4000-8000-000000009999', quantity: 1 }] }));
      expect(res.status).toBe(404);
    });

    it('retorna 409 si el stock es insuficiente y NO descuenta el stock existente', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(validCheckoutBody({ items: [{ productId: lowStockProductId, quantity: 5 }] }));

      expect(res.status).toBe(409);

      const productRes = await request(app).get(`/api/v1/products/${lowStockProductId}`);
      expect(productRes.body.data.stock).toBe(1);
    });
  });

  // ──────────────────────────────────────────────────────────────────────────────
  // Datos verídicos (1.16)
  // ──────────────────────────────────────────────────────────────────────────────
  describe('Datos verídicos (1.16)', () => {
    it('checkout sin deliveryReferences (400)', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ ...validCheckoutBody(), deliveryReferences: undefined });
      expect(res.status).toBe(400);
    });

    it('checkout con dirección "test" (400, mensaje de datos de prueba)', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(validCheckoutBody({ deliveryAddress: 'test test test' }));
      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain("el campo 'dirección' parece un texto de prueba");
    });

    it('checkout con referencias "asdf asdf" (400, mensaje de datos de prueba)', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(validCheckoutBody({ deliveryReferences: 'asdf asdf' }));
      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain("el campo 'referencias' parece un texto de prueba");
    });

    it('registro con nombre "Test User" (400)', async () => {
      const res = await request(app).post('/api/v1/auth/register').send({
        name: 'Test User',
        email: 'placeholder1@pedidos.local',
        phone: '70111111',
        password: 'Password123!',
      });
      expect(res.status).toBe(400);
    });

    it('registro con teléfono "00000000" (400)', async () => {
      const res = await request(app).post('/api/v1/auth/register').send({
        name: 'Ana Pérez',
        email: 'placeholder2@pedidos.local',
        phone: '00000000',
        password: 'Password123!',
      });
      expect(res.status).toBe(400);
    });

    it('POST /users (ADMIN) con nombre "asdf" (400)', async () => {
      const res = await request(app)
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'asdf',
          email: 'placeholder3@pedidos.local',
          phone: '70222222',
          password: 'Password123!',
          role: 'CUSTOMER',
        });
      expect(res.status).toBe(400);
    });

    it('checkout con datos reales (201, con deliveryReferences en la respuesta)', async () => {
      const res = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(
          validCheckoutBody({
            deliveryAddress: 'Col. Escalón, calle 3 #45',
            deliveryReferences: 'Portón negro frente a la tienda',
          }),
        );
      expect(res.status).toBe(201);
      expect(res.body.data.deliveryReferences).toBe('Portón negro frente a la tienda');
    });
  });

  // ──────────────────────────────────────────────────────────────────────────────
  // Datos del cliente (1.5)
  // ──────────────────────────────────────────────────────────────────────────────
  describe('Datos del cliente (1.5)', () => {
    it('el pedido viaja con customer.name, customer.phone y deliveryReferences', async () => {
      const customer = await registerCustomer('María José López');
      const orderId = await createOrder(customer.token);

      const res = await request(app)
        .get(`/api/v1/orders/${orderId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.customer).toMatchObject({ name: 'María José López', phone: '70200001' });
      expect(res.body.data.deliveryReferences).toBe('Portón negro frente a la tienda');
    });
  });

  // ──────────────────────────────────────────────────────────────────────────────
  // GET /orders
  // ──────────────────────────────────────────────────────────────────────────────
  describe('GET /orders', () => {
    it('CUSTOMER solo ve sus propias órdenes', async () => {
      await createOrder(customerToken);
      await createOrder(customer2Token);

      const res = await request(app).get('/api/v1/orders').set('Authorization', `Bearer ${customerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].userId).toBe('00000000-0000-0000-0000-000000000004');
    });

    it('ADMIN ve todas las órdenes de todos los clientes', async () => {
      await createOrder(customerToken);
      await createOrder(customer2Token);

      const res = await request(app).get('/api/v1/orders').set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.pagination.totalItems).toBe(2);
    });

    it('filtra por status', async () => {
      await createOrder(customerToken);

      const res = await request(app)
        .get('/api/v1/orders?status=EN_PREPARACION')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(0);
    });

    it('rechaza sin token (401)', async () => {
      const res = await request(app).get('/api/v1/orders');
      expect(res.status).toBe(401);
    });

    it('RESTAURANT (Cocina) solo ve KITCHEN_STATUSES', async () => {
      const orderId = await createOrder(customerToken);
      await toEnPreparacion(orderId);
      await createOrder(customer2Token); // queda en CONFIRMADO

      const res = await request(app).get('/api/v1/orders').set('Authorization', `Bearer ${restaurantToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.data.every((o: { status: string }) => ['CONFIRMADO', 'EN_PREPARACION', 'LISTO'].includes(o.status))).toBe(
        true,
      );
    });

    it('RESTAURANT con ?status=ENTREGADO recibe lista vacía', async () => {
      const driver = await createDriver();
      const orderId = await createOrder(customerToken);
      await toEntregado(orderId, driver.token);

      const res = await request(app)
        .get('/api/v1/orders?status=ENTREGADO')
        .set('Authorization', `Bearer ${restaurantToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(0);
    });
  });

  // ──────────────────────────────────────────────────────────────────────────────
  // GET /orders/:id
  // ──────────────────────────────────────────────────────────────────────────────
  describe('GET /orders/:id', () => {
    it('el dueño (CUSTOMER) puede ver su propia orden (200)', async () => {
      const orderId = await createOrder(customerToken);

      const res = await request(app).get(`/api/v1/orders/${orderId}`).set('Authorization', `Bearer ${customerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(orderId);
    });

    it('otro CUSTOMER no puede ver una orden ajena (403)', async () => {
      const orderId = await createOrder(customerToken);

      const res = await request(app).get(`/api/v1/orders/${orderId}`).set('Authorization', `Bearer ${customer2Token}`);

      expect(res.status).toBe(403);
    });

    it('ADMIN y RESTAURANT pueden ver un pedido CONFIRMADO (en la bolsa / en cocina) (200)', async () => {
      const orderId = await createOrder(customerToken);

      for (const token of [adminToken, restaurantToken]) {
        const res = await request(app).get(`/api/v1/orders/${orderId}`).set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(200);
      }
    });

    it('RESTAURANT no puede ver un pedido EN_CAMINO (403)', async () => {
      const driver = await createDriver();
      const orderId = await createOrder(customerToken);
      await toEnCamino(orderId, driver.token);

      const res = await request(app)
        .get(`/api/v1/orders/${orderId}`)
        .set('Authorization', `Bearer ${restaurantToken}`);
      expect(res.status).toBe(403);
    });

    it('retorna 404 si la orden no existe', async () => {
      const res = await request(app)
        .get('/api/v1/orders/00000000-0000-4000-8000-000000009999')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(404);
    });
  });

  // ──────────────────────────────────────────────────────────────────────────────
  // Aceptación del repartidor (1.15)
  // ──────────────────────────────────────────────────────────────────────────────
  describe('PATCH /orders/:id/accept', () => {
    it('un repartidor disponible acepta un pedido CONFIRMADO (200)', async () => {
      const driver = await createDriver('Carlos Pérez');
      const orderId = await createOrder(customerToken);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/accept`)
        .set('Authorization', `Bearer ${driver.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.deliveryUserId).toBe(driver.id);
      expect(res.body.data.deliveryAcceptedAt).not.toBeNull();
      expect(res.body.data.deliveryUser).toMatchObject({ name: 'Carlos Pérez' });
    });

    it('otro repartidor que intenta aceptar el mismo pedido recibe 409', async () => {
      const driver1 = await createDriver('Driver Uno');
      const driver2 = await createDriver('Driver Dos');
      const orderId = await createOrder(customerToken);

      await request(app).patch(`/api/v1/orders/${orderId}/accept`).set('Authorization', `Bearer ${driver1.token}`);
      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/accept`)
        .set('Authorization', `Bearer ${driver2.token}`);

      expect(res.status).toBe(409);
      expect(res.body.error.message).toBe('Otro repartidor ya tomó este pedido');
    });

    it('un repartidor con un pedido activo no puede aceptar otro (409)', async () => {
      const driver = await createDriver();
      const orderId1 = await createOrder(customerToken);
      const orderId2 = await createOrder(customer2Token);

      await request(app).patch(`/api/v1/orders/${orderId1}/accept`).set('Authorization', `Bearer ${driver.token}`);
      const res = await request(app)
        .patch(`/api/v1/orders/${orderId2}/accept`)
        .set('Authorization', `Bearer ${driver.token}`);

      expect(res.status).toBe(409);
      expect(res.body.error.message).toBe('Ya tienes un pedido en curso; entrégalo antes de aceptar otro');
    });

    it('el mismo repartidor puede aceptar otro pedido una vez entregó el anterior (200)', async () => {
      const driver = await createDriver();
      const orderId1 = await createOrder(customerToken);
      await toEntregado(orderId1, driver.token);

      const orderId2 = await createOrder(customer2Token);
      const res = await request(app)
        .patch(`/api/v1/orders/${orderId2}/accept`)
        .set('Authorization', `Bearer ${driver.token}`);

      expect(res.status).toBe(200);
    });

    it('aceptar un pedido que ya tiene repartidor (EN_CAMINO) responde 409', async () => {
      const driver1 = await createDriver();
      const driver2 = await createDriver();
      const orderId = await createOrder(customerToken);
      await toEnCamino(orderId, driver1.token);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/accept`)
        .set('Authorization', `Bearer ${driver2.token}`);

      expect(res.status).toBe(409);
      expect(res.body.error.message).toBe('Otro repartidor ya tomó este pedido');
    });

    it('aceptar un pedido cancelado antes de tener repartidor responde 400', async () => {
      const driver = await createDriver();
      const orderId = await createOrder(customerToken);
      await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ status: 'CANCELADO' });

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/accept`)
        .set('Authorization', `Bearer ${driver.token}`);

      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe('Este pedido ya no está disponible para repartidores');
    });

    it('CUSTOMER, RESTAURANT y ADMIN no pueden aceptar pedidos (403)', async () => {
      const orderId = await createOrder(customerToken);

      for (const token of [customerToken, restaurantToken, adminToken]) {
        const res = await request(app)
          .patch(`/api/v1/orders/${orderId}/accept`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(403);
      }
    });

    it('retorna 404 sobre un pedido inexistente', async () => {
      const driver = await createDriver();
      const res = await request(app)
        .patch('/api/v1/orders/00000000-0000-4000-8000-000000009999/accept')
        .set('Authorization', `Bearer ${driver.token}`);
      expect(res.status).toBe(404);
    });

    it('el repartidor que aceptó en CONFIRMADO no puede saltar directo a EN_CAMINO (400, falta LISTO)', async () => {
      const driver = await createDriver();
      const orderId = await createOrder(customerToken);
      await request(app).patch(`/api/v1/orders/${orderId}/accept`).set('Authorization', `Bearer ${driver.token}`);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${driver.token}`)
        .send({ status: 'EN_CAMINO' });

      expect(res.status).toBe(400);
    });
  });

  // ──────────────────────────────────────────────────────────────────────────────
  // Reasignación de respaldo (ADMIN) — PATCH /orders/:id/assign
  // ──────────────────────────────────────────────────────────────────────────────
  describe('PATCH /orders/:id/assign', () => {
    it('ADMIN asigna un repartidor libre (200)', async () => {
      const driver = await createDriver('Repartidor Libre');
      const orderId = await createOrder(customerToken);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ deliveryUserId: driver.id });

      expect(res.status).toBe(200);
      expect(res.body.data.deliveryUserId).toBe(driver.id);
      expect(res.body.data.deliveryUser).toMatchObject({ name: 'Repartidor Libre' });
    });

    it('ADMIN no puede asignar a un repartidor ocupado (409)', async () => {
      const busyDriver = await createDriver();
      const occupiedOrder = await createOrder(customerToken);
      await request(app)
        .patch(`/api/v1/orders/${occupiedOrder}/accept`)
        .set('Authorization', `Bearer ${busyDriver.token}`);

      const newOrder = await createOrder(customer2Token);
      const res = await request(app)
        .patch(`/api/v1/orders/${newOrder}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ deliveryUserId: busyDriver.id });

      expect(res.status).toBe(409);
      expect(res.body.error.message).toBe('El repartidor ya tiene un pedido en curso');
    });

    it('asignar a un usuario que no es repartidor responde 400', async () => {
      const customer = await registerCustomer();
      const orderId = await createOrder(customerToken);
      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ deliveryUserId: customer.id });

      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe('El usuario no es un repartidor activo');
    });

    it('repartidor inexistente responde 404', async () => {
      const orderId = await createOrder(customerToken);
      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ deliveryUserId: '00000000-0000-4000-8000-000000009999' });

      expect(res.status).toBe(404);
    });

    it('pedido inexistente responde 404', async () => {
      const driver = await createDriver();
      const res = await request(app)
        .patch('/api/v1/orders/00000000-0000-4000-8000-000000009999/assign')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ deliveryUserId: driver.id });

      expect(res.status).toBe(404);
    });

    it('no-ADMIN no puede reasignar (403)', async () => {
      const driver = await createDriver();
      const orderId = await createOrder(customerToken);

      for (const token of [customerToken, driver.token, restaurantToken]) {
        const res = await request(app)
          .patch(`/api/v1/orders/${orderId}/assign`)
          .set('Authorization', `Bearer ${token}`)
          .send({ deliveryUserId: driver.id });
        expect(res.status).toBe(403);
      }
    });

    it('ADMIN puede reasignar en LISTO (200, con el nuevo repartidor)', async () => {
      const driver1 = await createDriver();
      const driver2 = await createDriver();
      const orderId = await createOrder(customerToken);
      await toListo(orderId);
      await request(app).patch(`/api/v1/orders/${orderId}/accept`).set('Authorization', `Bearer ${driver1.token}`);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ deliveryUserId: driver2.id });

      expect(res.status).toBe(200);
      expect(res.body.data.deliveryUserId).toBe(driver2.id);
    });

    it('no se puede reasignar un pedido EN_CAMINO (400)', async () => {
      const driver1 = await createDriver();
      const driver2 = await createDriver();
      const orderId = await createOrder(customerToken);
      await toEnCamino(orderId, driver1.token);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ deliveryUserId: driver2.id });

      expect(res.status).toBe(400);
    });
  });

  // ──────────────────────────────────────────────────────────────────────────────
  // Bolsa y visibilidad del repartidor
  // ──────────────────────────────────────────────────────────────────────────────
  describe('Bolsa y visibilidad (DELIVERY)', () => {
    it('GET /orders como repartidor ve el suyo y los de la bolsa, nunca los de otro', async () => {
      const driverA = await createDriver('Repartidor A');
      const driverB = await createDriver('Repartidor B');

      const orderA = await createOrder(customerToken);
      await request(app).patch(`/api/v1/orders/${orderA}/accept`).set('Authorization', `Bearer ${driverA.token}`);

      const orderB = await createOrder(customer2Token);
      await request(app).patch(`/api/v1/orders/${orderB}/accept`).set('Authorization', `Bearer ${driverB.token}`);

      const pooledOrder = await createOrder(customerToken);

      const res = await request(app).get('/api/v1/orders').set('Authorization', `Bearer ${driverA.token}`);

      expect(res.status).toBe(200);
      const ids = res.body.data.map((o: { id: string }) => o.id);
      expect(ids).toEqual(expect.arrayContaining([orderA, pooledOrder]));
      expect(ids).not.toContain(orderB);
    });

    it('GET /orders/:id de un pedido en la bolsa, como repartidor disponible (200)', async () => {
      const driver = await createDriver();
      const orderId = await createOrder(customerToken);

      const res = await request(app).get(`/api/v1/orders/${orderId}`).set('Authorization', `Bearer ${driver.token}`);
      expect(res.status).toBe(200);
    });

    it('GET /orders/:id de un pedido asignado a otro repartidor (403)', async () => {
      const driverA = await createDriver();
      const driverB = await createDriver();
      const orderId = await createOrder(customerToken);
      await request(app).patch(`/api/v1/orders/${orderId}/accept`).set('Authorization', `Bearer ${driverA.token}`);

      const res = await request(app).get(`/api/v1/orders/${orderId}`).set('Authorization', `Bearer ${driverB.token}`);
      expect(res.status).toBe(403);
      expect(res.body.error.message).toBe('Este pedido no está asignado a ti');
    });
  });

  // ──────────────────────────────────────────────────────────────────────────────
  // PATCH /orders/:id/status — MÁQUINA DE ESTADOS Y PERMISOS
  // ──────────────────────────────────────────────────────────────────────────────
  describe('PATCH /orders/:id/status', () => {
    it('RESTAURANT puede mover CONFIRMADO -> EN_PREPARACION (200)', async () => {
      const orderId = await createOrder(customerToken);
      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${restaurantToken}`)
        .send({ status: 'EN_PREPARACION' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('EN_PREPARACION');
    });

    it('ADMIN también puede mover CONFIRMADO -> EN_PREPARACION (200)', async () => {
      const orderId = await createOrder(customerToken);
      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'EN_PREPARACION' });

      expect(res.status).toBe(200);
    });

    it('CUSTOMER y DELIVERY (sin asignación) no pueden mover a EN_PREPARACION (403)', async () => {
      const driver = await createDriver();
      const orderId = await createOrder(customerToken);

      for (const token of [customerToken, driver.token]) {
        const res = await request(app)
          .patch(`/api/v1/orders/${orderId}/status`)
          .set('Authorization', `Bearer ${token}`)
          .send({ status: 'EN_PREPARACION' });
        expect(res.status).toBe(403);
      }
    });

    it('RESTAURANT puede mover EN_PREPARACION -> LISTO (200)', async () => {
      const orderId = await createOrder(customerToken);
      await toEnPreparacion(orderId);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${restaurantToken}`)
        .send({ status: 'LISTO' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('LISTO');
    });

    it('EN_PREPARACION -> EN_CAMINO es inválido (400)', async () => {
      const orderId = await createOrder(customerToken);
      await toEnPreparacion(orderId);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'EN_CAMINO' });

      expect(res.status).toBe(400);
    });

    it('ADMIN mueve a EN_CAMINO sin repartidor asignado (400)', async () => {
      const orderId = await createOrder(customerToken);
      await toListo(orderId);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'EN_CAMINO' });

      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe('Asigna un repartidor antes de enviar el pedido');
    });

    it('un repartidor no asignado no puede mover a EN_CAMINO (403)', async () => {
      const driverA = await createDriver();
      const driverB = await createDriver();
      const orderId = await createOrder(customerToken);
      await toListo(orderId);
      await request(app).patch(`/api/v1/orders/${orderId}/accept`).set('Authorization', `Bearer ${driverA.token}`);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${driverB.token}`)
        .send({ status: 'EN_CAMINO' });

      expect(res.status).toBe(403);
    });

    it('el repartidor asignado puede: LISTO -> EN_CAMINO -> ENTREGADO (200); deliveredAt y cashCollectedAt no nulos', async () => {
      const driver = await createDriver();
      const orderId = await createOrder(customerToken, { paymentMethod: 'CASH' });
      await toEnCamino(orderId, driver.token);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${driver.token}`)
        .send({ status: 'ENTREGADO' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('ENTREGADO');
      expect(res.body.data.deliveredAt).not.toBeNull();
      expect(res.body.data.cashCollectedAt).not.toBeNull();
    });

    it('al ENTREGAR un pedido CARD, cashCollectedAt permanece null', async () => {
      const driver = await createDriver();
      const orderId = await createOrder(customerToken, { paymentMethod: 'CARD' });
      await toEnCamino(orderId, driver.token);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${driver.token}`)
        .send({ status: 'ENTREGADO' });

      expect(res.status).toBe(200);
      expect(res.body.data.cashCollectedAt).toBeNull();
    });

    it('el CUSTOMER dueño puede cancelar mientras está CONFIRMADO (200)', async () => {
      const orderId = await createOrder(customerToken);
      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ status: 'CANCELADO' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CANCELADO');
    });

    it('otro CUSTOMER no puede cancelar una orden ajena (403)', async () => {
      const orderId = await createOrder(customerToken);
      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${customer2Token}`)
        .send({ status: 'CANCELADO' });

      expect(res.status).toBe(403);
    });

    it('el cliente no puede cancelar una vez EN_PREPARACION (403)', async () => {
      const orderId = await createOrder(customerToken);
      await toEnPreparacion(orderId);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ status: 'CANCELADO' });

      expect(res.status).toBe(403);
      expect(res.body.error.message).toBe('Solo puedes cancelar tu pedido mientras está confirmado');
    });

    it('ADMIN puede cancelar en LISTO (200)', async () => {
      const orderId = await createOrder(customerToken);
      await toListo(orderId);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'CANCELADO' });

      expect(res.status).toBe(200);
    });

    it('Cocina y repartidor no pueden cancelar (403)', async () => {
      const driver = await createDriver();
      const orderId = await createOrder(customerToken);

      for (const token of [restaurantToken, driver.token]) {
        const res = await request(app)
          .patch(`/api/v1/orders/${orderId}/status`)
          .set('Authorization', `Bearer ${token}`)
          .send({ status: 'CANCELADO' });
        expect(res.status).toBe(403);
      }
    });

    it('no se puede cancelar después de EN_CAMINO (400 para ADMIN)', async () => {
      const driver = await createDriver();
      const orderId = await createOrder(customerToken);
      await toEnCamino(orderId, driver.token);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'CANCELADO' });

      expect(res.status).toBe(400);
    });

    it('rechaza intentar setear CONFIRMADO manualmente (400 — solo se asigna en checkout)', async () => {
      const orderId = await createOrder(customerToken);
      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'CONFIRMADO' });

      expect(res.status).toBe(400);
    });

    it('rechaza un valor de estado desconocido (400)', async () => {
      const orderId = await createOrder(customerToken);
      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'ESTADO_INVENTADO' });

      expect(res.status).toBe(400);
    });

    it('retorna 404 al actualizar una orden inexistente', async () => {
      const res = await request(app)
        .patch('/api/v1/orders/00000000-0000-4000-8000-000000009999/status')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'EN_PREPARACION' });

      expect(res.status).toBe(404);
    });

    it('no permite transicionar un pedido ya ENTREGADO (400)', async () => {
      const driver = await createDriver();
      const orderId = await createOrder(customerToken);
      await toEntregado(orderId, driver.token);

      const res = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'CANCELADO' });

      expect(res.status).toBe(400);
    });
  });

  // ──────────────────────────────────────────────────────────────────────────────
  // Stock al cancelar (1.9)
  // ──────────────────────────────────────────────────────────────────────────────
  describe('Devolución de stock al cancelar (1.9)', () => {
    it('stock 10, pedido de 2, cancelar: el stock vuelve a 10', async () => {
      const orderId = await createOrder(customerToken, { items: [{ productId, quantity: 2 }] });

      const before = await request(app).get(`/api/v1/products/${productId}`);
      expect(before.body.data.stock).toBe(8);

      await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'CANCELADO' });

      const after = await request(app).get(`/api/v1/products/${productId}`);
      expect(after.body.data.stock).toBe(10);
    });

    it('cancelar dos veces: el segundo intento es 400 y el stock no se devuelve doble', async () => {
      const orderId = await createOrder(customerToken, { items: [{ productId, quantity: 2 }] });

      await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'CANCELADO' });

      const second = await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'CANCELADO' });

      expect(second.status).toBe(400);

      const product = await request(app).get(`/api/v1/products/${productId}`);
      expect(product.body.data.stock).toBe(10);
    });
  });
});
