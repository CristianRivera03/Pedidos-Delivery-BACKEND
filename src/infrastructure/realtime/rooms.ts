import { Role } from '@core/entities/user.entity';
import { EventAudience } from '@core/services/event-publisher.service';

export const roomForRole = (role: Role): string => `role:${role}`;
export const roomForUser = (userId: string): string => `user:${userId}`;
export const roomForOrder = (orderId: string): string => `order:${orderId}`;

export function roomsForAudience(audience: EventAudience): string[] {
  return [
    ...new Set([
      ...(audience.roles ?? []).map(roomForRole),
      ...(audience.userIds ?? []).filter(Boolean).map(roomForUser),
      ...(audience.orderId ? [roomForOrder(audience.orderId)] : []),
    ]),
  ];
}
