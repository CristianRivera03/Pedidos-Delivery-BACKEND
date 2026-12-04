
import { Router } from 'express';

import { env } from '@infrastructure/config/env';
import { container } from '@infrastructure/config/di/container';
import { SERVICE_SYMBOLS } from '@infrastructure/config/di/symbols';
import { PrismaClient } from '@infrastructure/database/prisma/prisma.client';

const HEALTH_TIMEOUT_MS = 2000;

export function buildHealthRoutes(): Router {
  const router = Router();

  const prisma = container.resolve<PrismaClient>(
    SERVICE_SYMBOLS.PrismaClient,
  );

  const version =
    process.env.RENDER_GIT_COMMIT ||
    process.env.GIT_COMMIT ||
    'dev';

  const liveStatus = () => ({
    status: 'ok',
    version,
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });

  /**
   * @swagger
   * /health/live:
   *   get:
   *     tags: [Health]
   *     summary: Verificar que el servidor está activo
   *     description: Comprueba que la aplicación está funcionando.
   *     servers:
   *       - url: /
   *     security: []
   *     responses:
   *       200:
   *         description: Servidor activo
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 status:
   *                   type: string
   *                   example: ok
   *                 version:
   *                   type: string
   *                   example: dev
   *                 uptimeSeconds:
   *                   type: integer
   *                   example: 160
   *                 timestamp:
   *                   type: string
   *                   format: date-time
   */
  router.get('/health/live', (_req, res) => {
    res.status(200).json(liveStatus());
  });

  /**
   * @swagger
   * /health/ready:
   *   get:
   *     tags: [Health]
   *     summary: Verificar disponibilidad del servicio
   *     description: Comprueba la conexión con PostgreSQL.
   *     servers:
   *       - url: /
   *     security: []
   *     responses:
   *       200:
   *         description: Servicio disponible
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 status:
   *                   type: string
   *                   example: ready
   *                 version:
   *                   type: string
   *                   example: dev
   *                 checks:
   *                   type: object
   *                   properties:
   *                     database:
   *                       type: object
   *                       properties:
   *                         status:
   *                           type: string
   *                           example: up
   *                         latencyMs:
   *                           type: integer
   *                           example: 78
   *       503:
   *         description: Servicio no disponible
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 status:
   *                   type: string
   *                   example: not_ready
   *                 version:
   *                   type: string
   *                   example: dev
   *                 checks:
   *                   type: object
   *                   properties:
   *                     database:
   *                       type: object
   *                       properties:
   *                         status:
   *                           type: string
   *                           example: down
   *                         reason:
   *                           type: string
   *                           enum: [timeout, error]
   */
  router.get('/health/ready', async (_req, res) => {
    const start = Date.now();

    let timer: ReturnType<typeof setTimeout> | undefined;

    const timeoutError = new Error('HEALTH_TIMEOUT');

    try {
      await Promise.race([
        prisma.$queryRaw`SELECT 1`,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(timeoutError);
          }, HEALTH_TIMEOUT_MS);
        }),
      ]);

      res.status(200).json({
        status: 'ready',
        version,
        checks: {
          database: {
            status: 'up',
            latencyMs: Date.now() - start,
          },
        },
      });
    } catch (error) {
      res.status(503).json({
        status: 'not_ready',
        version,
        checks: {
          database: {
            status: 'down',
            reason: error === timeoutError ? 'timeout' : 'error',
          },
        },
      });
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  });

  /**
   * @swagger
   * /health:
   *   get:
   *     tags: [Health]
   *     summary: Consultar estado general de la aplicación
   *     description: Endpoint de salud compatible con versiones anteriores.
   *     servers:
   *       - url: /
   *     security: []
   *     responses:
   *       200:
   *         description: Aplicación activa
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 status:
   *                   type: string
   *                   example: ok
   *                 version:
   *                   type: string
   *                   example: dev
   *                 uptimeSeconds:
   *                   type: integer
   *                   example: 160
   *                 timestamp:
   *                   type: string
   *                   format: date-time
   *                 app:
   *                   type: string
   *                   example: pedidos-delivery-backend
   *                 env:
   *                   type: string
   *                   example: production
   */
  router.get('/health', (_req, res) => {
    res.status(200).json({
      ...liveStatus(),
      app: env.APP_NAME,
      env: env.NODE_ENV,
    });
  });

  return router;
}
