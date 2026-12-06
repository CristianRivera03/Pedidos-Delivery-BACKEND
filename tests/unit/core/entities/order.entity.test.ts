import { Order, ORDER_TRANSITIONS, OrderStatus } from '@core/entities/order.entity';
import { Uuid } from '@core/value-objects/uuid.value-object';
import { ValidationError } from '@core/errors/validation.error';

const ALL_STATUSES: OrderStatus[] = [
  'CREADO',
  'CONFIRMADO',
  'EN_PREPARACION',
  'LISTO',
  'EN_CAMINO',
  'ENTREGADO',
  'CANCELADO',
];

function buildOrder(paymentMethod: 'CARD' | 'CASH', status: OrderStatus): Order {
  const order = Order.create({
    userId: new Uuid(),
    paymentMethod,
    deliveryAddress: 'Colonia Escalón, San Salvador',
    items: [{ productId: new Uuid(), productName: 'Hamburguesa', unitPrice: 5, quantity: 1 }],
  });

  if (status !== 'CREADO') {
    for (const intermediate of pathTo(status)) {
      order.transitionTo(intermediate);
    }
  }

  return order;
}

// Camino más corto desde CREADO hasta el estado destino, por BFS sobre ORDER_TRANSITIONS.
function pathTo(target: OrderStatus): OrderStatus[] {
  if (target === 'CREADO') return [];

  const queue: OrderStatus[][] = [['CREADO']];
  const visited = new Set<OrderStatus>(['CREADO']);

  while (queue.length > 0) {
    const path = queue.shift() as OrderStatus[];
    const last = path[path.length - 1];

    if (last === target) {
      return path.slice(1);
    }

    for (const next of ORDER_TRANSITIONS[last]) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push([...path, next]);
      }
    }
  }

  throw new Error(`No hay camino desde CREADO hasta ${target}`);
}

describe('Order Entity — ORDER_TRANSITIONS (tabla 7x7)', () => {
  for (const from of ALL_STATUSES) {
    for (const to of ALL_STATUSES) {
      const allowed = ORDER_TRANSITIONS[from].includes(to);

      it(`${allowed ? 'permite' : 'rechaza'} ${from} -> ${to}`, () => {
        if (from === to) {
          expect(allowed).toBe(false);
          return;
        }

        const order = buildOrder('CASH', from);

        if (allowed) {
          expect(() => order.transitionTo(to)).not.toThrow();
          expect(order.getStatus()).toBe(to);
        } else {
          expect(() => order.transitionTo(to)).toThrow(ValidationError);
        }
      });
    }
  }
});

describe('Order Entity — cashCollectedAt al ENTREGAR', () => {
  it('asigna cashCollectedAt cuando el pago es CASH', () => {
    const order = buildOrder('CASH', 'EN_CAMINO');
    order.transitionTo('ENTREGADO');
    expect(order.getCashCollectedAt()).not.toBeNull();
  });

  it('no asigna cashCollectedAt cuando el pago es CARD', () => {
    const order = buildOrder('CARD', 'EN_CAMINO');
    order.transitionTo('ENTREGADO');
    expect(order.getCashCollectedAt()).toBeNull();
  });
});
