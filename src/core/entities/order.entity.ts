import { Uuid } from '@core/value-objects/uuid.value-object';
import { ValidationError } from '@core/errors/validation.error';
import { ConflictError } from '@core/errors/conflict.error';
import { OrderItem } from '@core/entities/order-item.entity';

export type OrderStatus =
  | 'CREADO'
  | 'CONFIRMADO'
  | 'EN_PREPARACION'
  | 'LISTO'
  | 'EN_CAMINO'
  | 'ENTREGADO'
  | 'CANCELADO';
export type PaymentMethod = 'CARD' | 'CASH';

export const IVA_RATE = 0.13;

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  CREADO: ['CONFIRMADO', 'CANCELADO'],
  CONFIRMADO: ['EN_PREPARACION', 'CANCELADO'],
  EN_PREPARACION: ['LISTO', 'CANCELADO'],
  LISTO: ['EN_CAMINO', 'CANCELADO'],
  EN_CAMINO: ['ENTREGADO'],
  ENTREGADO: [],
  CANCELADO: [],
};

export const KITCHEN_STATUSES: OrderStatus[] = ['CONFIRMADO', 'EN_PREPARACION', 'LISTO'];
export const ASSIGNABLE_STATUSES: OrderStatus[] = ['CONFIRMADO', 'EN_PREPARACION', 'LISTO'];
export const CUSTOMER_CANCELLABLE_STATUSES: OrderStatus[] = ['CONFIRMADO'];
export const ACTIVE_STATUSES: OrderStatus[] = ['CONFIRMADO', 'EN_PREPARACION', 'LISTO', 'EN_CAMINO'];
export const DELIVERY_POOL_STATUSES: OrderStatus[] = ['CONFIRMADO', 'EN_PREPARACION', 'LISTO'];

export interface OrderParty {
  id: string;
  name: string;
  phone: string;
}

export interface OrderProps {
  id: Uuid;
  userId: Uuid;
  deliveryUserId: Uuid | null;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  deliveryAddress: string;
  deliveryReferences: string | null;
  items: OrderItem[];
  subtotal: number;
  taxAmount: number;
  total: number;
  cashCollectedAt: Date | null;
  deliveredAt: Date | null;
  deliveryAcceptedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  customer?: OrderParty | null;
  deliveryUser?: OrderParty | null;
}

export class Order {
  private readonly _id: Uuid;
  private readonly _userId: Uuid;
  private _deliveryUserId: Uuid | null;
  private _status: OrderStatus;
  private readonly _paymentMethod: PaymentMethod;
  private readonly _deliveryAddress: string;
  private readonly _deliveryReferences: string | null;
  private readonly _items: OrderItem[];
  private readonly _subtotal: number;
  private readonly _taxAmount: number;
  private readonly _total: number;
  private _cashCollectedAt: Date | null;
  private _deliveredAt: Date | null;
  private _deliveryAcceptedAt: Date | null;
  private readonly _createdAt: Date;
  private _updatedAt: Date;
  private readonly _customer: OrderParty | null;
  private readonly _deliveryUser: OrderParty | null;

  constructor(props: OrderProps) {
    Order.validateDeliveryAddress(props.deliveryAddress);
    if (props.items.length === 0) {
      throw new ValidationError('El pedido debe tener al menos un producto');
    }

    this._id = props.id;
    this._userId = props.userId;
    this._deliveryUserId = props.deliveryUserId;
    this._status = props.status;
    this._paymentMethod = props.paymentMethod;
    this._deliveryAddress = props.deliveryAddress.trim();
    this._deliveryReferences = props.deliveryReferences;
    this._items = props.items;
    this._subtotal = Number(props.subtotal);
    this._taxAmount = Number(props.taxAmount);
    this._total = Number(props.total);
    this._cashCollectedAt = props.cashCollectedAt;
    this._deliveredAt = props.deliveredAt;
    this._deliveryAcceptedAt = props.deliveryAcceptedAt;
    this._createdAt = props.createdAt;
    this._updatedAt = props.updatedAt;
    this._customer = props.customer ?? null;
    this._deliveryUser = props.deliveryUser ?? null;
  }

  public static create(props: {
    userId: Uuid;
    paymentMethod: PaymentMethod;
    deliveryAddress: string;
    deliveryReferences: string;
    items: { productId: Uuid; productName: string; unitPrice: number; quantity: number }[];
  }): Order {
    Order.validateDeliveryAddress(props.deliveryAddress);
    Order.validateDeliveryReferences(props.deliveryReferences);
    if (props.items.length === 0) {
      throw new ValidationError('El pedido debe tener al menos un producto');
    }

    const items = props.items.map((item) =>
      OrderItem.create({
        productId: item.productId,
        productName: item.productName,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
      }),
    );

    const subtotal = Math.round(items.reduce((sum, item) => sum + item.getSubtotal(), 0) * 100) / 100;
    const taxAmount = Math.round(subtotal * IVA_RATE * 100) / 100;
    const total = Math.round((subtotal + taxAmount) * 100) / 100;
    const now = new Date();

    return new Order({
      id: new Uuid(),
      userId: props.userId,
      deliveryUserId: null,
      status: 'CREADO',
      paymentMethod: props.paymentMethod,
      deliveryAddress: props.deliveryAddress,
      deliveryReferences: props.deliveryReferences,
      items,
      subtotal,
      taxAmount,
      total,
      cashCollectedAt: null,
      deliveredAt: null,
      deliveryAcceptedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  public static validateDeliveryAddress(deliveryAddress: string): void {
    if (!deliveryAddress || deliveryAddress.trim().length === 0) {
      throw new ValidationError('La dirección de entrega es requerida');
    }
    if (deliveryAddress.trim().length > 255) {
      throw new ValidationError('La dirección de entrega no puede exceder 255 caracteres');
    }
  }

  public static validateDeliveryReferences(deliveryReferences: string): void {
    if (!deliveryReferences || deliveryReferences.trim().length === 0) {
      throw new ValidationError('Las referencias de entrega son requeridas');
    }
    if (deliveryReferences.trim().length > 255) {
      throw new ValidationError('Las referencias de entrega no pueden exceder 255 caracteres');
    }
  }

  public isInDeliveryPool(): boolean {
    return this._deliveryUserId === null && DELIVERY_POOL_STATUSES.includes(this._status);
  }

  public acceptDelivery(userId: Uuid): void {
    if (this._deliveryUserId !== null) {
      throw new ConflictError('Otro repartidor ya tomó este pedido');
    }
    if (!DELIVERY_POOL_STATUSES.includes(this._status)) {
      throw new ValidationError('Este pedido ya no está disponible para repartidores');
    }

    this._deliveryUserId = userId;
    this._deliveryAcceptedAt = new Date();
    this._updatedAt = new Date();
  }

  public assignDelivery(userId: Uuid): void {
    if (!ASSIGNABLE_STATUSES.includes(this._status)) {
      throw new ValidationError(`No se puede asignar repartidor a un pedido en estado ${this._status}`);
    }

    this._deliveryUserId = userId;
    this._deliveryAcceptedAt = new Date();
    this._updatedAt = new Date();
  }

  public transitionTo(newStatus: OrderStatus): void {
    const allowed = ORDER_TRANSITIONS[this._status];
    if (!allowed.includes(newStatus)) {
      throw new ValidationError(`Transición de estado inválida: ${this._status} -> ${newStatus}`);
    }
    if (newStatus === 'EN_CAMINO' && this._deliveryUserId === null) {
      throw new ValidationError('Asigna un repartidor antes de enviar el pedido');
    }

    this._status = newStatus;
    if (newStatus === 'ENTREGADO') {
      this._deliveredAt = new Date();
      if (this._paymentMethod === 'CASH') {
        this._cashCollectedAt = new Date();
      }
    }
    this._updatedAt = new Date();
  }

  public getId(): Uuid {
    return this._id;
  }

  public getUserId(): Uuid {
    return this._userId;
  }

  public getDeliveryUserId(): Uuid | null {
    return this._deliveryUserId;
  }

  public getStatus(): OrderStatus {
    return this._status;
  }

  public getPaymentMethod(): PaymentMethod {
    return this._paymentMethod;
  }

  public getDeliveryAddress(): string {
    return this._deliveryAddress;
  }

  public getDeliveryReferences(): string | null {
    return this._deliveryReferences;
  }

  public getItems(): OrderItem[] {
    return this._items;
  }

  public getSubtotal(): number {
    return this._subtotal;
  }

  public getTaxAmount(): number {
    return this._taxAmount;
  }

  public getTotal(): number {
    return this._total;
  }

  public getCashCollectedAt(): Date | null {
    return this._cashCollectedAt;
  }

  public getDeliveredAt(): Date | null {
    return this._deliveredAt;
  }

  public getDeliveryAcceptedAt(): Date | null {
    return this._deliveryAcceptedAt;
  }

  public getCustomer(): OrderParty | null {
    return this._customer;
  }

  public getDeliveryUser(): OrderParty | null {
    return this._deliveryUser;
  }

  public getCreatedAt(): Date {
    return this._createdAt;
  }

  public getUpdatedAt(): Date {
    return this._updatedAt;
  }
}
