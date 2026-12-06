
import { Role } from '@core/entities/user.entity';

import {
  generateCorrelationId,
  isValidCorrelationId,
  runWithContext,
} from '@infrastructure/observability/request-context';

export interface SocketLike {
  id: string;
  handshake: {
    auth?: Record<string, unknown>;
    headers: Record<string, string | string[] | undefined>;
  };
  data: { correlationId?: string; user?: { id: string; role: Role }; [k: string]: unknown };
}

export function socketCorrelationMiddleware(
  socket: SocketLike,
  next: (err?: Error) => void,
): void {
  const fromAuth = socket.handshake.auth?.correlationId;
  const fromHeader = socket.handshake.headers['x-correlation-id'];
  const candidate = typeof fromAuth === 'string' ? fromAuth : fromHeader;
  const incomingId = Array.isArray(candidate) ? candidate[0] : candidate;

  socket.data.correlationId = isValidCorrelationId(incomingId)
    ? incomingId
    : generateCorrelationId();

  next();
}

export function runWithSocketContext<T>(socket: SocketLike, fn: () => T): T {
  return runWithContext(
    {
      correlationId: socket.data.correlationId ?? generateCorrelationId(),
      userId: socket.data.user?.id,
      role: socket.data.user?.role,
    },
    fn,
  );
}
