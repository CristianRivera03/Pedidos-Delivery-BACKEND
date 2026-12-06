import {
  ASSIGNABLE_STATUSES,
  DELIVERY_POOL_STATUSES,
  Order,
  ORDER_TRANSITIONS,
  OrderStatus,
} from '@core/entities/order.entity';
import { Uuid } from '@core/value-objects/uuid.value-object';
import { ValidationError } from '@core/errors/validation.error';
import { ConflictError } from '@core/errors/conflict.error';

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
    deliveryReferences: 'Portón negro frente a la tienda',
    items: [{ productId: new Uuid(), productName: 'Hamburguesa', unitPrice: 5, quantity: 1 }],
  });

  if (status !== 'CREADO') {
    for (const intermediate of pathTo(status)) {
      if (intermediate === 'EN_CAMINO' && order.getDeliveryUserId() === null) {
        order.acceptDelivery(new Uuid());
      }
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
          // EN_CAMINO exige repartidor asignado; es una invariante aparte de la tabla de estados.
          if (to === 'EN_CAMINO' && order.getDeliveryUserId() === null) {
            order.acceptDelivery(new Uuid());
          }
          expect(() => order.transitionTo(to)).not.toThrow();
          expect(order.getStatus()).toBe(to);
        } else {
          expect(() => order.transitionTo(to)).toThrow(ValidationError);
        }
      });
    }
  }
});

describe('Order Entity — cashCollectedAt y deliveredAt al ENTREGAR', () => {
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

  it('asigna deliveredAt al llegar a ENTREGADO', () => {
    const order = buildOrder('CASH', 'EN_CAMINO');
    expect(order.getDeliveredAt()).toBeNull();
    order.transitionTo('ENTREGADO');
    expect(order.getDeliveredAt()).not.toBeNull();
  });
});

describe('Order Entity — transitionTo(EN_CAMINO) exige repartidor', () => {
  it('lanza ValidationError si no hay repartidor asignado', () => {
    const order = buildOrder('CASH', 'LISTO');
    expect(() => order.transitionTo('EN_CAMINO')).toThrow(ValidationError);
    expect(() => order.transitionTo('EN_CAMINO')).toThrow('Asigna un repartidor antes de enviar el pedido');
  });

  it('permite la transición una vez que un repartidor acepta', () => {
    const order = buildOrder('CASH', 'LISTO');
    order.acceptDelivery(new Uuid());
    expect(() => order.transitionTo('EN_CAMINO')).not.toThrow();
  });
});

describe('Order Entity — acceptDelivery (repartidor acepta de la bolsa)', () => {
  it.each(DELIVERY_POOL_STATUSES)('permite aceptar en %s', (status) => {
    const order = buildOrder('CASH', status);
    const driverId = new Uuid();
    order.acceptDelivery(driverId);
    expect(order.getDeliveryUserId()?.equals(driverId)).toBe(true);
    expect(order.getDeliveryAcceptedAt()).not.toBeNull();
  });

  it('lanza ConflictError si el pedido ya tiene repartidor', () => {
    const order = buildOrder('CASH', 'CONFIRMADO');
    order.acceptDelivery(new Uuid());
    expect(() => order.acceptDelivery(new Uuid())).toThrow(ConflictError);
  });

  it('lanza ValidationError fuera de DELIVERY_POOL_STATUSES', () => {
    const order = buildOrder('CASH', 'CREADO');
    expect(() => order.acceptDelivery(new Uuid())).toThrow(ValidationError);
  });
});

describe('Order Entity — assignDelivery (reasignación del Admin)', () => {
  for (const status of ALL_STATUSES) {
    const allowed = ASSIGNABLE_STATUSES.includes(status);

    it(`${allowed ? 'permite' : 'rechaza'} asignar en ${status}`, () => {
      const order = buildOrder('CASH', status);
      const driverId = new Uuid();

      if (allowed) {
        order.assignDelivery(driverId);
        expect(order.getDeliveryUserId()?.equals(driverId)).toBe(true);
        expect(order.getDeliveryAcceptedAt()).not.toBeNull();
      } else {
        expect(() => order.assignDelivery(driverId)).toThrow(ValidationError);
      }
    });
  }
});
