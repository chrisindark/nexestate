import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  Body,
  Query,
} from '@nestjs/common';
import { InventoryService } from './inventory.service.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { AdjustStockDto } from './dto/adjust-stock.dto.js';

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get(':businessId/products')
  getProducts(
    @Param('businessId') businessId: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('barcode') barcode?: string,
  ) {
    return this.inventoryService.getProducts(businessId, { search, category, barcode });
  }

  @Get(':businessId/low-stock')
  getLowStockProducts(@Param('businessId') businessId: string) {
    return this.inventoryService.getLowStockProducts(businessId);
  }

  @Get(':businessId/barcode/:barcode')
  getProductByBarcode(
    @Param('businessId') businessId: string,
    @Param('barcode') barcode: string,
  ) {
    return this.inventoryService.getProductByBarcode(businessId, barcode);
  }

  @Get('product/:id')
  getProductById(@Param('id') id: string) {
    return this.inventoryService.getProductById(id);
  }

  @Post(':businessId/products')
  createProduct(
    @Param('businessId') businessId: string,
    @Body() dto: CreateProductDto,
  ) {
    return this.inventoryService.createProduct(businessId, dto);
  }

  @Put('product/:id')
  updateProduct(
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.inventoryService.updateProduct(id, dto);
  }

  @Post(':businessId/adjust-stock')
  adjustStock(
    @Param('businessId') businessId: string,
    @Body() dto: AdjustStockDto,
  ) {
    return this.inventoryService.adjustStock(businessId, dto);
  }
}
