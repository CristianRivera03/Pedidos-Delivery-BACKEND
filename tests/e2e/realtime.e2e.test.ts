import 'reflect-metadata';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as ioClient, Socket as ClientSocket } from 'socket.io-client';
import { Server } from 'socket.io';

import { createApp } from '@main/app';
import { createSocketServer } from '@infrastructure/realtime/socket.server';
import { SocketIoEventPublisher } from '@infrastructure/realtime/socket-io.event-publisher';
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

describe('Realtime E2E Test Suite (D1: Socket.IO, auth, salas, CORS)', () => {
  let app: App;
  let httpServer: http.Server;
  let io: Server;
  let publisher: SocketIoEventPublisher;
  let tokenService: TokenService;
  let url: string;

  let categoryRepo: CategoryInMemoryRepository;
  let productRepo: ProductInMemoryRepository;
  let orderRepo: OrderInMemoryRepository;
  let userRepo: UserInMemoryRepository;

  let adminToken: string;
  let customerToken: string;
  let otherCustomerToken: string;
  let sharedProductId: string;

  const clients: ClientSocket[] = [];

  function connect(token?: string): Promise<ClientSocket> {
    return new Promise((resolve, reject) => {
      const socket = ioClient(url, {
        auth: { token },
        transports: ['websocket'],
        reconnection: false,
      });
      clients.push(socket);
      socket.on('connect', () => resolve(socket));
      socket.on('connect_error', (err) => reject(err));
    });
  }

  function waitForEvent(socket: ClientSocket, event: string, timeoutMs = 500): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeoutMs);
      socket.once(event, (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });
  }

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
    httpServer = http.createServer(app);
    io = createSocketServer(httpServer);
    publisher = container.resolve<SocketIoEventPublisher>(SERVICE_SYMBOLS.EventPublisher);
    publisher.attach(io);

    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const port = (httpServer.address() as AddressInfo).port;
    url = `http://localhost:${port}`;

    tokenService = container.resolve<TokenService>(SERVICE_SYMBOLS.TokenService);
    adminToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000001', role: 'ADMIN' });
    customerToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000004', role: 'CUSTOMER' });
    otherCustomerToken = tokenService.sign({ sub: '00000000-0000-0000-0000-000000000005', role: 'CUSTOMER' });

    const category = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Comida' });
    const categoryId = category.body.data.id;

    const product = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId, name: 'Pupusa', price: 1.5, stock: 1000 });
    sharedProductId = product.body.data.id;
  });

  afterEach(() => {
    while (clients.length > 0) {
      clients.pop()?.disconnect();
    }
  });

  afterAll(async () => {
    io.close();
    await new Promise((resolve) => httpServer.close(resolve));
  });

  async function createOrderFor(token: string): Promise<string> {
    const order = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        paymentMethod: 'CASH',
        deliveryAddress: 'Colonia Escalón, calle 3 #45, San Salvador',
        deliveryReferences: 'Portón negro frente a la tienda',
        items: [{ productId: sharedProductId, quantity: 1 }],
      });
    return order.body.data.id as string;
  }

  describe('Autenticación del handshake', () => {
    it('rechaza la conexión sin token', async () => {
      await expect(connect(undefined)).rejects.toMatchObject({ message: 'UNAUTHORIZED' });
    });

    it('rechaza la conexión con token inválido', async () => {
      await expect(connect('token-invalido')).rejects.toMatchObject({ message: 'UNAUTHORIZED' });
    });

    it('conecta con un token válido', async () => {
      const socket = await connect(adminToken);
      expect(socket.connected).toBe(true);
    });
  });

  describe('Audiencia y salas', () => {
    it('un socket ADMIN recibe un evento emitido a role ADMIN; un CUSTOMER no', async () => {
      const adminSocket = await connect(adminToken);
      const customerSocket = await connect(customerToken);

      const adminPromise = waitForEvent(adminSocket, 'order:created');
      const customerPromise = waitForEvent(customerSocket, 'order:created', 200).catch(() => 'no-event');

      publisher.publish('order:created', { id: 'o1' }, { roles: ['ADMIN'] });

      const [adminResult, customerResult] = await Promise.all([adminPromise, customerPromise]);
      expect(adminResult).toMatchObject({ event: 'order:created', data: { id: 'o1' } });
      expect(customerResult).toBe('no-event');
    });

    it('un socket en varias salas de la audiencia recibe el evento exactamente una vez', async () => {
      const adminSocket = await connect(adminToken);
      let receivedCount = 0;
      adminSocket.on('order:created', () => {
        receivedCount += 1;
      });

      publisher.publish(
        'order:created',
        { id: 'o2' },
        { roles: ['ADMIN'], userIds: ['00000000-0000-0000-0000-000000000001'] },
      );

      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(receivedCount).toBe(1);
    });

    it('con broadcast: true, todos los sockets conectados lo reciben', async () => {
      const adminSocket = await connect(adminToken);
      const customerSocket = await connect(customerToken);

      const adminPromise = waitForEvent(adminSocket, 'product:availability');
      const customerPromise = waitForEvent(customerSocket, 'product:availability');

      publisher.publish(
        'product:availability',
        { productId: 'p1', isAvailable: false, stock: 0 },
        { broadcast: true },
      );

      const [adminResult, customerResult] = await Promise.all([adminPromise, customerPromise]);
      expect(adminResult).toMatchObject({ data: { productId: 'p1' } });
      expect(customerResult).toMatchObject({ data: { productId: 'p1' } });
    });
  });

  describe('order:join', () => {
    it('el dueño del pedido se une a la sala y recibe lo que se emita a ese orderId', async () => {
      const orderId = await createOrderFor(customerToken);
      const socket = await connect(customerToken);

      const ack = await new Promise((resolve) => socket.emit('order:join', { orderId }, resolve));
      expect(ack).toEqual({ ok: true });

      const eventPromise = waitForEvent(socket, 'order:status-changed');
      publisher.publish('order:status-changed', { orderId }, { orderId });
      await expect(eventPromise).resolves.toMatchObject({ data: { orderId } });
    });

    it('otro cliente que no es dueño recibe FORBIDDEN', async () => {
      const orderId = await createOrderFor(customerToken);
      const socket = await connect(otherCustomerToken);

      const ack = await new Promise((resolve) => socket.emit('order:join', { orderId }, resolve));
      expect(ack).toEqual({ ok: false, error: 'FORBIDDEN' });
    });

    it('un id inválido devuelve VALIDATION', async () => {
      const socket = await connect(customerToken);
      const ack = await new Promise((resolve) => socket.emit('order:join', { orderId: 'no-es-uuid' }, resolve));
      expect(ack).toEqual({ ok: false, error: 'VALIDATION' });
    });

    it('un id inexistente devuelve NOT_FOUND', async () => {
      const socket = await connect(customerToken);
      const ack = await new Promise((resolve) =>
        socket.emit('order:join', { orderId: '00000000-0000-0000-0000-000000009999' }, resolve),
      );
      expect(ack).toEqual({ ok: false, error: 'NOT_FOUND' });
    });
  });

  describe('Correlación de punta a punta (HTTP → evento)', () => {
    it('el evento recibido trae el mismo correlationId de la petición HTTP que lo causó', async () => {
      const orderId = await createOrderFor(customerToken);
      const adminSocket = await connect(adminToken);

      const eventPromise = waitForEvent(adminSocket, 'order:status-changed');

      await request(app)
        .patch(`/api/v1/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-correlation-id', 'e2e-corr-0001')
        .send({ status: 'EN_PREPARACION' });

      const received = (await eventPromise) as { meta: { correlationId: string } };
      expect(received.meta.correlationId).toBe('e2e-corr-0001');
    });
  });

  describe('CORS', () => {
    it('no expone access-control-allow-origin para un origin no permitido', async () => {
      const res = await request(app).get('/health').set('Origin', 'https://evil.example');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('refleja el origin permitido y expone x-correlation-id', async () => {
      const res = await request(app).get('/health').set('Origin', 'http://localhost:5173');
      expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
      expect(res.headers['access-control-expose-headers']).toContain('x-correlation-id');
    });
  });
});
