import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { Product } from '../common/types.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { AdjustStockDto } from './dto/adjust-stock.dto.js';

@Injectable()
export class InventoryService {
  constructor(private readonly db: DatabaseService) {}

  getProducts(
    businessId: string,
    query?: { search?: string; category?: string; barcode?: string },
  ): Product[] {
    let products = this.db.getProductsByBusiness(businessId);

    if (query?.category) {
      products = products.filter(
        (p) => p.category.toLowerCase() === query.category?.toLowerCase(),
      );
    }

    if (query?.barcode) {
      products = products.filter((p) => p.barcode === query.barcode);
    }

    if (query?.search) {
      const q = query.search.toLowerCase();
      products = products.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.includes(q)) ||
          p.category.toLowerCase().includes(q),
      );
    }

    return products;
  }

  getProductById(id: string): Product {
    const product = this.db.getProductById(id);
    if (!product) {
      throw new NotFoundException(`Product with ID '${id}' not found`);
    }
    return product;
  }

  getProductByBarcode(businessId: string, barcode: string): Product {
    const product = this.db.getProductByBarcode(businessId, barcode);
    if (!product) {
      throw new NotFoundException(
        `Product with barcode '${barcode}' not found for business '${businessId}'`,
      );
    }
    return product;
  }

  createProduct(businessId: string, dto: CreateProductDto): Product {
    const business = this.db.getBusinessById(businessId);
    if (!business) {
      throw new NotFoundException(`Business '${businessId}' not found`);
    }

    // Check if barcode already exists for this business
    if (dto.barcode) {
      const existing = this.db.getProductByBarcode(businessId, dto.barcode);
      if (existing) {
        throw new BadRequestException(
          `Product with barcode '${dto.barcode}' already exists: ${existing.name}`,
        );
      }
    }

    return this.db.createProduct({
      name: dto.name,
      sku: dto.sku,
      barcode: dto.barcode,
      category: dto.category,
      costPricePaise: dto.costPricePaise,
      sellingPricePaise: dto.sellingPricePaise,
      currentStock: dto.currentStock,
      businessId,
      organizationId: business.organizationId,
      unit: dto.unit,
      lowStockThreshold: dto.lowStockThreshold ?? 10,
      isActive: dto.isActive ?? true,
    });
  }

  updateProduct(id: string, dto: UpdateProductDto): Product {
    const updated = this.db.updateProduct(id, dto);
    if (!updated) {
      throw new NotFoundException(`Product with ID '${id}' not found`);
    }
    return updated;
  }

  adjustStock(businessId: string, dto: AdjustStockDto) {
    const result = this.db.adjustStock(
      businessId,
      dto.productId,
      dto.quantityDelta,
      dto.type,
      dto.notes,
    );
    if (!result) {
      throw new NotFoundException(`Product '${dto.productId}' not found for stock adjustment`);
    }
    return result;
  }

  getLowStockProducts(businessId: string): Product[] {
    return this.db.getLowStockProducts(businessId);
  }
}
