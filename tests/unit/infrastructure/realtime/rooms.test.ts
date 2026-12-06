import { roomForOrder, roomForRole, roomForUser, roomsForAudience } from '@infrastructure/realtime/rooms';

describe('roomsForAudience', () => {
  it('construye las salas de roles, usuarios y pedido', () => {
    const rooms = roomsForAudience({
      roles: ['ADMIN', 'DELIVERY'],
      userIds: ['user-1'],
      orderId: 'order-1',
    });

    expect(rooms).toEqual(
      expect.arrayContaining([
        roomForRole('ADMIN'),
        roomForRole('DELIVERY'),
        roomForUser('user-1'),
        roomForOrder('order-1'),
      ]),
    );
    expect(rooms).toHaveLength(4);
  });

  it('deduplica salas repetidas', () => {
    const rooms = roomsForAudience({
      roles: ['ADMIN', 'ADMIN'],
      userIds: ['user-1', 'user-1'],
    });

    expect(rooms).toEqual([roomForRole('ADMIN'), roomForUser('user-1')]);
  });

  it('filtra userIds vacíos o falsy', () => {
    const rooms = roomsForAudience({
      userIds: ['user-1', '', null as unknown as string, undefined as unknown as string],
    });

    expect(rooms).toEqual([roomForUser('user-1')]);
  });

  it('devuelve una lista vacía sin roles, usuarios ni pedido', () => {
    expect(roomsForAudience({})).toEqual([]);
  });
});
