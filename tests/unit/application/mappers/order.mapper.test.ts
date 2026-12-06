import { Order } from '@core/entities/order.entity';
import { OrderItem } from '@core/entities/order-item.entity';
import { Uuid } from '@core/value-objects/uuid.value-object';
import { OrderMapper } from '@application/mappers/order.mapper';

const CUSTOMER_ID = '00000000-0000-4000-8000-000000000001';
const DRIVER_ID = '00000000-0000-4000-8000-000000000002';
const OTHER_DRIVER_ID = '00000000-0000-4000-8000-000000000003';

function buildOrder(deliveryUserId: string | null): Order {
  const now = new Date('2026-12-06T12:00:00Z');
  return new Order({
    id: new Uuid('00000000-0000-4000-8000-0000000000aa'),
    userId: new Uuid(CUSTOMER_ID),
    deliveryUserId: deliveryUserId ? new Uuid(deliveryUserId) : null,
    status: 'CONFIRMADO',
    paymentMethod: 'CASH',
    deliveryAddress: 'Col. Escalón, Calle La Mascota #412, San Salvador',
    deliveryReferences: 'Portón negro frente a la tienda',
    items: [
      OrderItem.create({
        productId: new Uuid('00000000-0000-4000-8000-0000000000bb'),
        productName: 'Pupusas revueltas',
        unitPrice: 1.25,
        quantity: 2,
      }),
    ],
    subtotal: 2.5,
    taxAmount: 0.33,
    total: 2.83,
    cashCollectedAt: null,
    deliveredAt: null,
    deliveryAcceptedAt: deliveryUserId ? now : null,
    createdAt: now,
    updatedAt: now,
    customer: { id: CUSTOMER_ID, name: 'María Fernanda Rivas', phone: '77881020' },
    deliveryUser: null,
  });
}

describe('OrderMapper.toDtoFor (contrato §3.2: teléfono del cliente)', () => {
  it('oculta el teléfono a un repartidor si el pedido está en la bolsa', () => {
    const dto = OrderMapper.toDtoFor(buildOrder(null), { id: DRIVER_ID, role: 'DELIVERY' });
    expect(dto.customer).toEqual({ id: CUSTOMER_ID, name: 'María Fernanda Rivas', phone: null });
  });

  it('muestra el teléfono al repartidor asignado', () => {
    const dto = OrderMapper.toDtoFor(buildOrder(DRIVER_ID), { id: DRIVER_ID, role: 'DELIVERY' });
    expect(dto.customer?.phone).toBe('77881020');
  });

  it('oculta el teléfono a otro repartidor aunque el pedido ya esté asignado', () => {
    const dto = OrderMapper.toDtoFor(buildOrder(DRIVER_ID), {
      id: OTHER_DRIVER_ID,
      role: 'DELIVERY',
    });
    expect(dto.customer?.phone).toBeNull();
  });

  it.each(['ADMIN', 'RESTAURANT', 'CUSTOMER'])('muestra el teléfono a %s', (role) => {
    const dto = OrderMapper.toDtoFor(buildOrder(null), { id: CUSTOMER_ID, role });
    expect(dto.customer?.phone).toBe('77881020');
  });

  it('redactForOtherDrivers no modifica el DTO original', () => {
    const full = OrderMapper.toDto(buildOrder(null));
    const redacted = OrderMapper.redactForOtherDrivers(full);
    expect(full.customer?.phone).toBe('77881020');
    expect(redacted.customer?.phone).toBeNull();
  });
});
