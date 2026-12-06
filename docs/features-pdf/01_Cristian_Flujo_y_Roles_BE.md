# 01 · Cristian Rivera Romero (U20220435): Flujo del pedido y roles (backend)

| | |
|---|---|
| **Componente** | Modelo del pedido, máquina de estados, permisos por rol, aceptación del pedido por el repartidor (y reasignación del Admin), datos verídicos y disponibilidad de productos |
| **Tareas del PDF** | 1.1 a 1.9, más las nuevas **1.15** (el repartidor acepta el pedido, backend), **1.16** (datos verídicos en registro y checkout, backend) y **7.8** (documento `DEFENSA_FINAL_GRUPO_01.pdf`) |
| **Extras** | Dueño de los repos y líder del grupo: protección de ramas y secretos (C0); respaldo y salida a producción (C4); aprueba los PR `development → main`; apoya el DRP de Adonys; sube la entrega (C5) |
| **Repo** | `Pedidos-Delivery-BACKEND` |
| **PR** | C0 en H0; C1, C2 y C3 en H1–H2; C4 en H3 y H4b; C5 el domingo (sin rama) |
| **Revisa tus PR** | Denis |
| **Video** | 00:00–01:00 introducción · 03:00–06:00 roles y flujo |

Eres el **camino crítico**: Denis (D2), José Carlos (J2, J3), Ixar (I3, I4) y Adonys (A4) dependen de tus PR.
Prioriza C1 y C2, y publica en el grupo apenas cada uno entre a `development`.

---

## 1. Contratos que produces y consumes

| Produces (otros dependen de esto) | Sección de `00_CONTRATOS.md` |
|---|---|
| Enum `OrderStatus`, `ORDER_TRANSITIONS` y constantes de estados | §2 |
| Matriz de permisos y visibilidad | §3.1–§3.3 |
| Esquema Prisma y migraciones | §4 |
| `OrderRepository.updateStatus`, `saveAssignment`, `ProductRepository.setAvailability` | §5.1–§5.3 |
| `OrderDto` y `ProductDto` | §6.1–§6.2 |
| Endpoints `PATCH /orders/:id/accept`, `PATCH /orders/:id/assign`, `PATCH /products/:id/availability` y rutas de catálogo solo ADMIN | §3.5, §7 |
| `OrderRepository.acceptDelivery` (bloqueo de fila del repartidor) | §5.1–§5.2 |
| Regla de textos de relleno en el backend (`placeholder-text.util.ts`) | §2.5 |
| Mensajes de error | §7 (tabla final) |

**Consumes:** nada de otros integrantes. Todo tu trabajo puede empezar el día 1.

---

## 2. Reglas específicas para tu agente
- Capas (`docs/architecture.md`):
  - `core` no importa Prisma, Express ni tsyringe, salvo los decoradores que ya usa el repo.
  - Los casos de uso dependen de los puertos (interfaces) del core.
- Patrón para un recurso nuevo: `docs/patterns.md`. Lo usas para los casos de uso de aceptación, asignación y disponibilidad.
- Errores: solo las clases de `src/core/errors/*`, con los **mensajes exactos** del contrato §7.
- **No toques:**
  - `src/interfaces/http/docs/swagger.config.ts` (Ixar, I3). Los bloques `@openapi` de rutas nuevas puedes dejarlos mínimos; Ixar los completa.
  - Emisión de eventos (Denis, D2).
  - Logs de negocio (Ixar, I4).
- Tests:
  - Unitarios en `tests/unit/core/entities/`.
  - e2e en `tests/e2e/` con repositorios en memoria, con el patrón `container.registerInstance(...)` **antes** de `createApp()`.
- Cada migración se prueba sobre una base local que **ya tenga datos** (ver la verificación de C1).

---

## 3. PR C0 — Gobierno del repositorio (día 1, H0, sin código)

Lo haces tú porque eres el dueño de los repos `CristianRivera03/*`. Adonys te guía y documenta (su tarea 6.7).

1. En **ambos repos**, Settings → Branches → Add rule. Configura las reglas según el contrato §13:
   - `main`:
     - Require a pull request before merging, con 1 aprobación.
     - Dismiss stale approvals.
     - Require status checks to pass: el check actual (`Lint, Typecheck, Test & Build` en el backend; `Lint, Typecheck & Build` en el frontend).
     - Do not allow bypassing.
     - Sin force-push.
   - `development`: Require PR, los mismos checks y sin aprobación obligatoria.
2. En repos de una cuenta personal, los colaboradores solo tienen permiso de escritura y **no pueden editar la protección de ramas**. Por eso, cuando Adonys mezcle A1 y A3, **tú** cambias los checks requeridos con el procedimiento de `06_Adonys_CICD_Datos_Reales.md` §3, en llamada con él. Si el grupo prefiere delegarlo, la alternativa es transferir los repos a una organización de GitHub y darle a Adonys el rol Admin; no es necesario.
3. Averigua quién es dueño de las cuentas de **Render**, **Netlify** y **Supabase**, y dale acceso a Adonys. Lo necesita en A5 y A8.
4. Avisa en el grupo con una captura de la regla de `main`. Esa captura se muestra en el video (01:00–03:00).

**Criterio de aceptación:** un push directo a `main` es rechazado, y un PR sin aprobación no se puede mezclar.

---

## 4. PR C1 — Estados `CONFIRMADO` y `LISTO` (tarea 1.1)

**Rama:** `feat/order-states-confirmado-listo` · **Hito:** H1 · **Depende de:** nada

### 4.1 Objetivo
Reemplazar `PAGADO` por `CONFIRMADO`, agregar `LISTO` entre `EN_PREPARACION` y `EN_CAMINO`, y que el checkout en efectivo
quede confirmado en **una sola escritura** (contrato §2.3).

### 4.2 Cambios
1. **`prisma/schema.prisma`:** el enum `OrderStatus` exactamente como en el contrato §4.1.
2. **Migración:**
   - Corre `npx prisma migrate dev --create-only --name rename_pagado_to_confirmado_add_listo`.
   - **Reemplaza todo** el SQL generado por el del contrato §4.2. Prisma intentaría recrear el tipo y fallaría con las filas en `PAGADO`.
   - Agrega un comentario en español arriba del SQL que explique el renombre, igual que en la migración `20261016000000_*`.
3. **`src/core/entities/order.entity.ts`:**
   - `OrderStatus` actualizado.
   - `ORDER_TRANSITIONS` **exportado** con la tabla del contrato §2.2 (sin el requisito de repartidor, que entra en C2).
   - Exporta `KITCHEN_STATUSES`, `ASSIGNABLE_STATUSES`, `CUSTOMER_CANCELLABLE_STATUSES` y `ACTIVE_STATUSES`.
4. **`src/application/usecases/order/create-order.usecase.ts`:**
   - `CASH`:
     ```ts
     const order = Order.create({...});
     if (input.paymentMethod === 'CASH') {
       order.transitionTo('CONFIRMADO');               // una sola escritura
       return this.orderRepository.createWithStockDeduction(order);
     }
     ```
   - `CARD`: se mantiene el flujo actual (`createWithStockDeduction` → `charge` → `transitionTo('CONFIRMADO')` → `update`). La reversión del rechazo llega en C3.
   - Corrige el comentario del archivo.
5. **`src/application/usecases/order/update-order-status.usecase.ts`:** en `assertCanTransition`, `case 'EN_PREPARACION': case 'LISTO':` → `RESTAURANT`. La matriz completa llega en C2.
6. **`src/interfaces/http/validators/order.validator.ts`:**
   - `listOrdersQuerySchema.status`: enum con los 7 valores del §2.1.
   - `updateOrderStatusSchema.body.status`: `['EN_PREPARACION','LISTO','EN_CAMINO','ENTREGADO','CANCELADO']`.
7. **Repositorio en memoria:** no cambia en C1. Comprueba que `createWithStockDeduction` guarda el estado de la entidad tal como llega, es decir `CONFIRMADO`.
8. **`tests/e2e/order.e2e.test.ts`:**
   - Cambia todo `PAGADO` por `CONFIRMADO`.
   - El test "rechaza intentar setear PAGADO manualmente" pasa a usar `CONFIRMADO` y espera 400.
   - Los flujos que iban `EN_PREPARACION → EN_CAMINO` ahora pasan por `LISTO`: Cocina `EN_PREPARACION → LISTO` y luego el repartidor `LISTO → EN_CAMINO`.
   - Agrega:
     - "RESTAURANT puede mover EN_PREPARACION -> LISTO (200)".
     - "EN_PREPARACION -> EN_CAMINO es inválido (400)", con token ADMIN.
     - "CARD queda CONFIRMADO".
9. **Nuevo `tests/unit/core/entities/order.entity.test.ts`:**
   - Test **por tabla** que recorre los 7×7 pares de estados y verifica cuáles permite `ORDER_TRANSITIONS`.
   - `ENTREGADO` con `CASH` asigna `cashCollectedAt`; con `CARD`, no.
10. **`docs/order-module/README.md`:**
    - Diagrama mermaid de estados y tabla de transiciones nuevos.
    - Corrige la sección de limitaciones: ya hay control de concurrencia con UPDATE condicional y CHECK; Swagger está en `/api/docs`.

### 4.3 Criterios de aceptación
- [ ] `grep -rn "PAGADO" src tests prisma/schema.prisma` no devuelve nada; solo puede quedar en migraciones anteriores.
- [ ] La migración aplicada sobre una base con pedidos en `PAGADO` los deja en `CONFIRMADO`, sin perder filas.
- [ ] `npx prisma migrate dev`, ejecutado después de aplicarla, responde que está en sincronía (sin migraciones nuevas).
- [ ] Un checkout `CASH` devuelve 201 con `status: 'CONFIRMADO'` y hace **una sola** escritura de pedido.
- [ ] Cocina puede hacer `CONFIRMADO → EN_PREPARACION → LISTO`. `EN_PREPARACION → EN_CAMINO` responde 400.
- [ ] Lint, typecheck y `npm run test` en verde.

### 4.4 Verificación
```bash
npm run lint && npm run typecheck && npm run test
```
Prueba de la migración con datos reales locales:
1. `git stash` o cambia a `development`.
2. `npx prisma migrate dev`.
3. `npm run dev`. Haz un checkout desde el frontend o con curl: queda en `PAGADO`.
4. Vuelve a tu rama y corre `npx prisma migrate dev`.
5. Revisa con Prisma Studio o psql: `SELECT status, count(*) FROM orders GROUP BY status;` muestra `CONFIRMADO`.

### 4.5 Prompt para el agente
```text
Eres el agente de implementación de Cristian (Pedidos-Delivery, GEDS C3, Grupo 1).
Lee completos ../Plan_Implementacion_C3/00_CONTRATOS.md (secciones 2, 3.1, 4, 7), ../Plan_Implementacion_C3/README.md
(secciones 2 y 3) y ../Plan_Implementacion_C3/01_Cristian_Flujo_y_Roles_BE.md.
Ejecuta SOLO el PR C1 (sección 4). La migración debe ser SQL escrito a mano con RENAME VALUE / ADD VALUE: no aceptes
el SQL que genere Prisma. Si algo del código real no coincide con el plan, detente y explícame antes de seguir.
No toques swagger.config.ts. Al final corre lint, typecheck y test, muéstrame el resumen y propón el commit
(Conventional Commits en inglés, sin Co-Authored-By). No hagas push.
```

---

## 5. PR C2 — Aceptación del repartidor, visibilidad, permisos, datos del cliente, datos verídicos y devolución de stock (1.2, 1.3, 1.4, 1.5, 1.9, 1.15, 1.16)

**Rama:** `feat/order-delivery-assignment` · **Hito:** H2 · **Depende de:** C1 en `development`

### 5.1 Objetivo
- Un repartidor **disponible acepta** un pedido de la bolsa (contrato §2.2 y §3.5). El Admin solo **reasigna** como respaldo.
- Cada rol ve solo lo que le corresponde.
- Los permisos de transición siguen la matriz.
- El pedido viaja con el nombre y teléfono del cliente y del repartidor.
- Toda escritura de estado es condicional y, al cancelar, devuelve el stock en la misma transacción.
- El checkout exige referencias, y registro, alta de usuarios y checkout rechazan textos de relleno (contrato §2.3 y §2.5).

### 5.2 Cambios por capa

**Prisma:**
- `schema.prisma`: `deliveryUserId`, `deliveryUser`, `deliveredAt`, `deliveryAcceptedAt`, `deliveryReferences` y las relaciones nombradas `OrderCustomer` y `OrderDelivery`, más el índice (contrato §4.1).
- Migración: `npx prisma migrate dev --name add_order_delivery_assignment`. Revisa que el SQL solo agregue columnas (`delivery_user_id`, `delivered_at`, `delivery_accepted_at`, `delivery_references`), la FK y el índice. `delivery_references` es nullable porque los pedidos viejos no la tienen; la obligatoriedad la pone el validador.

**Core:**
- `order.entity.ts`:
  - `OrderProps` agrega `deliveryUserId: Uuid | null`, `deliveredAt: Date | null`, `deliveryAcceptedAt: Date | null`, `deliveryReferences: string | null`, `customer?: OrderParty | null` y `deliveryUser?: OrderParty | null`. Exporta `OrderParty`.
  - `Order.create()` recibe `deliveryReferences` e inicializa `deliveryUserId`, `deliveredAt` y `deliveryAcceptedAt` en `null`.
  - Exporta `DELIVERY_POOL_STATUSES` (contrato §2.2) y el método `isInDeliveryPool(): boolean`.
  - `acceptDelivery(userId: Uuid): void`: reglas y errores del contrato §2.4; asigna el id, `_deliveryAcceptedAt` y `_updatedAt`. Lo usa el repositorio en memoria; el de Prisma aplica la misma regla con su `updateMany` condicional.
  - `assignDelivery(userId: Uuid): void`: valida `ASSIGNABLE_STATUSES` (si no, `ValidationError` con el mensaje del contrato), asigna el id, `_deliveryAcceptedAt` y `_updatedAt`.
  - `transitionTo`:
    - `EN_CAMINO` exige `_deliveryUserId` (`ValidationError('Asigna un repartidor antes de enviar el pedido')`).
    - `ENTREGADO` asigna `_deliveredAt`, además de la lógica actual de `cashCollectedAt`.
  - Getters: `getDeliveryUserId()`, `getDeliveredAt()`, `getDeliveryAcceptedAt()`, `getDeliveryReferences()`, `getCustomer()` y `getDeliveryUser()`. Los dos últimos devuelven `null` si no se cargaron.
- `order.repository.ts`: la interfaz exacta del contrato §5.1. `update()` **se elimina**.

**Infraestructura:**
- `order.prisma.mapper.ts`:
  - `PrismaOrderWithItems` pasa a incluir `user` y `deliveryUser` (con `select`).
  - `toDomain` mapea `customer`, `deliveryUser`, `deliveryUserId`, `deliveredAt`, `deliveryAcceptedAt` y `deliveryReferences`.
  - `toCreateData` agrega `deliveryReferences`.
  - `toUpdateData` se reemplaza por `toStatusUpdateData(order)`, que devuelve `{ status, cashCollectedAt, deliveredAt, updatedAt }`.
- `order.prisma.repository.ts`:
  - `ORDER_INCLUDE` (contrato §5.2) en `findById`, `findPaginated`, `createWithStockDeduction` y en las relecturas.
  - `findPaginated`: agrega `deliveryUserId` al `where`. Si llega `deliveryScope` (contrato §5.1), `where.OR = [{ deliveryUserId: deliveryScope }, { deliveryUserId: null, status: { in: DELIVERY_POOL_STATUSES } }]`. Si llega `statuses`, `status: { in: statuses }`; si llega `status`, `status`. Cuando llegan ambos, el caso de uso ya los resolvió antes.
  - `updateStatus(order, expectedStatus)`: el algoritmo exacto del contrato §5.2, en este orden: `updateMany` condicional → si cancela, `increment` del stock → `findUniqueOrThrow`.
  - `saveAssignment(order)`: según el §5.2, incluida la comprobación de repartidor ocupado.
  - `acceptDelivery(orderId, deliveryUserId)`: el algoritmo exacto del §5.2 (bloqueo `SELECT ... FOR UPDATE` de la fila del repartidor → conteo de activos → `updateMany` condicional → relectura). **Sin** índices parciales en `schema.prisma`.
- `order.in-memory.repository.ts`:
  - Constructor `(productRepository: ProductInMemoryRepository, userRepository?: UserInMemoryRepository)`.
  - Implementa `updateStatus`, `saveAssignment` y `acceptDelivery` con la **misma semántica** (bolsa, repartidor ocupado y mensajes): compara el estado guardado, devuelve el stock con `product.adjustStock(+qty)` y `productRepository.update`, y responde 409 si el estado no coincide.
  - Al devolver un pedido, completa `customer` y `deliveryUser` con `userRepository.findById` si existe.

**Aplicación:**
- `dto/order.dto.ts` y `mappers/order.mapper.ts`: los campos nuevos del contrato §6.1. Las fechas con `toElSalvadorIsoString`; `null` si no hay.
- `list-orders.usecase.ts`:
  ```ts
  switch (requester.role) {
    case 'CUSTOMER':   scoped.userId = requester.id; break;
    case 'DELIVERY':   scoped.deliveryScope = requester.id; delete scoped.userId; break;   // los suyos + la bolsa
    case 'RESTAURANT':
      delete scoped.userId;
      if (scoped.status && !KITCHEN_STATUSES.includes(scoped.status))
        return { items: [], total: 0, page: scoped.page ?? 1, limit: scoped.limit ?? 10 };
      if (!scoped.status) scoped.statuses = [...KITCHEN_STATUSES];
      break;
    case 'ADMIN': break;
  }
  ```
- `get-order.usecase.ts`: reglas de detalle del contrato §3.2 (el repartidor ve sus pedidos y los de la bolsa). Mensajes: `'No tienes acceso a este pedido'` para CUSTOMER y RESTAURANT; `'Este pedido no está asignado a ti'` para DELIVERY.
- `update-order-status.usecase.ts`:
  1. Matriz completa del contrato §3.1, con la validación de rol **antes** de `transitionTo`.
  2. `const previous = order.getStatus();`
  3. `order.transitionTo(target);`
  4. `return this.orderRepository.updateStatus(order, previous);`
- **Nuevo** `assign-order-delivery.usecase.ts`:
  ```ts
  @injectable()
  export class AssignOrderDeliveryUseCase {
    constructor(
      @inject(REPOSITORY_SYMBOLS.OrderRepository) private readonly orderRepository: OrderRepository,
      @inject(REPOSITORY_SYMBOLS.UserRepository) private readonly userRepository: UserRepository,
    ) {}
    async execute(orderId: string, deliveryUserId: string): Promise<Order> {
      const order = await this.orderRepository.findById(orderId);
      if (!order) throw new NotFoundError('Pedido', orderId);
      const driver = await this.userRepository.findById(deliveryUserId);
      if (!driver) throw new NotFoundError('Repartidor', deliveryUserId);
      if (driver.getRole() !== 'DELIVERY' || !driver.isActive())
        throw new ValidationError('El usuario no es un repartidor activo');
      order.assignDelivery(new Uuid(deliveryUserId));
      return this.orderRepository.saveAssignment(order);
    }
  }
  ```
  Denis agregará aquí la emisión de `order:assigned`; para eso, guarda `const previousDeliveryUserId = order.getDeliveryUserId()?.getValue() ?? null;` **antes** de `assignDelivery`. Deja esa variable aunque todavía no se use (con prefijo `_` si el lint se queja).
  `saveAssignment` debe rechazar a un repartidor ocupado (409 `El repartidor ya tiene un pedido en curso`); el Admin solo lo usa para reasignar.
- **Nuevo** `accept-order-delivery.usecase.ts` (`AcceptOrderDeliveryUseCase`):
  ```ts
  async execute(orderId: string, requester: { id: string; role: Role }): Promise<Order> {
    if (requester.role !== 'DELIVERY') throw new ForbiddenError('Solo los repartidores pueden aceptar pedidos');
    const driver = await this.userRepository.findById(requester.id);
    if (!driver || !driver.isActive()) throw new ForbiddenError('Solo los repartidores pueden aceptar pedidos');
    const before = await this.orderRepository.findById(orderId);
    if (!before) throw new NotFoundError('Pedido', orderId);
    const fromStatus = before.getStatus();   // para el log order.accepted de Ixar
    return this.orderRepository.acceptDelivery(orderId, requester.id);   // 404 / 400 / 409 según §3.5
  }
  ```
  Denis agrega la emisión de `order:assigned` con `acceptedBy: 'DELIVERY'` y `previousDeliveryUserId: null`; Ixar, los logs `order.accepted` y `order.accept_rejected`.
- `create-order.usecase.ts`:
  - recibe `deliveryReferences` y lo pasa a `Order.create`;
  - la rama `CARD` usa `updateStatus(persisted, 'CREADO')` en vez de `update`.
- **Nuevo** `src/application/utils/placeholder-text.util.ts`: `isPlaceholderText` e `isPlaceholderPhone` con las reglas **exactas** del contrato §2.5, más `placeholderMessage(campo)` que devuelve el mensaje del contrato.

**Interfaces:**
- `validators/order.validator.ts`:
  - `createOrderSchema`: agrega `deliveryReferences: z.string().trim().min(5).max(255)`. `deliveryAddress` y `deliveryReferences` llevan `.refine(v => !isPlaceholderText(v), { message: placeholderMessage('dirección') })` (y `'referencias'`).
  - `acceptOrderDeliverySchema = z.object({ params: z.object({ id: z.string().uuid() }) })`.
  - `assignOrderDeliverySchema = z.object({ params: z.object({ id: z.string().uuid() }), body: z.object({ deliveryUserId: z.string().uuid() }) })` y su tipo `AssignOrderDeliveryInput`.
- `validators/auth.validator.ts` (registro) y `validators/user.validator.ts` (`POST /users`): `name` con `isPlaceholderText` (`'nombre'`) y `phone` con `isPlaceholderPhone` (`'teléfono'`). No toques las reglas de longitud o formato que ya existen.
- `controllers/order.controller.ts`: métodos `accept(req, res)` y `assign(req, res)` → `sendSuccess(req, res, OrderMapper.toDto(order), 200)`.
- `routes/order.routes.ts`:
  - `router.patch('/:id/accept', authGuard, authorize('DELIVERY'), validateAll(acceptOrderDeliverySchema), (req, res, next) => controller.accept(req, res).catch(next))`.
  - `router.patch('/:id/assign', authGuard, authorize('ADMIN'), validateAll(assignOrderDeliverySchema), (req, res, next) => controller.assign(req, res).catch(next))`.
  - Orden: después de `PATCH /:id/status`, primero `accept` y luego `assign` (contrato §7).
  - Nota: `authorize('DELIVERY')` ya responde 403 a otros roles; el caso de uso repite la guarda con el mensaje del contrato por si se llama desde otro sitio.
  - Deja un bloque `@openapi` mínimo con summary, tags y responses; Ixar lo completa en I3.
- DI: `USE_CASE_SYMBOLS.AcceptOrderDeliveryUseCase` y `USE_CASE_SYMBOLS.AssignOrderDeliveryUseCase` en `symbols.ts` y su registro en `container.ts`, con la misma guarda `isRegistered`.

### 5.3 Tests

**`tests/e2e/order.e2e.test.ts`:**
- Setup:
  - `UserInMemoryRepository` en una variable `userRepo`, registrada **y** pasada a `new OrderInMemoryRepository(productRepo, userRepo)`.
  - En `beforeEach`, `userRepo.clear()`.
- Helpers nuevos:
  - `createDriver(name)`: `POST /users` con el token admin y `role: 'DELIVERY'`. Devuelve `{ id, token: tokenService.sign({ sub: id, email, role: 'DELIVERY' }) }`.
  - `registerCustomer()`: `POST /auth/register`. Devuelve `{ id, token }` desde la respuesta.
  - `advanceTo(orderId, status, driver?)`: lleva el pedido al estado pedido con los tokens correctos (ADMIN pasa a preparación, Cocina a `LISTO` y el repartidor acepta con `PATCH /accept` antes de `EN_CAMINO`).
- Actualiza los tests existentes:
  - "ADMIN, DELIVERY y RESTAURANT pueden ver cualquier orden" se divide en uno por rol según el §3.2.
  - Los flujos a `EN_CAMINO` ahora pasan por `PATCH /accept` del repartidor.
  - Todos los checkouts mandan `deliveryReferences`, y los datos de prueba de los tests son **realistas** ("María López", "70123456", "Col. Escalón, calle 3 #45"), porque la regla §2.5 rechaza "test".
  - "no se puede cancelar después de EN_CAMINO" pasa a: ADMIN responde 400; el CUSTOMER dueño, 403.

Casos nuevos (mínimo):

| Grupo | Caso | Esperado |
|---|---|---|
| Aceptación (1.15) | Repartidor disponible acepta un pedido `CONFIRMADO` | 200; `deliveryUserId` = él, `deliveryAcceptedAt` no nulo, `deliveryUser.name/phone` presentes |
| | Otro repartidor acepta el mismo pedido | 409 `Otro repartidor ya tomó este pedido` |
| | Repartidor con un pedido activo acepta otro | 409 `Ya tienes un pedido en curso; entrégalo antes de aceptar otro` |
| | El mismo repartidor, después de `ENTREGADO`, acepta otro | 200 (vuelve a estar disponible) |
| | Aceptar un pedido `EN_CAMINO`, `ENTREGADO` o `CANCELADO` | 400 `Este pedido ya no está disponible para repartidores` (o 409 si ya tiene repartidor) |
| | CUSTOMER, RESTAURANT o ADMIN llaman a `/accept` | 403 |
| | Pedido inexistente | 404 |
| | Repartidor que aceptó en `CONFIRMADO` intenta `EN_CAMINO` antes de `LISTO` | 400 (transición inválida) |
| Bolsa | `GET /orders` como repartidor disponible | Sus pedidos más los que no tienen repartidor en `CONFIRMADO`, `EN_PREPARACION` o `LISTO`; nunca los de otro repartidor |
| | `GET /orders/:id` de un pedido en la bolsa, como repartidor | 200 |
| Reasignación (respaldo) | ADMIN asigna a un repartidor válido y libre | 200; `deliveryUserId` y `deliveryUser.name/phone` presentes |
| | ADMIN asigna a un repartidor ocupado | 409 `El repartidor ya tiene un pedido en curso` |
| | Asignar a un CUSTOMER | 400 `El usuario no es un repartidor activo` |
| | Repartidor inexistente | 404 |
| | Pedido inexistente | 404 |
| | Asignar en `EN_CAMINO` | 400 |
| | No-ADMIN asigna | 403 (CUSTOMER, DELIVERY, RESTAURANT) |
| | Reasignar en `LISTO` | 200 con el nuevo id |
| Invariante | ADMIN mueve a `EN_CAMINO` sin repartidor | 400 `Asigna un repartidor antes de enviar el pedido` |
| Visibilidad | `GET /orders` como repartidor A | Los de A y los de la bolsa; ninguno asignado a B |
| | `GET /orders/:id` de un pedido asignado a B, como repartidor A | 403 `Este pedido no está asignado a ti` |
| | `GET /orders` como Cocina | Solo `CONFIRMADO`, `EN_PREPARACION` y `LISTO` |
| | `GET /orders?status=ENTREGADO` como Cocina | Lista vacía |
| | `GET /orders/:id` de un pedido `EN_CAMINO`, como Cocina | 403 |
| Permisos | Repartidor no asignado mueve a `EN_CAMINO` | 403 |
| | Repartidor asignado: `LISTO → EN_CAMINO → ENTREGADO` | 200; `deliveredAt` y `cashCollectedAt` (CASH) no nulos |
| | Cliente dueño cancela en `CONFIRMADO` | 200 |
| | Cliente dueño cancela en `EN_PREPARACION` | 403 `Solo puedes cancelar tu pedido mientras está confirmado` |
| | ADMIN cancela en `LISTO` | 200 |
| | Cocina o repartidor cancelan | 403 |
| Datos del cliente (1.5) | Checkout con un cliente registrado y `GET` como ADMIN | `customer.name`, `customer.phone` y `deliveryReferences` correctos |
| Datos verídicos (1.16) | Checkout sin `deliveryReferences` | 400 |
| | Checkout con dirección `"test"` o referencias `"asdf asdf"` | 400 `Ingresa datos reales: el campo 'dirección' parece un texto de prueba` (o `'referencias'`) |
| | Registro con nombre `"Test User"` o teléfono `"00000000"` | 400 con `'nombre'` o `'teléfono'` |
| | `POST /users` (ADMIN) con nombre `"asdf"` | 400 con `'nombre'` |
| | Checkout real (`"Col. Escalón, calle 3 #45"`, `"Portón negro frente a la tienda"`) | 201 con `deliveryReferences` en la respuesta |
| Stock (1.9) | Stock 10, pedido de 2, cancelar | El stock vuelve a 10 |
| | ADMIN cancela dos veces | Segundo intento 400 por transición inválida (`CANCELADO → CANCELADO`); el stock sigue en 10, no en 12 |
| Conflicto (409) | En el repositorio en memoria, `updateStatus(order, 'LISTO')` sobre un pedido `CONFIRMADO` | `ConflictError` |

**`tests/unit/core/entities/order.entity.test.ts`:**
- `acceptDelivery`: permitido en la bolsa; `ConflictError` si ya tiene repartidor; `ValidationError` fuera de `DELIVERY_POOL_STATUSES`; asigna `deliveryAcceptedAt`.
- `assignDelivery` en cada estado (permitido o rechazado).
- `EN_CAMINO` sin repartidor lanza error.
- `ENTREGADO` asigna `deliveredAt`.

**`tests/unit/application/utils/placeholder-text.util.test.ts` (nuevo):** cada fila de la tabla del contrato §2.5 y casos reales que deben pasar ("María José López", "Barrio El Centro, 2a calle oriente #12", "Frente a la iglesia", "70123456").

La prueba de concurrencia real de `/accept` (dos repartidores a la vez contra Postgres) la escribe Adonys en A4; tú dejas el algoritmo listo.

### 5.4 Criterios de aceptación
- [ ] Todas las reglas del contrato §3.1 y §3.2 tienen al menos un test e2e.
- [ ] `updateStatus`, `saveAssignment` y `acceptDelivery` son condicionales en Prisma y en memoria. Ningún caso de uso llama a un `update` genérico de pedido.
- [ ] Cancelar devuelve el stock en la **misma** transacción que el cambio de estado.
- [ ] `OrderDto` incluye `customer`, `deliveryUserId`, `deliveryUser`, `deliveredAt`, `deliveryAcceptedAt` y `deliveryReferences` en **todas** las respuestas de pedido, incluido el checkout.
- [ ] `PATCH /orders/:id/accept` y `PATCH /orders/:id/assign` responden según el contrato §3.5 y §7, incluidos los dos 409.
- [ ] Registro, `POST /users` y checkout rechazan textos de relleno con el mensaje exacto del §2.5.
- [ ] La migración 2 solo agrega columnas, FK e índice. `npx prisma migrate dev` queda en sincronía.
- [ ] Lint, typecheck y tests en verde.

### 5.5 Prueba manual con la base local (real, sin mocks)
1. `npm run dev`.
2. Crea dos repartidores y un cliente.
3. Con curl:
   - checkout;
   - `PATCH /status EN_PREPARACION` (token de ADMIN) y `LISTO` (token de Cocina);
   - `PATCH /accept` con los dos repartidores **a la vez** (dos curl en paralelo terminados en `&` y luego `wait`): uno 200 y el otro 409;
   - `PATCH /status EN_CAMINO` con el repartidor que perdió (403) y con el que aceptó (200);
   - un checkout con `"deliveryAddress": "test"` → 400.
4. Cancela otro pedido y revisa en psql que el stock volvió: `SELECT name, stock FROM products;`.

### 5.6 Prompt para el agente
```text
Eres el agente de implementación de Cristian (Pedidos-Delivery, GEDS C3, Grupo 1).
Lee completos ../Plan_Implementacion_C3/00_CONTRATOS.md (secciones 2 a 7), README.md (secciones 2 y 3) y
01_Cristian_Flujo_y_Roles_BE.md. Ejecuta SOLO el PR C2 (sección 5).
Puntos críticos: (0) la aceptación del repartidor (contrato 3.5 y 5.2) usa el bloqueo FOR UPDATE de la fila del repartidor
más un updateMany condicional, sin índices parciales; (1) updateStatus y saveAssignment deben ser condicionales (updateMany con el estado esperado) y la
devolución de stock al cancelar va en la MISMA transacción, después del updateMany; (2) el repositorio en memoria debe
tener la misma semántica; (3) las reglas de visibilidad y permisos son exactamente las del contrato 3.1 y 3.2;
(4) elimina update() del puerto y de sus implementaciones; (5) placeholder-text.util con las reglas exactas del contrato 2.5
en registro, POST /users y checkout, y deliveryReferences obligatorio. Usa los mensajes de error exactos del contrato.
Antes de escribir los tests, muéstrame la lista de casos que vas a cubrir. Al final corre lint, typecheck y test.
No hagas push. Commit sugerido sin Co-Authored-By.
```

---

## 6. PR C3 — Catálogo solo ADMIN, "Agotado" y rechazo de tarjeta (1.6, 1.7, 1.8)

**Rama:** `feat/product-availability-admin-catalog` · **Hito:** H2 · **Depende de:** C2 en `development`

### 6.1 Cambios

**1.6, rutas:**
- `src/interfaces/http/routes/product.routes.ts` y `category.routes.ts`: `authorize('ADMIN', 'RESTAURANT')` pasa a `authorize('ADMIN')` en POST, PATCH y DELETE (3 en cada archivo).
- Actualiza la descripción `@openapi` de esos endpoints ("solo ADMIN").

**1.7, `isAvailable`:**
- `schema.prisma`: `Product.isAvailable`. Migración `add_product_is_available` (contrato §4.3).
- `product.entity.ts`:
  - Prop `isAvailable: boolean`; `create()` lo inicializa en `true`.
  - Getter `isAvailable(): boolean` y método `setAvailability(value: boolean)`, que actualiza `updatedAt`.
- `product.prisma.mapper.ts`:
  - `toDomain` y `toCreateData` incluyen `isAvailable`.
  - **`toUpdateData` NO incluye `isAvailable`**. Así, el update general del Admin nunca pisa un cambio de disponibilidad hecho por Cocina al mismo tiempo; solo lo escribe `setAvailability`.
- `product.repository.ts`: `setAvailability(id, isAvailable): Promise<Product | null>` (contrato §5.3). Implementación en Prisma y en memoria.
- `mappers/product.mapper.ts`: `ProductDto.isAvailable`.
- **Nuevo** `src/application/usecases/product/update-product-availability.usecase.ts`:
  - `execute(id: string, isAvailable: boolean): Promise<Product>`.
  - Llama a `setAvailability`; si devuelve `null`, `NotFoundError('Producto', id)`.
- `validators/product.validator.ts`: `updateProductAvailabilitySchema = { params: { id: uuid }, body: { isAvailable: z.boolean() } }`.
- `controllers/product.controller.ts`: `updateAvailability(req, res)` → 200 `ProductDto`.
- `routes/product.routes.ts`: `router.patch('/:id/availability', authGuard, authorize('ADMIN', 'RESTAURANT'), validateAll(updateProductAvailabilitySchema), ...)`. Va **antes** de `PATCH /:id`, por claridad.
- DI: `USE_CASE_SYMBOLS.UpdateProductAvailabilityUseCase`.
- Checkout:
  - Prevalidación en `create-order.usecase.ts`: `if (!product.isAvailable()) throw new ConflictError(\`El producto '${product.getName()}' está agotado\`)`.
  - Validación vinculante en `order.prisma.repository.ts` → `createWithStockDeduction`: agrega `isAvailable: true` al `where`. Cuando `count === 0` y el producto existe con `!isAvailable`, lanza el mismo `ConflictError`.
  - En memoria: lo mismo.

**1.8, rechazo de tarjeta** (`create-order.usecase.ts`, rama `CARD`):
```ts
const persisted = await this.orderRepository.createWithStockDeduction(order);   // CREADO
const result = await this.paymentService.charge(persisted.getTotal());
if (!result.success) {
  persisted.transitionTo('CANCELADO');
  await this.orderRepository.updateStatus(persisted, 'CREADO');   // devuelve el stock (contrato §5.2)
  throw new ValidationError('Pago con tarjeta rechazado');
}
persisted.transitionTo('CONFIRMADO');
return this.orderRepository.updateStatus(persisted, 'CREADO');
```
Si `charge` **lanza** una excepción, por ejemplo por red, se aplica la misma reversión: `try/catch` y relanzar.

### 6.2 Tests

**`tests/e2e/catalog.e2e.test.ts`:**
- Los tests "RESTAURANT puede crear una categoría / un producto (201)" pasan a "RESTAURANT **no** puede… (403)".
- Agrega los casos 403 para PATCH y DELETE de RESTAURANT.

**Nuevo `tests/e2e/product-availability.e2e.test.ts`:**

| Caso | Esperado |
|---|---|
| ADMIN y RESTAURANT marcan agotado | 200 con `isAvailable: false` |
| El stock no cambia al marcar agotado | Mismo stock |
| CUSTOMER o DELIVERY | 403 |
| Sin token | 401 |
| Body sin booleano | 400 |
| Producto inexistente | 404 |
| `GET /products/:id` | Refleja `isAvailable` |
| Checkout de un producto agotado | 409 `El producto 'X' está agotado`; el stock no cambia |
| Volver a marcar disponible y repetir el checkout | 201 |

**Nuevo `tests/e2e/order-payment.e2e.test.ts`:**
- Antes de `createApp()`, registra `container.registerInstance(SERVICE_SYMBOLS.PaymentService, { charge: async () => ({ success: false, transactionId: '' }) })`.
- Checkout `CARD` → 400 `Pago con tarjeta rechazado`.
- El stock del producto queda igual que antes.
- `GET /orders` como ADMIN muestra el pedido `CANCELADO`.

**Unitario** en `tests/unit/core/entities/product.entity.test.ts` (ya existe): `setAvailability`, y que `create` empieza con `isAvailable === true`.

### 6.3 Criterios de aceptación
- [ ] RESTAURANT recibe 403 en todo POST, PATCH y DELETE de productos y categorías. ADMIN sigue funcionando.
- [ ] `PATCH /products/:id/availability` cumple el contrato §7. **No modifica el stock**, y un update general no modifica `is_available`.
- [ ] El checkout rechaza productos agotados con 409 tanto en la prevalidación como dentro de la transacción.
- [ ] Un pago con tarjeta rechazado deja el pedido `CANCELADO` y el stock como estaba.
- [ ] Lint, typecheck y tests en verde. `npx prisma migrate dev` queda en sincronía.

### 6.4 Prompt para el agente
```text
Eres el agente de implementación de Cristian (Pedidos-Delivery, GEDS C3, Grupo 1).
Lee ../Plan_Implementacion_C3/00_CONTRATOS.md (secciones 2.3, 3.3, 4, 5.3, 6.2, 7), README.md (secciones 2 y 3) y
01_Cristian_Flujo_y_Roles_BE.md. Ejecuta SOLO el PR C3 (sección 6).
Críticos: setAvailability escribe SOLO is_available y toUpdateData NO debe incluir isAvailable; el checkout rechaza
agotados en la prevalidación Y dentro del updateMany condicional; el rechazo de tarjeta revierte con
updateStatus(order, 'CREADO') hacia CANCELADO (que devuelve el stock) y también si charge lanza una excepción.
Al final: lint, typecheck, test. Sin push. Commit sin Co-Authored-By.
```

---

## 7. PR C4 — Salida a producción y revisión (H3 y H4b, sin rama)

1. **Respaldo antes de H3** (con Adonys). Necesitas la `DIRECT_URL` de Supabase; **no la pegues en el chat del agente ni en el grupo**.
   ```bash
   docker run --rm -v "$PWD:/backup" postgres:<MAYOR> pg_dump "<DIRECT_URL>" -Fc -f /backup/pre_H3.dump
   ```
   - `<MAYOR>` es la versión mayor del servidor (`SHOW server_version;` en el SQL Editor de Supabase): `pg_dump` falla si es más viejo que el servidor.
   - Si la conexión directa falla por IPv6, usa la cadena "Session pooler" del panel *Connect* de Supabase.
   - Guarda `pre_H3.dump` fuera de los repos, en una carpeta privada.
   - Comprueba que se puede leer con `pg_restore -l pre_H3.dump | head`.
2. **Integración 1 (H3):**
   - Revisa y aprueba el PR `development → main` del backend y luego el del frontend, el mismo día.
   - Después del deploy, revisa en los logs de build de Render que `prisma migrate deploy` aplicó las 3 migraciones.
   - En Supabase, `SELECT status, count(*) FROM orders GROUP BY status;` ya no muestra `PAGADO`.
3. **Humo en producción:** login con los cuatro roles y un pedido completo hasta `ENTREGADO`.
4. **H4b:** aprueba los PR a `main` solo si el checklist E2E del README §7 pasó en local, y revisa el job `deploy`.
5. **Revisión de PR a `development` de Denis:** revisa contra el contrato §8 (eventos, audiencia, emisión solo después de la escritura en base de datos).

6. **Auditoría y DRP (con Adonys, A9):** el día de la grabación ejecutas con él las consultas de auditoría de `docs/DRP.md` en el SQL Editor de Supabase (solo lectura) y revisas que el último pedido de la demo muestre estado, repartidor y marcas de tiempo.

---

## 7b. C5 — Documento de entrega (7.8) · domingo 6, sin rama
Lo sube el **líder del equipo** (tú) a la plataforma antes del **domingo 6 de diciembre a las 23:59**.
1. Nombre exacto del archivo: **`DEFENSA_FINAL_GRUPO_01.pdf`**.
2. Contenido mínimo (lo que pide el docente):
   - enlace directo al video de la defensa. Debe abrir sin pedir permisos: pruébalo en una ventana de incógnito;
   - enlace al repositorio oficial en GitHub, rama `main` (backend y frontend);
   - integrantes oficiales del equipo, con carné.
3. Opcional, si el grupo lo decide: URLs de producción (frontend, backend y Swagger) y la tabla de tiempos del video por integrante.
4. Antes de subirlo: abre cada enlace **desde el PDF** y confirma que funciona; revisa que `main` tenga el último merge.
5. Avisa en el grupo con la captura de la entrega.

---

## 8. Entregas a otros integrantes

| Qué | A quién | Cuándo |
|---|---|---|
| Aviso "C1 en development" con la lista final de estados | Todos | Al hacer merge de C1 |
| Aviso "C2 en development": `/accept` y `/assign`, bolsa de repartidores, `OrderDto` nuevo, `deliveryReferences` obligatorio y regla de relleno | Denis, José Carlos, Meybeline, Ixar, Adonys | Al hacer merge de C2 |
| Aviso "C3 en development": disponibilidad y catálogo solo ADMIN | Denis, José Carlos, Ixar, Adonys | Al hacer merge de C3 |
| Variable `previousDeliveryUserId` lista en `AssignOrderDeliveryUseCase` y `AcceptOrderDeliveryUseCase` creado | Denis, Ixar | C2 |
| Revisión de `docs/DRP.md` y acompañamiento al simulacro de restauración | Adonys | Viernes 4 (A9) |
| `DEFENSA_FINAL_GRUPO_01.pdf` subido | Docente | Domingo 6 antes de las 23:59 |
| Respaldo de producción listo | Adonys | Antes de H3 |

---

## 9. Preparación para tu segmento del video
- **00:00–01:00 (introducción):** presenta al equipo, el sistema (un negocio, flota propia y 4 roles) y la agenda. Las cámaras de todos van en mosaico.
- **03:00–06:00 (roles y flujo):** muestra la matriz de permisos en acción:
  - Cocina no ve la gestión del menú.
  - El repartidor ve la bolsa solo mientras está disponible; con un pedido en curso, solo ve el suyo.
  - Recorre el ciclo `CONFIRMADO → EN_PREPARACION (Admin) → LISTO (Cocina) → (el repartidor acepta) → EN_CAMINO → ENTREGADO`.
- **Dominio técnico, 30 s como máximo:** muestra `ORDER_TRANSITIONS` en `order.entity.ts` y `assertCanTransition` en `update-order-status.usecase.ts`. Explica por qué `updateStatus` y `acceptDelivery` son condicionales: dos actores al mismo tiempo, una sola escritura gana (el stock se devuelve una vez; un pedido tiene un solo repartidor).
