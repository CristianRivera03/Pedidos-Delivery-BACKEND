import 'reflect-metadata';
import express, { Application } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';

import {
  correlationIdMiddleware,
  CORRELATION_HEADER,
} from '@interfaces/http/middlewares/correlation-id.middleware';

import { requestContextMiddleware } from '@interfaces/http/middlewares/request-context.middleware';

import { container, registerDependencies } from '@infrastructure/config/di/container';
import { SERVICE_SYMBOLS } from '@infrastructure/config/di/symbols';
import { PinoLoggerService } from '@infrastructure/services/pino.logger.service';

import { buildApiRoutes } from '@interfaces/http/routes';
import { buildHealthRoutes } from '@interfaces/http/routes/health.routes';
import { errorMiddleware } from '@interfaces/http/middlewares/error.middleware';
import { notFoundMiddleware } from '@interfaces/http/middlewares/not-found.middleware';
import { setupSwagger } from '@interfaces/http/docs/swagger';

export function createApp(): Application {
  registerDependencies();

  const loggerService = container.resolve<PinoLoggerService>(
    SERVICE_SYMBOLS.LoggerService,
  );

  const pinoLogger = loggerService.getPinoLogger();

  const app = express();

  app.set('trust proxy', 1);

  app.use(correlationIdMiddleware);

  app.use(helmet());

  app.use(
    cors({
      allowedHeaders: ['Content-Type', 'Authorization', CORRELATION_HEADER],
      exposedHeaders: [CORRELATION_HEADER],
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use(requestContextMiddleware);

  app.use(
    pinoHttp({
      logger: pinoLogger,

      genReqId: (req) => (req as express.Request).correlationId,

      customAttributeKeys: {
        reqId: 'correlationId',
      },

      customProps: (req) => ({
        clientIp: (req as express.Request).ip,
      }),

      autoLogging: {
        ignore: (req) => req.url?.startsWith('/health') ?? false,
      },

      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );

  app.use(buildHealthRoutes());

  // Swagger disponible en desarrollo y producción.
  setupSwagger(app);

  app.use('/api/v1', buildApiRoutes());

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}