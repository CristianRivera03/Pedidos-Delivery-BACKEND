
import { Request, Response, NextFunction } from 'express';

import { runWithContext } from '@infrastructure/observability/request-context';

export function requestContextMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  runWithContext(
    {
      correlationId: req.correlationId,
    },
    () => next(),
  );
}
