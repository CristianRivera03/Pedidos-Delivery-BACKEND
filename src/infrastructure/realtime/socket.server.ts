import { Server as HttpServer } from 'node:http';
import { Server, Socket } from 'socket.io';
import { z } from 'zod';
import { container } from 'tsyringe';

import { Role } from '@core/entities/user.entity';
import { NotFoundError } from '@core/errors/not-found.error';
import { ForbiddenError } from '@core/errors/forbidden.error';
import { TokenService } from '@core/services/token.service';
import { LoggerService } from '@core/services/logger.service';

import { AuthTokenPayload } from '@application/dto/auth-token.dto';
import { GetOrderUseCase } from '@application/usecases/order/get-order.usecase';

import { env } from '@infrastructure/config/env';
import { SERVICE_SYMBOLS, USE_CASE_SYMBOLS } from '@infrastructure/config/di/symbols';
import {
  runWithSocketContext,
  socketCorrelationMiddleware,
} from '@infrastructure/observability/socket-context';
import { roomForOrder, roomForRole, roomForUser } from '@infrastructure/realtime/rooms';

interface AuthenticatedSocket extends Socket {
  data: { correlationId?: string; user?: { id: string; role: Role } };
}

type JoinAck = (response: { ok: boolean; error?: 'VALIDATION' | 'NOT_FOUND' | 'FORBIDDEN' }) => void;

const orderJoinSchema = z.object({ orderId: z.string().uuid() });

function socketAuthMiddleware(socket: Socket, next: (err?: Error) => void): void {
  const logger = container.resolve<LoggerService>(SERVICE_SYMBOLS.LoggerService);
  const token = socket.handshake.auth?.token as string | undefined;

  if (!token) {
    logger.warn('realtime.auth_failed', { socketId: socket.id, reason: 'missing_token' });
    next(new Error('UNAUTHORIZED'));
    return;
  }

  try {
    const tokenService = container.resolve<TokenService>(SERVICE_SYMBOLS.TokenService);
    const payload = tokenService.verify<AuthTokenPayload>(token);
    (socket as AuthenticatedSocket).data.user = { id: payload.sub, role: payload.role };
    next();
  } catch {
    logger.warn('realtime.auth_failed', { socketId: socket.id, reason: 'invalid_token' });
    next(new Error('UNAUTHORIZED'));
  }
}

async function handleJoin(
  socket: AuthenticatedSocket,
  payload: unknown,
  ack?: JoinAck,
): Promise<void> {
  const parsed = orderJoinSchema.safeParse(payload);

  if (!parsed.success) {
    if (typeof ack === 'function') ack({ ok: false, error: 'VALIDATION' });
    return;
  }

  try {
    const getOrderUseCase = container.resolve<GetOrderUseCase>(USE_CASE_SYMBOLS.GetOrderUseCase);
    await getOrderUseCase.execute(parsed.data.orderId, socket.data.user!);
    socket.join(roomForOrder(parsed.data.orderId));
    if (typeof ack === 'function') ack({ ok: true });
  } catch (err) {
    if (err instanceof NotFoundError) {
      if (typeof ack === 'function') ack({ ok: false, error: 'NOT_FOUND' });
      return;
    }
    if (err instanceof ForbiddenError) {
      if (typeof ack === 'function') ack({ ok: false, error: 'FORBIDDEN' });
      return;
    }
    throw err;
  }
}

export function createSocketServer(httpServer: HttpServer): Server {
  const logger = container.resolve<LoggerService>(SERVICE_SYMBOLS.LoggerService);

  const io = new Server(httpServer, {
    cors: { origin: env.CORS_ORIGINS, methods: ['GET', 'POST'] },
  });

  io.use(socketCorrelationMiddleware);
  io.use(socketAuthMiddleware);

  io.on('connection', (rawSocket: Socket) => {
    const socket = rawSocket as AuthenticatedSocket;
    const { id, role } = socket.data.user!;
    socket.join([roomForRole(role), roomForUser(id)]);

    runWithSocketContext(socket, () => logger.info('realtime.connected', { socketId: socket.id }));

    socket.on('order:join', (payload: unknown, ack?: JoinAck) =>
      runWithSocketContext(socket, () => void handleJoin(socket, payload, ack)),
    );

    socket.on('order:leave', (payload: { orderId: string }, ack?: (res: { ok: true }) => void) => {
      socket.leave(roomForOrder(payload.orderId));
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('disconnect', (reason: string) =>
      runWithSocketContext(socket, () =>
        logger.info('realtime.disconnected', { socketId: socket.id, reason }),
      ),
    );
  });

  return io;
}
