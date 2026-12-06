import { CorsOptions } from 'cors';

import { env } from '@infrastructure/config/env';
import { CORRELATION_HEADER } from '@interfaces/http/middlewares/correlation-id.middleware';

export function buildCorsOptions(): CorsOptions {
  return {
    origin: (origin, cb) => cb(null, !origin || env.CORS_ORIGINS.includes(origin)),
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', CORRELATION_HEADER],
    exposedHeaders: [CORRELATION_HEADER],
  };
}
