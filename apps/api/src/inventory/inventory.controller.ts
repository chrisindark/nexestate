import {
  Controller,
  Get,
  Header,
  Post,
  Put,
  Param,
  Body,
  Query,
} from '@nestjs/common';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { InventoryService } from './inventory.service.js';
import { BulkImportProductsDto } from './dto/bulk-import-products.dto.js';
import { CopyProductsDto } from './dto/copy-products.dto.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { ImportBarcodeReferenceDto } from './dto/import-barcode-reference.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { AdjustStockDto } from './dto/adjust-stock.dto.js';

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('import-template.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="nexestate-products-template.csv"')
  getImportTemplateCsv(): string {
    return this.inventoryService.getImportTemplateCsv();
  }

  @Get('barcode-reference/stats')
  getBarcodeReferenceStats(@CurrentOrg() orgId: string) {
    return this.inventoryService.getBarcodeReferenceStats(orgId);
  }

  @Get('barcode-reference/:barcode')
  getBarcodeReference(
    @CurrentOrg() orgId: string,
    @Param('barcode') barcode: string,
  ) {
    return this.inventoryService.getBarcodeReference(orgId, barcode);
  }

  @Post('barcode-reference/bulk-import')
  importBarcodeReference(
    @CurrentOrg() orgId: string,
    @Body() dto: ImportBarcodeReferenceDto,
  ) {
    return this.inventoryService.importBarcodeReference(orgId, dto);
  }

  @Post(':businessId/barcode-reference/sync')
  syncBusinessCatalogToBarcodeReference(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
  ) {
    return this.inventoryService.syncBusinessCatalogToBarcodeReference(orgId, businessId);
  }

  @Get(':businessId/products')
  getProducts(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('barcode') barcode?: string,
  ) {
    return this.inventoryService.getProducts(orgId, businessId, { search, category, barcode });
  }

  @Get(':businessId/low-stock')
  getLowStockProducts(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
  ) {
    return this.inventoryService.getLowStockProducts(orgId, businessId);
  }

  @Get(':businessId/transactions')
  getTransactions(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Query('type') type?: 'STOCK_IN' | 'STOCK_OUT' | 'DAMAGE' | 'WASTAGE' | 'ADJUSTMENT',
    @Query('productId') productId?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? parseInt(limit, 10) : 100;
    return this.inventoryService.getTransactions(orgId, businessId, {
      type,
      productId,
      limit: Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 100,
    });
  }

  @Get(':businessId/scan/:barcode')
  scanBarcode(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Param('barcode') barcode: string,
  ) {
    return this.inventoryService.scanBarcode(orgId, businessId, barcode);
  }

  @Get(':businessId/barcode/:barcode')
  getProductByBarcode(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Param('barcode') barcode: string,
  ) {
    return this.inventoryService.getProductByBarcode(orgId, businessId, barcode);
  }

  @Get('product/:id')
  getProductById(@CurrentOrg() orgId: string, @Param('id') id: string) {
    return this.inventoryService.getProductById(orgId, id);
  }

  @Post(':businessId/products')
  createProduct(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Body() dto: CreateProductDto,
  ) {
    return this.inventoryService.createProduct(orgId, businessId, dto);
  }

  @Post(':businessId/products/bulk-import')
  bulkImportProducts(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Body() dto: BulkImportProductsDto,
  ) {
    return this.inventoryService.bulkImportProducts(orgId, businessId, dto);
  }

  @Post(':businessId/products/copy')
  copyProducts(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Body() dto: CopyProductsDto,
  ) {
    return this.inventoryService.copyProducts(orgId, businessId, dto);
  }

  @Put('product/:id')
  updateProduct(
    @CurrentOrg() orgId: string,
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.inventoryService.updateProduct(orgId, id, dto);
  }

  @Post(':businessId/adjust-stock')
  adjustStock(
    @CurrentOrg() orgId: string,
    @Param('businessId') businessId: string,
    @Body() dto: AdjustStockDto,
  ) {
    return this.inventoryService.adjustStock(orgId, businessId, dto);
  }
}
