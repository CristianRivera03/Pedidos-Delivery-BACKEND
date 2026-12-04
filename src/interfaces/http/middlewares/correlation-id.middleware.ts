import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'node:crypto';

export const CORRELATION_HEADER = 'x-correlation-id';

const CORRELATION_ID_REGEX = /^[A-Za-z0-9._-]{8,128}$/;

declare global {
  namespace Express {
    interface Request {
      correlationId: string;
    }
  }
}

export function correlationIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const incomingId = req.get(CORRELATION_HEADER);

  const correlationId =
    incomingId && CORRELATION_ID_REGEX.test(incomingId)
      ? incomingId
      : randomUUID();

  req.correlationId = correlationId;

  res.setHeader(CORRELATION_HEADER, correlationId);

  next();
}