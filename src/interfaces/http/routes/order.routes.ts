import { Router } from 'express';
import { buildOrderController } from '@interfaces/http/controllers/order.controller';
import { authGuard } from '@interfaces/http/middlewares/auth.middleware';
import { authorize } from '@interfaces/http/middlewares/role.middleware';
import { validate, validateAll } from '@interfaces/http/middlewares/validate.middleware';
import {
  acceptOrderDeliverySchema,
  assignOrderDeliverySchema,
  checkoutOrderSchema,
  listOrdersQuerySchema,
  orderIdParamSchema,
  updateOrderStatusSchema,
} from '@interfaces/http/validators/order.validator';

/**
 * @openapi
 * tags:
 *   name: Orders
 *   description: Checkout, seguimiento y ciclo de vida de pedidos
 */

export function buildOrderRoutes(): Router {
  const router = Router();
  const controller = buildOrderController();

  /**
   * @openapi
   * /orders:
   *   post:
   *     summary: Checkout — crear un pedido (CUSTOMER)
   *     description: Crea el pedido y descuenta stock. CASH se confirma para pago contra entrega; CARD se confirma tras el cobro simulado. Si CARD se rechaza, cancela el pedido y devuelve el stock.
   *     tags:
   *     - Orders
   *     security:
   *     - bearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/CreateOrderRequest'
   *     responses:
   *       '201':
   *         description: Pedido creado y confirmado
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required:
   *               - success
   *               - statusCode
   *               - data
   *               - timestamp
   *               - path
   *               properties:
   *                 success:
   *                   type: boolean
   *                   example: true
   *                 statusCode:
   *                   type: integer
   *                   example: 201
   *                 data:
   *                   $ref: '#/components/schemas/Order'
   *                 timestamp:
   *                   type: string
   *                   format: date-time
   *                 path:
   *                   type: string
   *       '400':
   *         description: Validación inválida o pago con tarjeta rechazado
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ErrorResponse'
   *       '401':
   *         $ref: '#/components/responses/Unauthorized'
   *       '403':
   *         $ref: '#/components/responses/Forbidden'
   *       '404':
   *         $ref: '#/components/responses/NotFound'
   *       '409':
   *         description: Producto agotado o stock insuficiente
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ErrorResponse'
   *       '500':
   *         $ref: '#/components/responses/InternalServerError'
   *   get:
   *     summary: Listar pedidos
   *     description: CUSTOMER solo ve sus pedidos. DELIVERY ve los asignados a él y la bolsa sin repartidor en CONFIRMADO, EN_PREPARACION o LISTO. RESTAURANT ve la cola en esos tres estados. ADMIN ve todos.
   *     tags:
   *     - Orders
   *     security:
   *     - bearerAuth: []
   *     parameters:
   *     - in: query
   *       name: status
   *       schema:
   *         $ref: '#/components/schemas/OrderStatus'
   *       description: Filtrar por estado.
   *     - in: query
   *       name: userId
   *       schema:
   *         type: string
   *         format: uuid
   *       description: Filtrar por cliente; solo ADMIN puede elegir libremente este filtro.
   *     - in: query
   *       name: page
   *       schema:
   *         type: integer
   *         default: 1
   *         minimum: 1
   *       description: Número de página.
   *     - in: query
   *       name: limit
   *       schema:
   *         type: integer
   *         default: 10
   *         minimum: 1
   *         maximum: 100
   *       description: Cantidad por página.
   *     responses:
   *       '200':
   *         description: Lista paginada de pedidos
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required:
   *               - success
   *               - statusCode
   *               - data
   *               - timestamp
   *               - path
   *               - pagination
   *               properties:
   *                 success:
   *                   type: boolean
   *                   example: true
   *                 statusCode:
   *                   type: integer
   *                   example: 200
   *                 data:
   *                   type: array
   *                   items:
   *                     $ref: '#/components/schemas/Order'
   *                 timestamp:
   *                   type: string
   *                   format: date-time
   *                 path:
   *                   type: string
   *                 pagination:
   *                   type: object
   *                   properties:
   *                     page:
   *                       type: integer
   *                     limit:
   *                       type: integer
   *                     totalItems:
   *                       type: integer
   *                     totalPages:
   *                       type: integer
   *                     hasNextPage:
   *                       type: boolean
   *                     hasPreviousPage:
   *                       type: boolean
   *       '400':
   *         $ref: '#/components/responses/BadRequest'
   *       '401':
   *         $ref: '#/components/responses/Unauthorized'
   *       '403':
   *         $ref: '#/components/responses/Forbidden'
   *       '500':
   *         $ref: '#/components/responses/InternalServerError'
   */
  router.post(
    '/',
    authGuard,
    authorize('CUSTOMER'),
    validate(checkoutOrderSchema, 'body'),
    (req, res, next) => controller.checkout(req, res).catch(next),
  );

  router.get(
    '/',
    authGuard,
    authorize('ADMIN', 'CUSTOMER', 'DELIVERY', 'RESTAURANT'),
    validate(listOrdersQuerySchema, 'query'),
    (req, res, next) => controller.list(req, res).catch(next),
  );

  /**
   * @openapi
   * /orders/metrics:
   *   get:
   *     summary: Métricas del día para el Dashboard (ADMIN)
   *     description: Calcula métricas reales del día en la zona horaria de El Salvador. Incluye conteos actuales por estado activo y clientes activos.
   *     tags:
   *     - Orders
   *     security:
   *     - bearerAuth: []
   *     responses:
   *       '200':
   *         description: Métricas calculadas
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required:
   *               - success
   *               - statusCode
   *               - data
   *               - timestamp
   *               - path
   *               properties:
   *                 success:
   *                   type: boolean
   *                   example: true
   *                 statusCode:
   *                   type: integer
   *                   example: 200
   *                 data:
   *                   $ref: '#/components/schemas/OrderMetrics'
   *                 timestamp:
   *                   type: string
   *                   format: date-time
   *                 path:
   *                   type: string
   *       '401':
   *         $ref: '#/components/responses/Unauthorized'
   *       '403':
   *         $ref: '#/components/responses/Forbidden'
   *       '500':
   *         $ref: '#/components/responses/InternalServerError'
   */
  router.get(
    '/metrics',
    authGuard,
    authorize('ADMIN'),
    (req, res, next) => controller.metrics(req, res).catch(next),
  );

  /**
   * @openapi
   * /orders/{id}:
   *   get:
   *     summary: Obtener un pedido por ID
   *     description: ADMIN puede consultar todos; CUSTOMER solo los propios; DELIVERY solo los asignados a él o disponibles en la bolsa; RESTAURANT solo la cola de cocina (CONFIRMADO, EN_PREPARACION, LISTO).
   *     tags:
   *     - Orders
   *     security:
   *     - bearerAuth: []
   *     parameters:
   *     - in: path
   *       name: id
   *       required: true
   *       schema:
   *         type: string
   *         format: uuid
   *     responses:
   *       '200':
   *         description: Pedido encontrado
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required:
   *               - success
   *               - statusCode
   *               - data
   *               - timestamp
   *               - path
   *               properties:
   *                 success:
   *                   type: boolean
   *                   example: true
   *                 statusCode:
   *                   type: integer
   *                   example: 200
   *                 data:
   *                   $ref: '#/components/schemas/Order'
   *                 timestamp:
   *                   type: string
   *                   format: date-time
   *                 path:
   *                   type: string
   *       '400':
   *         $ref: '#/components/responses/BadRequest'
   *       '401':
   *         $ref: '#/components/responses/Unauthorized'
   *       '403':
   *         $ref: '#/components/responses/Forbidden'
   *       '404':
   *         $ref: '#/components/responses/NotFound'
   *       '500':
   *         $ref: '#/components/responses/InternalServerError'
   */
  router.get(
    '/:id',
    authGuard,
    authorize('ADMIN', 'CUSTOMER', 'DELIVERY', 'RESTAURANT'),
    validate(orderIdParamSchema, 'params'),
    (req, res, next) => controller.getById(req, res).catch(next),
  );

  /**
   * @openapi
   * /orders/{id}/status:
   *   patch:
   *     summary: Actualizar el estado de un pedido
   *     description: 'Flujo: CONFIRMADO → EN_PREPARACION → LISTO → EN_CAMINO → ENTREGADO. ADMIN o RESTAURANT pasan a EN_PREPARACION y LISTO. ADMIN o DELIVERY asignado pasan a EN_CAMINO y ENTREGADO; para iniciar ruta es obligatorio un repartidor. CUSTOMER dueño solo cancela en CONFIRMADO; ADMIN puede cancelar antes de EN_CAMINO. La cancelación devuelve inventario. CREADO y CONFIRMADO no son destinos de este endpoint.'
   *     tags:
   *     - Orders
   *     security:
   *     - bearerAuth: []
   *     parameters:
   *     - in: path
   *       name: id
   *       required: true
   *       schema:
   *         type: string
   *         format: uuid
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/UpdateOrderStatusRequest'
   *     responses:
   *       '200':
   *         description: Estado actualizado
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required:
   *               - success
   *               - statusCode
   *               - data
   *               - timestamp
   *               - path
   *               properties:
   *                 success:
   *                   type: boolean
   *                   example: true
   *                 statusCode:
   *                   type: integer
   *                   example: 200
   *                 data:
   *                   $ref: '#/components/schemas/Order'
   *                 timestamp:
   *                   type: string
   *                   format: date-time
   *                 path:
   *                   type: string
   *       '400':
   *         description: Validación o transición inválida
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ErrorResponse'
   *       '401':
   *         $ref: '#/components/responses/Unauthorized'
   *       '403':
   *         $ref: '#/components/responses/Forbidden'
   *       '404':
   *         $ref: '#/components/responses/NotFound'
   *       '409':
   *         description: El pedido cambió de estado durante la operación
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ErrorResponse'
   *       '500':
   *         $ref: '#/components/responses/InternalServerError'
   */
  router.patch(
    '/:id/status',
    authGuard,
    authorize('ADMIN', 'CUSTOMER', 'DELIVERY', 'RESTAURANT'),
    validateAll(updateOrderStatusSchema),
    (req, res, next) => controller.updateStatus(req, res).catch(next),
  );

  /**
   * @openapi
   * /orders/{id}/accept:
   *   patch:
   *     summary: Aceptar un pedido de la bolsa (DELIVERY)
   *     description: El repartidor activo y libre acepta un pedido sin asignar en CONFIRMADO, EN_PREPARACION o LISTO. Registra deliveryAcceptedAt sin cambiar el estado. No requiere cuerpo. Si dos repartidores compiten por el pedido, solo uno lo obtiene.
   *     tags:
   *     - Orders
   *     security:
   *     - bearerAuth: []
   *     parameters:
   *     - in: path
   *       name: id
   *       required: true
   *       schema:
   *         type: string
   *         format: uuid
   *     responses:
   *       '200':
   *         description: Pedido aceptado
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required:
   *               - success
   *               - statusCode
   *               - data
   *               - timestamp
   *               - path
   *               properties:
   *                 success:
   *                   type: boolean
   *                   example: true
   *                 statusCode:
   *                   type: integer
   *                   example: 200
   *                 data:
   *                   $ref: '#/components/schemas/Order'
   *                 timestamp:
   *                   type: string
   *                   format: date-time
   *                 path:
   *                   type: string
   *       '400':
   *         description: ID inválido o pedido fuera de la bolsa
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ErrorResponse'
   *       '401':
   *         $ref: '#/components/responses/Unauthorized'
   *       '403':
   *         $ref: '#/components/responses/Forbidden'
   *       '404':
   *         $ref: '#/components/responses/NotFound'
   *       '409':
   *         description: Otro repartidor ya aceptó el pedido o el solicitante tiene una entrega en curso
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ErrorResponse'
   *       '500':
   *         $ref: '#/components/responses/InternalServerError'
   */
  router.patch(
    '/:id/accept',
    authGuard,
    authorize('DELIVERY'),
    validateAll(acceptOrderDeliverySchema),
    (req, res, next) => controller.accept(req, res).catch(next),
  );

  /**
   * @openapi
   * /orders/{id}/assign:
   *   patch:
   *     summary: Asignar o reasignar repartidor (ADMIN)
   *     description: Asignación de respaldo a un repartidor activo y libre. Solo para pedidos en CONFIRMADO, EN_PREPARACION o LISTO. Registra deliveryAcceptedAt sin cambiar el estado.
   *     tags:
   *     - Orders
   *     security:
   *     - bearerAuth: []
   *     parameters:
   *     - in: path
   *       name: id
   *       required: true
   *       schema:
   *         type: string
   *         format: uuid
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             $ref: '#/components/schemas/AssignOrderDeliveryRequest'
   *     responses:
   *       '200':
   *         description: Repartidor asignado
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               required:
   *               - success
   *               - statusCode
   *               - data
   *               - timestamp
   *               - path
   *               properties:
   *                 success:
   *                   type: boolean
   *                   example: true
   *                 statusCode:
   *                   type: integer
   *                   example: 200
   *                 data:
   *                   $ref: '#/components/schemas/Order'
   *                 timestamp:
   *                   type: string
   *                   format: date-time
   *                 path:
   *                   type: string
   *       '400':
   *         description: Datos inválidos, usuario no es repartidor activo o estado no asignable
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ErrorResponse'
   *       '401':
   *         $ref: '#/components/responses/Unauthorized'
   *       '403':
   *         $ref: '#/components/responses/Forbidden'
   *       '404':
   *         description: Pedido o repartidor no encontrado
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ErrorResponse'
   *       '409':
   *         description: Repartidor ocupado o pedido cambió de estado
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ErrorResponse'
   *       '500':
   *         $ref: '#/components/responses/InternalServerError'
   */
  router.patch(
    '/:id/assign',
    authGuard,
    authorize('ADMIN'),
    validateAll(assignOrderDeliverySchema),
    (req, res, next) => controller.assign(req, res).catch(next),
  );

  return router;
}
