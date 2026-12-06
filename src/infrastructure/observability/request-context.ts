
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

import { Role } from '@core/entities/user.entity';

export interface RequestContext {
  correlationId: string;
  userId?: string;
  role?: Role;
}

const CORRELATION_ID_REGEX = /^[A-Za-z0-9._-]{8,128}$/;

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithContext<T>(
  context: RequestContext,
  callback: () => T,
): T {
  return storage.run(context, callback);
}

export function getRequestContext(): RequestContext | undefined {
  return storage.getStore();
}

export function getCorrelationId(): string | undefined {
  return storage.getStore()?.correlationId;
}

export function generateCorrelationId(): string {
  return randomUUID();
}

export function isValidCorrelationId(value: unknown): value is string {
  return typeof value === 'string' && CORRELATION_ID_REGEX.test(value);
}

export function setContextUser(user: {
  id: string;
  role: Role;
}): void {
  const context = storage.getStore();

  if (context) {
    context.userId = user.id;
    context.role = user.role;
  }
}
