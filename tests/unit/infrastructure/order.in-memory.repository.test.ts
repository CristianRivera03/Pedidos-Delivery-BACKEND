import { Order } from '@core/entities/order.entity';
import { Product } from '@core/entities/product.entity';
import { Uuid } from '@core/value-objects/uuid.value-object';
import { ConflictError } from '@core/errors/conflict.error';
import { ProductInMemoryRepository } from '@infrastructure/repositories/product.in-memory.repository';
import { OrderInMemoryRepository } from '@infrastructure/repositories/order.in-memory.repository';

describe('OrderInMemoryRepository — updateStatus es condicional', () => {
  it('lanza ConflictError si el estado guardado no coincide con expectedStatus', async () => {
    const productRepo = new ProductInMemoryRepository();
    const orderRepo = new OrderInMemoryRepository(productRepo);

    const product = Product.create({ categoryId: new Uuid(), name: 'Hamburguesa', price: 5, stock: 10 });
    await productRepo.create(product);

    const order = Order.create({
      userId: new Uuid(),
      paymentMethod: 'CASH',
      deliveryAddress: 'Colonia Escalón, San Salvador',
      deliveryReferences: 'Portón negro frente a la tienda',
      items: [{ productId: product.getId(), productName: product.getName(), unitPrice: 5, quantity: 1 }],
    });
    order.transitionTo('CONFIRMADO');

    const persisted = await orderRepo.createWithStockDeduction(order);

    // El pedido guardado sigue en CONFIRMADO; pedir el cambio asumiendo que estaba en
    // LISTO debe fallar, igual que ocurriría si otra petición ya lo hubiera movido.
    await expect(orderRepo.updateStatus(persisted, 'LISTO')).rejects.toThrow(ConflictError);
  });
});
