import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { PrintableReceipt, SalesOrder } from '../common/types.js';
import { paiseToRupees, formatKolkataTimestamp } from '../common/money.util.js';
import { CheckoutDto } from './dto/checkout.dto.js';

@Injectable()
export class PosService {
  constructor(private readonly db: DatabaseService) {}

  checkout(businessId: string, dto: CheckoutDto): SalesOrder {
    try {
      return this.db.createSalesOrder({
        businessId,
        paymentMethod: dto.paymentMethod,
        cashTenderedPaise: dto.cashTenderedPaise,
        customerNotes: dto.customerNotes,
        items: dto.items,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Checkout failed';
      throw new BadRequestException(message);
    }
  }

  getOrders(businessId: string, limit = 50): SalesOrder[] {
    return this.db.getSalesOrders(businessId, limit);
  }

  getOrderById(id: string): SalesOrder {
    const order = this.db.getSalesOrderById(id);
    if (!order) {
      throw new NotFoundException(`Order with ID '${id}' not found`);
    }
    return order;
  }

  getPrintableReceipt(orderId: string): PrintableReceipt {
    const order = this.getOrderById(orderId);
    const business = this.db.getBusinessById(order.businessId);

    const receipt: PrintableReceipt = {
      shopName: business?.name ?? 'Nexestate Shop',
      businessType: business?.businessType ?? 'Retail Store',
      spaceIdentifier: business?.spaceName ?? 'Shop',
      orderNumber: order.orderNumber,
      createdAtFormatted: formatKolkataTimestamp(order.createdAt),
      items: order.items.map((item) => ({
        productName: item.productName,
        quantity: item.quantity,
        unitPriceRupees: paiseToRupees(item.unitPricePaise),
        totalRupees: paiseToRupees(item.totalPaise),
      })),
      subtotalRupees: paiseToRupees(order.subtotalPaise),
      taxRupees: paiseToRupees(order.taxPaise),
      discountRupees: paiseToRupees(order.discountPaise),
      totalRupees: paiseToRupees(order.totalPaise),
      paymentMethod: order.paymentMethod,
      cashTenderedRupees: order.cashTenderedPaise ? paiseToRupees(order.cashTenderedPaise) : undefined,
      changeReturnedRupees: order.changeReturnedPaise ? paiseToRupees(order.changeReturnedPaise) : undefined,
    };

    return receipt;
  }
}
