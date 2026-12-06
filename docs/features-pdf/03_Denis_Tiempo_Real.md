# 03 · Denis Vásquez Vásquez (U20220066): Tiempo real con WebSocket (backend y frontend)

| | |
|---|---|
| **Componente** | Servidor y cliente Socket.IO, eventos de dominio, Dashboard con métricas reales, carrito en vivo, CORS y proxy |
| **Tareas del PDF** | 2.1 a 2.8, más **2.9 (nueva)**: `trust proxy` para que el límite de login funcione detrás de Render |
| **Repos** | `Pedidos-Delivery-BACKEND` (D1, D2) y `Pedidos-Delivery-FRONTEND` (D3, D4) |
| **PR e hitos** | D1 en H1 · D2 en H2 · D3 y D4 en H4 |
| **Revisa tus PR** | Cristian en el backend; José Carlos en el frontend, porque tocas su `orders.store` |
| **Video** | 06:00–09:30: el cliente se registra en vivo, hace un pedido, todo se actualiza sin recargar, agotado y resiliencia |

---

## 1. Contratos que produces y consumes

| Produces | Sección de `00_CONTRATOS.md` |
|---|---|
| Conexión, salas, sobre, eventos y audiencia de Socket.IO | §8 |
| Puerto `EventPublisher` y sus adaptadores | §8.6 |
| `OrderMetricsRepository`, `GET /orders/metrics` y `OrderMetricsDto` | §5.4, §6.3, §7 |
| `CORS_ORIGINS` y `TRUST_PROXY_HOPS` | §11.1 |
| `realtimeStore`, adiciones a `cartStore` y tipos de eventos en el frontend | §12.4, §12.5 |
| Logs `realtime.*` | §10 |

| Consumes | De quién | Cuándo |
|---|---|---|
| `request-context.ts` (`getCorrelationId`, `generateCorrelationId`) y `socket-context.ts` (`socketCorrelationMiddleware`, `runWithSocketContext`) | Ixar (I1) | Antes de D1 |
| `OrderDto` nuevo, `updateStatus`, asignación, disponibilidad y `GetOrderUseCase` con visibilidad | Cristian (C2, C3) | Antes de D2 |
| `ordersStore.applyOrder`, `reload`, `clear` | José Carlos (J2) | Antes de D3 |
| `Product.isAvailable`, `isSoldOut` y la página `/availability` | José Carlos (J3) | Antes de D3 y D4 |
| `correlation.ts` (`getSessionCorrelationId`, `logTrace`) | Ixar (I5) | Antes de D3 |
| Clases CSS y Navbar/MainLayout ya rediseñados | Meybeline (M1, M2, M3, M4) | Antes de D3 y D4 |

---

## 2. Reglas específicas para tu agente
- **Emitir solo después de escribir.** Ningún `publish` va antes de que la escritura en base de datos haya terminado bien.
- **Una emisión, varias salas:** `io.to([salas]).emit(...)` en **una** llamada, para que nadie reciba duplicados.
- **Emitir nunca rompe la respuesta HTTP:** `publish` es síncrono y atrapa sus propios errores.
- Los nombres de salas solo salen de `rooms.ts`, y los de eventos solo del tipo `RealtimeEventName`.
- **Frontend idempotente:** todo evento de pedido pasa por `ordersStore.applyOrder`. Nunca mutes la lista directamente.
- Archivos de otros dueños que tocas:
  - Casos de uso de Cristian: solo la inyección de `EventPublisher` y las llamadas a `publish`.
  - `orders.store.ts` y `pages/orders/*` de José Carlos: solo quitar el polling.
  - `MainLayout.tsx` y `Navbar.tsx` de Meybeline: una línea cada uno.
  - `Dashboard.tsx`: reemplazar el bloque de métricas fijas.
  - `Catalog.tsx` y `Availability.tsx`: agregar la suscripción.
- Socket.IO **versión 4** en el servidor y el cliente, con la misma versión mayor.

---

## 3. PR D1 — Servidor Socket.IO, autenticación, salas, CORS y proxy (2.1, 2.2, 2.8, 2.9)

**Repo:** backend · **Rama:** `feat/realtime-socket-server` · **Hito:** H1 · **Depende de:** I1 en `development`

### 3.1 Cambios
1. **Dependencias:**
   ```
   npm i socket.io@^4
   npm i -D socket.io-client@^4
   ```
2. **Puerto:** `src/core/services/event-publisher.service.ts`, exactamente como en el contrato §8.6.
3. **`src/infrastructure/realtime/rooms.ts`:**
   ```ts
   export const roomForRole = (role: Role) => `role:${role}`;
   export const roomForUser = (userId: string) => `user:${userId}`;
   export const roomForOrder = (orderId: string) => `order:${orderId}`;
   export function roomsForAudience(a: EventAudience): string[] {
     return [...new Set([
       ...(a.roles ?? []).map(roomForRole),
       ...(a.userIds ?? []).filter(Boolean).map(roomForUser),
       ...(a.orderId ? [roomForOrder(a.orderId)] : []),
     ])];
   }
   ```
4. **`src/infrastructure/realtime/socket-io.event-publisher.ts`** (`@injectable()`, recibe `LoggerService` por inyección):
   - `attach(io: Server)` y `publish(event, data, audience)`.
   - Arma el sobre `{ event, data, meta: { correlationId: getCorrelationId() ?? generateCorrelationId(), emittedAt: getElSalvadorNowIsoString() } }`.
   - Con `broadcast`, usa `io.emit`; si no, `io.to(rooms).emit` cuando haya al menos una sala.
   - Registra `realtime.event_emitted` en nivel debug.
   - Todo va dentro de `try/catch`; en el catch, `realtime.publish_failed`.
   - Antes de `attach`, no hace nada.
5. **`src/infrastructure/realtime/in-memory.event-publisher.ts`:** `published: { event; data; audience }[]` y `clear()`.
6. **`src/infrastructure/realtime/socket.server.ts`:**
   ```ts
   export function createSocketServer(httpServer: HttpServer): Server {
     const io = new Server(httpServer, { cors: { origin: env.CORS_ORIGINS, methods: ['GET', 'POST'] } });
     io.use(socketCorrelationMiddleware);           // Ixar (I1): socket.data.correlationId
     io.use(socketAuthMiddleware);                  // JWT → socket.data.user = { id, role }
     io.on('connection', (socket) => {
       const { id, role } = socket.data.user;
       socket.join([roomForRole(role), roomForUser(id)]);
       runWithSocketContext(socket, () => logger.info('realtime.connected', { socketId: socket.id }));
       socket.on('order:join', (payload, ack) => runWithSocketContext(socket, () => handleJoin(socket, payload, ack)));
       socket.on('order:leave', (payload, ack) => { ...socket.leave(roomForOrder(payload.orderId)); ack?.({ ok: true }); });
       socket.on('disconnect', (reason) => runWithSocketContext(socket, () => logger.info('realtime.disconnected', { socketId: socket.id, reason })));
     });
     return io;
   }
   ```
   - `socketAuthMiddleware`:
     - Lee `socket.handshake.auth?.token` y lo verifica con `container.resolve<TokenService>(SERVICE_SYMBOLS.TokenService).verify<AuthTokenPayload>(token)`.
     - Si falla, registra `realtime.auth_failed` y llama a `next(new Error('UNAUTHORIZED'))`.
   - `handleJoin`:
     - Valida `orderId` con `z.string().uuid()`; si es inválido, `VALIDATION`.
     - Llama a `container.resolve<GetOrderUseCase>(USE_CASE_SYMBOLS.GetOrderUseCase).execute(orderId, socket.data.user)`.
     - Si pasa, `socket.join(roomForOrder(orderId))` y `ack({ ok: true })`.
     - `NotFoundError` responde `NOT_FOUND` y `ForbiddenError` responde `FORBIDDEN`.
     - Si no llega `ack` (no es función), no responde.
7. **DI:**
   - `SERVICE_SYMBOLS.EventPublisher = Symbol.for('EventPublisher')`.
   - `container.ts` registra `SocketIoEventPublisher` como singleton, con la guarda `isRegistered`.
8. **`src/main/server.ts`:**
   - `const httpServer = http.createServer(app)` en lugar de `app.listen`.
   - `const io = createSocketServer(httpServer)`.
   - `(container.resolve(SERVICE_SYMBOLS.EventPublisher) as SocketIoEventPublisher).attach(io)`.
   - `httpServer.listen(env.PORT, ...)`.
   - En el apagado: `io.close()` y después `httpServer.close(...)`.
9. **CORS, 2.8:** nuevo `src/infrastructure/config/cors.ts`:
   ```ts
   export function buildCorsOptions(): CorsOptions {
     return {
       origin: (origin, cb) => cb(null, !origin || env.CORS_ORIGINS.includes(origin)),
       methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
       allowedHeaders: ['Content-Type', 'Authorization', 'x-correlation-id'],
       exposedHeaders: ['x-correlation-id'],
     };
   }
   ```
   En `app.ts`, `cors(...)` pasa a `cors(buildCorsOptions())`, conservando las cabeceras que Ixar agregó en I1.
10. **Proxy, 2.9:** en `app.ts`, inmediatamente después de `const app = express();`, agrega `app.set('trust proxy', env.TRUST_PROXY_HOPS);`.
11. **`env.ts`:**
    - `CORS_ORIGINS`: string → `split(',').map(trim).filter(Boolean)`; por defecto `'http://localhost:5173'`.
    - `refine`: si `NODE_ENV === 'production'`, `CORS_ORIGINS` debe venir explícita.
    - `TRUST_PROXY_HOPS`: `z.coerce.number().int().min(0).default(0)`.
    - Actualiza `.env.example` y, en `render.yaml`, `envVars`: `CORS_ORIGINS=https://app-delivery-frontend.netlify.app` y `TRUST_PROXY_HOPS=1`.

### 3.2 Tests
**Nuevo `tests/e2e/realtime.e2e.test.ts`** (servidor real en un puerto efímero):
```ts
beforeAll(async () => {
  // registerInstance de los repositorios en memoria, igual que order.e2e
  app = createApp();
  httpServer = createServer(app);
  io = createSocketServer(httpServer);
  publisher = container.resolve(SERVICE_SYMBOLS.EventPublisher) as SocketIoEventPublisher;
  publisher.attach(io);
  await new Promise<void>((r) => httpServer.listen(0, r));
  url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
});
afterAll(async () => { io.close(); await new Promise((r) => httpServer.close(r)); });
```
Helper `connect(token?)`: `ioClient(url, { auth: { token }, transports: ['websocket'], reconnection: false })`, que se resuelve en `connect` o se rechaza en `connect_error`.

| Caso | Esperado |
|---|---|
| Sin token y con token inválido | `connect_error` con `message === 'UNAUTHORIZED'` |
| Con token válido | Conecta |
| `publisher.publish('order:created', {...}, { roles: ['ADMIN'] })` | Lo recibe el socket ADMIN; el CUSTOMER no (espera 200 ms) |
| Audiencia `{ roles: ['ADMIN'], userIds: [adminId] }` | El socket ADMIN recibe el evento **exactamente una vez** |
| `broadcast: true` | Lo reciben todos |
| `order:join` del dueño | `{ ok: true }` y después recibe lo que se emita a `orderId` |
| `order:join` de otro cliente | `{ ok: false, error: 'FORBIDDEN' }` |
| `order:join` con id inválido | `VALIDATION` |
| `order:join` con id inexistente | `NOT_FOUND` |

**CORS**, con supertest sobre `createApp()`:

| Caso | Esperado |
|---|---|
| `GET /health` con `Origin: https://evil.example` | Sin `access-control-allow-origin` |
| Con `Origin: http://localhost:5173` | La cabecera es igual al origin y `access-control-expose-headers` contiene `x-correlation-id` |

**Unitario** `tests/unit/infrastructure/realtime/rooms.test.ts`: `roomsForAudience` deduplica y filtra vacíos.

### 3.3 Criterios de aceptación
- [ ] Un socket sin JWT válido no conecta. Uno válido entra a `role:<ROL>` y `user:<id>`.
- [ ] `order:join` aplica exactamente la visibilidad de `GetOrderUseCase`.
- [ ] No hay eventos duplicados cuando un socket pertenece a varias salas de la audiencia.
- [ ] CORS solo acepta los orígenes de `CORS_ORIGINS` (más peticiones sin `Origin`) y expone `x-correlation-id`.
- [ ] Con `NODE_ENV=production` y sin `CORS_ORIGINS`, el arranque falla con un mensaje claro de Zod.
- [ ] `trust proxy` se configura desde `TRUST_PROXY_HOPS`.
- [ ] El apagado ordenado cierra Socket.IO y luego HTTP.
- [ ] Lint, typecheck y tests en verde. No quedan *open handles* en Jest (`--detectOpenHandles` limpio en el test nuevo).

### 3.4 Verificación en producción (después de H3)
- En la consola de `https://app-delivery-frontend.netlify.app`, después de D3 (o con un script de `socket.io-client`), la conexión responde 101 (WebSocket) o hace polling y luego *upgrade*.
- **Proxy:** en los logs de Render, el campo `clientIp` del log de petición (I1) debe mostrar **tu IP pública** (compárala con `https://ifconfig.me`).
  - Si muestra una IP de Render o de Cloudflare, sube `TRUST_PROXY_HOPS` a `2` en el dashboard y repite.
  - Desde dos redes distintas (wifi y datos del celular), el encabezado `RateLimit-Remaining` de `POST /auth/login` debe bajar **por separado**.

### 3.5 Prompt para el agente
```text
Eres el agente de implementación de Denis (Pedidos-Delivery, GEDS C3, Grupo 1).
Lee completos ../Plan_Implementacion_C3/00_CONTRATOS.md (secciones 8, 9, 10, 11), README.md (secciones 2 y 3) y
03_Denis_Tiempo_Real.md. Ejecuta SOLO el PR D1 (sección 3) en el repo BACKEND.
Verifica primero que existen src/infrastructure/observability/request-context.ts y socket-context.ts (PR I1 de Ixar);
si no existen, detente y avísame. Socket.IO v4. Emisión con una sola llamada io.to([salas]).emit. publish nunca lanza.
Escribe los tests de realtime.e2e.test.ts con servidor real en puerto 0 y cierra todo en afterAll.
Al final: lint, typecheck, test (y jest --detectOpenHandles sobre el test nuevo). Sin push. Commit sin Co-Authored-By.
```

---

## 4. PR D2 — Emisión de eventos y métricas reales (2.3, 2.5 backend)

**Repo:** backend · **Rama:** `feat/realtime-order-events-metrics` · **Hito:** H2 · **Depende de:** C3 y D1 en `development`

### 4.1 Emisión de eventos
1. **`src/application/realtime/realtime-events.ts`:**
   ```ts
   export type OrderCreatedPayload = OrderDto;
   export interface OrderStatusChangedPayload { order: OrderDto; previousStatus: OrderStatus }
   export interface OrderAssignedPayload { order: OrderDto; previousDeliveryUserId: string | null; acceptedBy: 'DELIVERY' | 'ADMIN' }
   export interface ProductAvailabilityPayload { productId: string; isAvailable: boolean; stock: number }
   ```
2. **`src/application/realtime/order-audience.ts`:** `orderAudience(order: Order, extraUserIds: (string | null)[] = [], opts: { includeDeliveryRole?: boolean } = {}): EventAudience`, según el contrato §8.4.
   - Un pedido **sin repartidor** incluye el rol `DELIVERY` (así entra y sale de la bolsa de todos los repartidores en vivo).
   - Con `includeDeliveryRole: true` (solo para `order:assigned`) también lo incluye, para que los demás repartidores lo quiten de su bolsa.
3. **`src/application/realtime/publish-product-availability.ts`:**
   ```ts
   export async function publishProductAvailability(products: ProductRepository, events: EventPublisher,
     productIds: string[], logger: LoggerService): Promise<void> {
     for (const id of new Set(productIds)) {
       try {
         const p = await products.findById(id);
         if (p) events.publish<ProductAvailabilityPayload>('product:availability',
           { productId: id, isAvailable: p.isAvailable(), stock: p.getStock() }, { broadcast: true });
       } catch (err) { logger.error('realtime.publish_failed', { event: 'product:availability', error: (err as Error).message }); }
     }
   }
   ```
4. **Casos de uso.** Inyecta `@inject(SERVICE_SYMBOLS.EventPublisher) private readonly events: EventPublisher`, y además `ProductRepository` y `LoggerService` donde haga falta.

   | Caso de uso | Momento | Emisión |
   |---|---|---|
   | `CreateOrderUseCase` | Después de obtener el pedido `CONFIRMADO` (efectivo, o tarjeta aprobada) | `order:created` con `OrderMapper.toDto(order)` y `orderAudience(order)`; luego `await publishProductAvailability(...)` con los `productId` del pedido. En la rama de tarjeta rechazada, **ningún** evento. |
   | `UpdateOrderStatusUseCase` | Después de `updateStatus` | `order:status-changed` con `{ order: dto, previousStatus }`. Si el nuevo estado es `CANCELADO`, además `publishProductAvailability(...)`. |
   | `AcceptOrderDeliveryUseCase` | Después de `acceptDelivery` | `order:assigned` con `{ order: dto, previousDeliveryUserId: null, acceptedBy: 'DELIVERY' }` y `orderAudience(updated, [], { includeDeliveryRole: true })` |
   | `AssignOrderDeliveryUseCase` (reasignación del Admin) | Después de `saveAssignment` | `order:assigned` con `{ order: dto, previousDeliveryUserId, acceptedBy: 'ADMIN' }` y `orderAudience(updated, [previousDeliveryUserId], { includeDeliveryRole: true })` |
   | `UpdateProductAvailabilityUseCase` | Después de `setAvailability` | `product:availability` con `{ productId, isAvailable, stock }` y `{ broadcast: true }` |

### 4.2 Métricas
1. **Utilidad** en `src/application/utils/el-salvador-date.util.ts`: `getElSalvadorDayRange(now = new Date()): { from: Date; to: Date }`.
   - Medianoche de El Salvador = 06:00 UTC del mismo día local.
   - Ejemplo: `now = 2026-12-03T05:30Z` (23:30 del 2 de diciembre en El Salvador) da `from = 2026-12-02T06:00Z` y `to = 2026-12-03T06:00Z`.
2. **Puerto:** `src/core/repositories/order-metrics.repository.ts` (contrato §5.4).
3. **Prisma:** `src/infrastructure/repositories/order-metrics.prisma.repository.ts`.
   - Lanza en paralelo, con `Promise.all`:
     - `order.count` (de hoy, sin `CREADO`);
     - `order.findMany` de los entregados hoy, con `select { createdAt, deliveredAt, total }`;
     - `order.count` de los cancelados hoy;
     - `order.groupBy({ by: ['status'], where: { status: { in: ACTIVE_STATUSES } }, _count: { _all: true } })`;
     - `user.count({ where: { role: 'CUSTOMER', isActive: true } })`.
   - En JS calcula `revenueToday` (round2) y `avgDeliveryMinutesToday` (1 decimal o `null`).
   - Los estados sin filas en `groupBy` valen `0`.
4. **En memoria:** `src/infrastructure/repositories/order-metrics.in-memory.repository.ts`.
   - Constructor `(orders: OrderRepository, users: UserRepository)`.
   - Usa **solo métodos públicos del puerto**: `orders.findPaginated({ limit: 100000 })` y `users.findAll()`.
   - Mismas definiciones que la versión Prisma.
5. **Caso de uso:** `src/application/usecases/order/get-order-metrics.usecase.ts`, con `execute(now = new Date())` que llama a `getMetrics(getElSalvadorDayRange(now))`.
6. **DTO:** `OrderMetricsDto` (contrato §6.3) con `generatedAt`. Agrega `toMetricsDto` en `order.mapper.ts` o en un mapper nuevo `order-metrics.mapper.ts`.
7. **HTTP:**
   - `OrderController.metrics(req, res)`.
   - En `order.routes.ts`: `router.get('/metrics', authGuard, authorize('ADMIN'), (req, res, next) => controller.metrics(req, res).catch(next));` **justo antes** de `router.get('/:id', ...)`.
   - Deja un bloque `@openapi` mínimo; Ixar lo completa.
8. **DI:** `REPOSITORY_SYMBOLS.OrderMetricsRepository` y `USE_CASE_SYMBOLS.GetOrderMetricsUseCase`.

### 4.3 Tests
**Nuevo `tests/e2e/order-events.e2e.test.ts`.** Registra `new InMemoryEventPublisher()` en `SERVICE_SYMBOLS.EventPublisher` antes de `createApp()` y vacíalo en `beforeEach`.

| Acción | Esperado en `published` |
|---|---|
| Checkout `CASH` | 1 `order:created` con `audience.roles = ['ADMIN','RESTAURANT','DELIVERY']` (el pedido entra a la bolsa) y `userIds` con el cliente; además 1 `product:availability` por producto con el **stock nuevo** |
| `CONFIRMADO → EN_PREPARACION` | `order:status-changed` con `previousStatus: 'CONFIRMADO'` |
| Repartidor acepta (`PATCH /accept`) | 1 `order:assigned` con `acceptedBy: 'DELIVERY'`, `previousDeliveryUserId: null` y `'DELIVERY'` en `audience.roles` |
| Un segundo repartidor intenta aceptar (409) | **Ningún** evento |
| `EN_PREPARACION` de un pedido ya aceptado | `order:status-changed` **sin** `'DELIVERY'` en `audience.roles`; el repartidor que lo aceptó está en `userIds` |
| Admin reasigna | `order:assigned` con `acceptedBy: 'ADMIN'`; `previousDeliveryUserId` es el primero y está en `audience.userIds` |
| Cancelar | `order:status-changed` y `product:availability` con el stock devuelto |
| `PATCH /availability` | `product:availability` con `broadcast: true` |
| Cualquier petición que termine en 4xx (403, 409) | **Ningún** evento |
| Pago con tarjeta rechazado (stub de `PaymentService`) | Ningún evento |

**Nuevo `tests/e2e/order-metrics.e2e.test.ts`:**

| Caso | Esperado |
|---|---|
| Escenario: 3 pedidos (1 entregado, 1 cancelado, 1 confirmado) y GET como ADMIN | `ordersToday: 3`, `deliveredToday: 1`, `cancelledToday: 1`, `activeByStatus.CONFIRMADO: 1`, `revenueToday` = total del entregado, `avgDeliveryMinutesToday` numérico |
| CUSTOMER, RESTAURANT o DELIVERY | 403 |
| La ruta `/orders/metrics` | **No** responde 400 por uuid |

**En `tests/e2e/realtime.e2e.test.ts` (de D1), correlación de punta a punta:**
1. Socket ADMIN conectado.
2. Petición HTTP real a `${url}/api/v1/orders/:id/status` con la cabecera `x-correlation-id: e2e-corr-0001`.
3. El evento recibido trae `meta.correlationId === 'e2e-corr-0001'`.

**Unitario:** `getElSalvadorDayRange` en `tests/unit/application/utils/el-salvador-date.util.test.ts`, incluido el borde de las 23:30 locales.

### 4.4 Criterios de aceptación
- [ ] Los cuatro eventos se emiten exactamente en los momentos y con las audiencias del contrato §8.4, y **nunca** después de un error.
- [ ] `meta.correlationId` coincide con el `x-correlation-id` de la petición que causó el evento.
- [ ] `GET /orders/metrics` cumple las definiciones del §5.4, con "hoy" en hora de El Salvador.
- [ ] La ruta `/metrics` está registrada antes de `/:id`.
- [ ] Lint, typecheck y tests en verde.

### 4.5 Prompt para el agente
```text
Eres el agente de implementación de Denis (Pedidos-Delivery, GEDS C3, Grupo 1).
Lee ../Plan_Implementacion_C3/00_CONTRATOS.md (secciones 5.4, 6, 7, 8, 9.2, 10), README.md (secciones 2 y 3) y
03_Denis_Tiempo_Real.md. Ejecuta SOLO el PR D2 (sección 4) en el repo BACKEND.
En los casos de uso de Cristian solo agregas la inyección de EventPublisher/ProductRepository/LoggerService y las
llamadas a publish DESPUÉS de la escritura exitosa; no cambies su lógica. GET /orders/metrics va antes de GET /:id.
El repositorio de métricas en memoria solo usa métodos públicos de los puertos.
Al final: lint, typecheck, test. Sin push. Commit sin Co-Authored-By.
```

---

## 5. PR D3 — Cliente en tiempo real, avisos y reconexión (2.4, 2.7 y la parte frontend de 3.3)

**Repo:** frontend · **Rama:** `feat/realtime-client` · **Hito:** H4 · **Depende de:** D2 (en el backend), J2, J3, I5 y M2 en `development`

### 5.1 Cambios
1. **Dependencia:** `npm i socket.io-client@^4`.
2. **`src/core/realtime/events.ts`:** espejo de los tipos del contrato §8.3 y §8.4:
   ```ts
   export type RealtimeEventName = 'order:created' | 'order:status-changed' | 'order:assigned' | 'product:availability';
   export interface RealtimeEnvelope<T> { event: RealtimeEventName; data: T; meta: { correlationId: string; emittedAt: string } }
   export interface RealtimePayloads {
     'order:created': Order;
     'order:status-changed': { order: Order; previousStatus: OrderStatus };
     'order:assigned': { order: Order; previousDeliveryUserId: string | null; acceptedBy: 'DELIVERY' | 'ADMIN' };
     'product:availability': { productId: string; isAvailable: boolean; stock: number };
   }
   ```
3. **`src/infrastructure/realtime/socket.client.ts`:**
   ```ts
   export function createRealtimeSocket(): Socket {
     return io(new URL(ENV.API_BASE_URL).origin, {
       autoConnect: false,
       reconnection: true, reconnectionDelay: 1000, reconnectionDelayMax: 5000,
       auth: (cb) => cb({ token: authStore.token(), correlationId: getSessionCorrelationId() }),
     });
   }
   ```
4. **`src/state/realtime.store.ts`** (API del contrato §12.4), dentro de `createRoot`:
   - Un único socket y un `Map<RealtimeEventName, Set<handler>>`. `socket.onAny((event, env) => { logTrace('ws', { event, correlationId: env?.meta?.correlationId }); dispatch(event, env); })`.
   - `status`:
     - `connect` → `'connected'`. Si ya había conectado antes, ejecuta los manejadores de `onReconnect`.
     - `disconnect` → `'reconnecting'`, salvo cuando la razón es `'io client disconnect'`, que da `'disconnected'`.
     - `connect_error` → si `err.message === 'UNAUTHORIZED'`, llama a `authStore.logout()` y pasa a `'disconnected'`; si no, `'reconnecting'`.
   - `createEffect(on(authStore.token, (t) => t ? socket.connect() : socket.disconnect()))`.
   - `window.addEventListener('online', () => { if (!socket.connected && authStore.token()) socket.connect(); })`, para recuperarse rápido en la demo de resiliencia.
   - Cada handler va en `try/catch`: un handler que falla no corta a los demás.
5. **`src/state/toast.store.ts`:** `toasts()`, `push({ kind: 'info' | 'success' | 'warning' | 'error', title, message?, ttlMs = 5000 })` y `dismiss(id)`. Máximo 4 visibles.
6. **`src/state/realtime-toasts.ts`:** función **pura** `buildToast(event, payload, user, orders: Order[] = []): ToastInput | null`, para poder testearla. `orders` es la lista actual de `ordersStore`, solo para saber si el repartidor está ocupado.

   | Evento | Rol | Aviso |
   |---|---|---|
   | `order:created` | ADMIN o RESTAURANT | "Nuevo pedido #XXXXXXXX" con el total. Al CUSTOMER no se le avisa. |
   | `order:status-changed` | CUSTOMER dueño | "Tu pedido #X: <etiqueta>" |
   | `order:status-changed` a `CANCELADO` | DELIVERY asignado y RESTAURANT | "Pedido #X cancelado" |
   | `order:status-changed` a `ENTREGADO` | ADMIN | "Pedido #X entregado" |
   | `order:created` | DELIVERY | "Nuevo pedido disponible #X" (entra a su bolsa). Si el repartidor está ocupado (`isDeliveryBusy`, contrato §12.2), no se le avisa. |
   | `order:assigned` con `acceptedBy: 'DELIVERY'` | El repartidor que aceptó | `null` (él mismo pulsó Aceptar; la vista ya lo confirma) |
   | `order:assigned` con `acceptedBy: 'DELIVERY'` | ADMIN y el CUSTOMER dueño | "Pedido #X: repartidor <nombre> en camino pronto" (Admin: "<nombre> aceptó el pedido #X") |
   | `order:assigned` con `acceptedBy: 'ADMIN'` | El nuevo repartidor | "Te asignaron el pedido #X" |
   | `order:assigned` con `acceptedBy: 'ADMIN'` | El repartidor anterior | "El pedido #X fue reasignado" |
   | `order:assigned` | Otros repartidores | `null` (el pedido solo sale de su bolsa, sin aviso) |

   Las etiquetas salen de `ORDER_STATUS_LABELS`, y `#X` son los primeros 8 caracteres del id en mayúsculas.
7. **`src/state/realtime-bindings.ts`:** `initRealtimeBindings()`, que se llama **una vez** desde `App.tsx`.
   - `order:created`, `order:status-changed` y `order:assigned` → `ordersStore.applyOrder(order)` y `toastStore.push(buildToast(...))` si no es `null`.
   - `applyOrder` (de José Carlos) ya aplica la regla de visibilidad del repartidor: un pedido aceptado por otro **sale** de la bolsa (contrato §12.3). No dupliques esa lógica aquí.
   - `onReconnect` → `ordersStore.reload()`.
   - `createEffect(on(authStore.token, (t) => { if (!t) ordersStore.clear(); }))`.
8. **Quitar el polling (2.4):**
   - Borra `startPolling` y `stopPolling` de `src/state/orders.store.ts`, junto con su `setInterval`.
   - Borra sus llamadas en `src/pages/orders/*`.
   - Verifica con `grep -rn "setInterval" src`: solo deben quedar los temporizadores de avisos.
9. **Componentes nuevos** (las clases usan los prefijos `.toast-*` y `.realtime-*`):
   - `src/components/ui/ToastHost.tsx` y su CSS. Aviso fijo abajo en móvil y arriba a la derecha desde 1024 px, con `role="status"` y `aria-live="polite"`.
   - Insertar `<ToastHost/>` en `MainLayout.tsx` (una línea).
   - `src/components/ui/RealtimeStatusBadge.tsx`: un punto con el texto "En vivo" (verde), "Reconectando…" (amarillo) o "Sin conexión" (gris).
   - Insertar `<RealtimeStatusBadge/>` en `Navbar.tsx` (una línea, en la zona del usuario).
10. **Catálogo en vivo** (`src/pages/Catalog.tsx`):
    - `onCleanup(realtimeStore.on('product:availability', ({ data }) => setProducts(list => list.map(p => p.id === data.productId ? { ...p, isAvailable: data.isAvailable, stock: data.stock } : p))))`.
    - `onCleanup(realtimeStore.onReconnect(() => loadProducts()))`. Usa la función de carga que ya exista en la página.
11. **Disponibilidad en vivo** (`src/pages/Availability.tsx`, de José Carlos): la misma suscripción, para que dos sesiones de Cocina o Admin queden sincronizadas.

### 5.2 Tests (Vitest, disponible desde A1)
- `src/state/realtime-toasts.test.ts`: cada fila de la tabla del punto 6, más los casos que devuelven `null`, por ejemplo un CUSTOMER en `order:created`.
- `src/state/realtime.store.test.ts`:
  - Con `vi.mock('socket.io-client')` y un socket falso (EventEmitter), `on()` recibe el sobre y el unsubscribe funciona.
  - `onReconnect` se dispara en la segunda conexión y no en la primera.
  - `connect_error('UNAUTHORIZED')` llama a `authStore.logout`.

### 5.3 Criterios de aceptación
- [ ] Ninguna pantalla necesita recargarse: pedidos del cliente, colas de Admin y Cocina, entregas del repartidor, catálogo y disponibilidad (checklist del README §7, pasos 2 a 11, incluida la bolsa de los repartidores).
- [ ] No queda ningún `setInterval` de polling.
- [ ] Hay avisos según la tabla. El indicador de conexión refleja el estado real.
- [ ] Al reconectar, el estado se recarga (paso 12 del checklist).
- [ ] Con `localStorage['debug:trace'] = '1'`, la consola muestra `[trace]` con el `correlationId` de cada evento.
- [ ] Un token vencido o inválido cierra la sesión limpiamente.
- [ ] Lint, typecheck, test y build en verde. Capturas de los avisos a 360 y 1024 px.

### 5.4 Prompt para el agente
```text
Eres el agente de implementación de Denis (Pedidos-Delivery, GEDS C3, Grupo 1).
Lee ../Plan_Implementacion_C3/00_CONTRATOS.md (secciones 8, 12.3, 12.4, 12.6, 12.7), README.md (secciones 2, 3 y 7) y
03_Denis_Tiempo_Real.md. Ejecuta SOLO el PR D3 (sección 5) en el repo FRONTEND.
Todos los eventos de pedido pasan por ordersStore.applyOrder (no mutes listas). En archivos de otros dueños
(orders.store, pages/orders, MainLayout, Navbar, Catalog, Availability) solo haces los cambios listados en el plan.
El handshake usa auth como FUNCIÓN para enviar el token vigente. Elimina todo el polling.
Al final: lint, typecheck, test, build. Sin push. Commit sin Co-Authored-By.
```

---

## 6. PR D4 — Dashboard con métricas reales y carrito en vivo (2.5 frontend, 2.6)

**Repo:** frontend · **Rama:** `feat/live-dashboard-cart` · **Hito:** H4 · **Depende de:** D3, M3 y M4 en `development`

### 6.1 Dashboard (2.5)
1. **Tipos:** `src/core/entities/order-metrics.entity.ts` con `OrderMetrics`, espejo del contrato §6.3.
2. **Servicios:**
   - `IOrderService.getMetrics(token: string): Promise<OrderMetrics>`.
   - `OrderApiService.getMetrics` hace `GET /orders/metrics` y devuelve `response.data`.
3. **`src/components/features/dashboard/DashboardMetrics.tsx`** (y su CSS, con prefijo `.metrics-*` y las clases `.grid-cards` y `.card` del catálogo):
   - Carga en `onMount`.
   - Se suscribe a `order:created`, `order:status-changed` y `order:assigned`, y recarga con un debounce de 800 ms. También recarga en `onReconnect`. Usa `onCleanup` en todo.
   - Tarjetas principales:

     | Tarjeta | Campo |
     |---|---|
     | Pedidos hoy | `ordersToday` |
     | En camino | `activeByStatus.EN_CAMINO` |
     | Clientes registrados | `customersTotal` |
     | Tiempo promedio de entrega | `avgDeliveryMinutesToday` en minutos, o "—" |

   - Fila secundaria: Confirmados, En cocina (`EN_PREPARACION`), Listos, Entregados hoy, Cancelados hoy e Ingresos hoy (`formatMoney`).
   - Muestra "Actualizado hh:mm:ss" usando `generatedAt`.
   - Estados de carga (esqueleto) y de error (`.alert--error` con un botón "Reintentar").
4. **`src/pages/Dashboard.tsx`:** borra el arreglo `metrics` fijo y su grid, y en su lugar pon `<Show when={authStore.userRole() === 'ADMIN'}><DashboardMetrics /></Show>`.
5. **Función pura de formato** `formatMetric` (minutos y dinero) en el mismo archivo o en `metrics.format.ts`, con su test.

### 6.2 Carrito (2.6)
1. **`src/core/entities/cart.entity.ts`:** `CartItem` agrega `isAvailable?: boolean`.
2. **`src/state/cart.store.ts`** (contrato §12.5):
   - `addItem(product, qty)`: si `isSoldOut(product)`, devuelve `false`.
   - `applyProductUpdate({ productId, isAvailable, stock })`: actualiza el ítem si existe (`isAvailable` y `stock`) y persiste. **No** borra el ítem ni cambia la cantidad.
   - `blockingItems = createMemo(() => items.filter(i => i.isAvailable === false || i.quantity > i.stock || i.stock <= 0))`.
   - `refreshStock()`:
     - Productos inactivos o con 404: se siguen quitando, como hoy.
     - Productos con `!isAvailable` o `stock <= 0`: se **marcan** (ya no se quitan).
     - Productos disponibles otra vez: se desmarcan.
   - Los demás comportamientos no cambian.
3. **`src/pages/Cart.tsx`:**
   - `onMount(() => { if (!cartStore.isEmpty()) void cartStore.refreshStock(); })`.
   - Si `blockingItems().length > 0`:
     - Aviso `.alert--warning`: "Algunos productos ya no están disponibles. Quítalos o ajusta la cantidad para continuar", con la lista y un botón **Quitar** por cada uno.
     - Esas filas o tarjetas se marcan (badge "Agotado" o "Solo quedan N").
     - El botón de confirmar queda **deshabilitado**.
4. **`realtime-bindings.ts`:**
   - `product:availability` → `cartStore.applyProductUpdate(data)`.
   - En `onReconnect`, además de lo de D3: si el rol es CUSTOMER y el carrito tiene ítems, `cartStore.refreshStock()`.
   - Aviso al cliente cuando un producto **de su carrito** pasa a agotado: "<nombre> se agotó".

### 6.3 Tests (Vitest)
- `src/state/cart.store.test.ts`. Mockea `@infrastructure/services` y usa un `localStorage` limpio en cada test.

  | Acción | Esperado |
  |---|---|
  | `addItem` de un producto agotado | `false` |
  | `applyProductUpdate` con `isAvailable: false` sobre un ítem del carrito | Lo marca y aparece en `blockingItems` |
  | Volver a `isAvailable: true` | Desaparece de `blockingItems` |
  | `stock` menor que la cantidad | Lo bloquea |
  | `refreshStock` con un producto agotado | Lo marca; no lo borra |

- `formatMetric`: `null` → "—", y redondeos.

### 6.4 Criterios de aceptación
- [ ] El Dashboard del Admin no tiene números fijos y se actualiza solo al crear, mover o entregar un pedido (checklist §7, pasos 3 y 8).
- [ ] Un producto agotado mientras está en el carrito muestra el aviso y bloquea el pago hasta quitarlo (paso 10).
- [ ] Un carrito guardado de una sesión anterior se valida al abrir la página.
- [ ] Lint, typecheck, test y build en verde. Capturas a 360 y 1024 px.

### 6.5 Prompt para el agente
```text
Eres el agente de implementación de Denis (Pedidos-Delivery, GEDS C3, Grupo 1).
Lee ../Plan_Implementacion_C3/00_CONTRATOS.md (secciones 5.4, 6.3, 12.5, 12.7), README.md (secciones 2, 3 y 7) y
03_Denis_Tiempo_Real.md. Ejecuta SOLO el PR D4 (sección 6) en el repo FRONTEND.
En Dashboard.tsx solo reemplazas el bloque de métricas fijas por <DashboardMetrics/>. El carrito marca (no borra) los
productos agotados y bloquea el pago mientras blockingItems no esté vacío. Usa las clases del catálogo de estilos.
Al final: lint, typecheck, test, build. Sin push. Commit sin Co-Authored-By.
```

---

## 7. Entregas a otros integrantes

| Qué | A quién | Cuándo |
|---|---|---|
| `EventPublisher` disponible y nombres de salas | Ixar (I4 y I3: documentar los eventos en Swagger) | Merge de D1 |
| `CORS_ORIGINS` y `TRUST_PROXY_HOPS` en `render.yaml` | Adonys (A8, parte 1: los configura en el dashboard de Render **antes de H3**; sin `CORS_ORIGINS` el backend no arranca en producción) | Merge de D1 |
| Eventos emitidos desde los casos de uso | Ixar (I4 agrega los logs después de tus líneas) | Merge de D2 |
| `GET /orders/metrics` | Ixar (I3 lo documenta) | Merge de D2 |
| `realtimeStore` y avisos | José Carlos (revisa D3) | Merge de D3 |

---

## 8. Preparación para tu segmento del video (06:00–09:30)
- **Antes de grabar:**
  - Sesiones de Admin y Cocina abiertas en navegadores o perfiles distintos (README §4.3).
  - El cliente se registra **en vivo** con un correo que no exista todavía.
  - Indicador "En vivo" visible en todas las sesiones.
- **Guion:**
  1. Registro del cliente con nombre, teléfono y correo reales.
  2. Pedido con 2 o 3 productos, dirección exacta y **referencias** reales; se ve "Te llamaremos al …" con su teléfono.
  3. Admin, Cocina y el repartidor disponible reciben el aviso y la tarjeta al instante, y el Dashboard suma.
  4. El **Admin** pulsa **Preparar**; el cliente ve "En preparación" sin recargar. (Cocina lo marca **Listo** en el segmento de José Carlos.)
  5. Cocina marca un producto agotado: el catálogo y el carrito del cliente reaccionan.
  6. **Resiliencia:** se desconecta la red del cliente, Cocina hace un cambio y se reconecta. El indicador pasa de "Reconectando…" a "En vivo" y el estado aparece.
- **Dominio técnico, 30 s como máximo:**
  - Backend: la línea `this.events.publish('order:status-changed', ...)` en `update-order-status.usecase.ts`, después de `updateStatus`.
  - Frontend: `realtime-bindings.ts`, donde el evento llega a `ordersStore.applyOrder`.
  - Menciona que el evento viaja con el mismo `correlationId` que la petición HTTP.
