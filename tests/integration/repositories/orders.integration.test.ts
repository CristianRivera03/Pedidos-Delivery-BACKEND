import 'reflect-metadata';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '@main/app';
import { container } from '@infrastructure/config/di/container';
import { SERVICE_SYMBOLS } from '@infrastructure/config/di/symbols';
import { PrismaClient } from '@infrastructure/database/prisma/prisma.client';
import { TokenService } from '@core/services/token.service';
import { env } from '@infrastructure/config/env';

// Fail closed: only an explicitly enabled, isolated local CI database is allowed.
const enabled = process.env.RUN_DB_INTEGRATION === 'true';
function isIsolatedDatabase(value: string | undefined): boolean {
  if (!value) return false;
  const url = new URL(value);
  return ['localhost', '127.0.0.1'].includes(url.hostname) &&
    url.pathname === '/delivery_ci_test';
}
if (enabled && (env.NODE_ENV !== 'test' ||
    !isIsolatedDatabase(process.env.DATABASE_URL) ||
    !isIsolatedDatabase(env.DATABASE_URL) ||
    !isIsolatedDatabase(process.env.DIRECT_URL))) {
  throw new Error('Integration tests require an isolated local delivery_ci_test database');
}

const integration = enabled ? describe : describe.skip;
integration('PostgreSQL real: checkout, cancelación y concurrencia', () => {
  let app: ReturnType<typeof createApp>;
  let prisma: PrismaClient;
  let tokens: TokenService;
  const ids: { users: string[]; products: string[]; categories: string[] } = {
    users: [], products: [], categories: [],
  };
  let customer: string;
  let driver1: string;
  let driver2: string;
  let product: string;

  beforeAll(() => {
    app = createApp();
    prisma = container.resolve<PrismaClient>(SERVICE_SYMBOLS.PrismaClient);
    tokens = container.resolve<TokenService>(SERVICE_SYMBOLS.TokenService);
  });

  async function user(role: 'CUSTOMER' | 'DELIVERY'): Promise<string> {
    const id = randomUUID();
    await prisma.user.create({ data: {
      id, role, name: 'Fixture Integración', phone: '70123459',
      email: `${id}@example.invalid`, passwordHash: 'not-a-login-fixture',
    } });
    ids.users.push(id);
    return id;
  }

  beforeEach(async () => {
    customer = await user('CUSTOMER');
    driver1 = await user('DELIVERY');
    driver2 = await user('DELIVERY');
    const category = await prisma.category.create({ data: { name: `CI-${randomUUID()}` } });
    ids.categories.push(category.id);
    const item = await prisma.product.create({ data: {
      categoryId: category.id, name: 'Hamburguesa', price: 5, stock: 2,
    } });
    product = item.id;
    ids.products.push(product);
  });

  afterEach(async () => {
    // Only delete fixtures created by this suite; never truncate the database.
    await prisma.order.deleteMany({ where: { userId: { in: ids.users } } });
    await prisma.product.deleteMany({ where: { id: { in: ids.products } } });
    await prisma.category.deleteMany({ where: { id: { in: ids.categories } } });
    await prisma.user.deleteMany({ where: { id: { in: ids.users } } });
    ids.users.length = ids.products.length = ids.categories.length = 0;
  });
  afterAll(async () => { if (prisma) await prisma.$disconnect(); });

  const auth = (id: string, role: 'CUSTOMER' | 'DELIVERY') =>
    `Bearer ${tokens.sign({ sub: id, role })}`;
  const checkout = (quantity: number) => request(app)
    .post('/api/v1/orders').set('Authorization', auth(customer, 'CUSTOMER'))
    .send({ paymentMethod: 'CASH', deliveryAddress: 'Colonia Escalón, calle tres',
      deliveryReferences: 'Portón negro frente a la tienda', items: [{ productId: product, quantity }] });
  const accept = (id: string, driver: string) => request(app)
    .patch(`/api/v1/orders/${id}/accept`).set('Authorization', auth(driver, 'DELIVERY'));
  const stock = async () => (await prisma.product.findUniqueOrThrow({ where: { id: product } })).stock;
  const create = async () => {
    const res = await checkout(1);
    expect(res.status).toBe(201);
    return res.body.data.id as string;
  };

  it('dos checkouts simultáneos: solo uno compra las dos unidades', async () => {
    const results = await Promise.all([checkout(2), checkout(2)]);
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    expect(await stock()).toBe(0);
    expect(await prisma.order.count({ where: { userId: customer } })).toBe(1);
  });

  it('cancelar devuelve stock y no permite devolverlo dos veces', async () => {
    const id = await create();
    expect(await stock()).toBe(1);
    const cancel = () => request(app).patch(`/api/v1/orders/${id}/status`)
      .set('Authorization', auth(customer, 'CUSTOMER')).send({ status: 'CANCELADO' });
    expect((await cancel()).status).toBe(200);
    expect(await stock()).toBe(2);
    expect((await cancel()).status).toBeGreaterThanOrEqual(400);
    expect(await stock()).toBe(2);
    expect((await prisma.order.findUniqueOrThrow({ where: { id } })).status).toBe('CANCELADO');
  });

  it('dos repartidores aceptan el mismo pedido: solo uno gana', async () => {
    const id = await create();
    const results = await Promise.all([accept(id, driver1), accept(id, driver2)]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    const order = await prisma.order.findUniqueOrThrow({ where: { id } });
    expect(order.deliveryUserId).toBe(results[0].status === 200 ? driver1 : driver2);
    expect(order.deliveryAcceptedAt).not.toBeNull();
  });

  it('un repartidor no puede aceptar dos pedidos simultáneamente', async () => {
    const a = await create();
    const b = await create();
    const results = await Promise.all([accept(a, driver1), accept(b, driver1)]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.order.count({ where: { deliveryUserId: driver1, id: { in: [a, b] } } })).toBe(1);
  });
});
