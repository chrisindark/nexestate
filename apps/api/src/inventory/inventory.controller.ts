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
import {
  assertEntityScope,
  assertOrgScope,
} from '../auth/access-control.util.js';
import {
  CurrentUser,
  RequireAccess,
  RequiresModule,
} from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import {
  BarcodeParamDto,
  BusinessBarcodeParamsDto,
  BusinessIdParamDto,
  IdParamDto,
} from '../common/dto/params.dto.js';
import { InventoryService } from './inventory.service.js';
import { BulkImportProductsDto } from './dto/bulk-import-products.dto.js';
import { CopyProductsDto } from './dto/copy-products.dto.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { ImportBarcodeReferenceDto } from './dto/import-barcode-reference.dto.js';
import {
  InventoryProductsQueryDto,
  InventoryTransactionsQueryDto,
} from './dto/inventory-query.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { AdjustStockDto } from './dto/adjust-stock.dto.js';

@RequiresModule('pos')
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('import-template.csv')
  @RequireAccess('pos', 'read')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header(
    'Content-Disposition',
    'attachment; filename="nexestate-products-template.csv"',
  )
  getImportTemplateCsv(): string {
    return this.inventoryService.getImportTemplateCsv();
  }

  @Get('barcode-reference/stats')
  @RequireAccess('pos', 'read')
  getBarcodeReferenceStats(@CurrentOrg() orgId: string) {
    return this.inventoryService.getBarcodeReferenceStats(orgId);
  }

  @Get('barcode-reference/:barcode')
  @RequireAccess('pos', 'read')
  getBarcodeReference(
    @CurrentOrg() orgId: string,
    @Param() { barcode }: BarcodeParamDto,
  ) {
    return this.inventoryService.getBarcodeReference(orgId, barcode);
  }

  @Post('barcode-reference/bulk-import')
  @RequireAccess('pos', 'manage')
  importBarcodeReference(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: ImportBarcodeReferenceDto,
  ) {
    assertOrgScope(user, 'pos', 'manage');
    return this.inventoryService.importBarcodeReference(orgId, dto);
  }

  @Post(':businessId/barcode-reference/sync')
  @RequireAccess('pos', 'manage')
  syncBusinessCatalogToBarcodeReference(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
  ) {
    assertEntityScope(user, 'pos', 'manage', { businessId });
    return this.inventoryService.syncBusinessCatalogToBarcodeReference(
      orgId,
      businessId,
    );
  }

  @Get(':businessId/products')
  @RequireAccess('pos', 'read')
  getProducts(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Query() query: InventoryProductsQueryDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.inventoryService.getProducts(orgId, businessId, query);
  }

  @Get(':businessId/low-stock')
  @RequireAccess('pos', 'read')
  getLowStockProducts(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.inventoryService.getLowStockProducts(orgId, businessId);
  }

  @Get(':businessId/transactions')
  @RequireAccess('pos', 'read')
  getTransactions(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Query() query: InventoryTransactionsQueryDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.inventoryService.getTransactions(orgId, businessId, {
      type: query.type,
      productId: query.productId,
      limit: query.limit ?? 100,
    });
  }

  @Get(':businessId/scan/:barcode')
  @RequireAccess('pos', 'read')
  scanBarcode(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, barcode }: BusinessBarcodeParamsDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.inventoryService.scanBarcode(orgId, businessId, barcode);
  }

  @Get(':businessId/barcode/:barcode')
  @RequireAccess('pos', 'read')
  getProductByBarcode(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, barcode }: BusinessBarcodeParamsDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.inventoryService.getProductByBarcode(
      orgId,
      businessId,
      barcode,
    );
  }

  @Get('product/:id')
  @RequireAccess('pos', 'read')
  async getProductById(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    const product = await this.inventoryService.getProductById(orgId, id);
    assertEntityScope(user, 'pos', 'read', { businessId: product.businessId });
    return product;
  }

  @Post(':businessId/products')
  @RequireAccess('pos', 'manage')
  createProduct(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CreateProductDto,
  ) {
    assertEntityScope(user, 'pos', 'manage', { businessId });
    return this.inventoryService.createProduct(orgId, businessId, dto);
  }

  @Post(':businessId/products/bulk-import')
  @RequireAccess('pos', 'manage')
  bulkImportProducts(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: BulkImportProductsDto,
  ) {
    assertEntityScope(user, 'pos', 'manage', { businessId });
    return this.inventoryService.bulkImportProducts(orgId, businessId, dto);
  }

  @Post(':businessId/products/copy')
  @RequireAccess('pos', 'manage')
  copyProducts(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CopyProductsDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    assertEntityScope(user, 'pos', 'manage', {
      businessId: dto.targetBusinessId,
    });
    return this.inventoryService.copyProducts(orgId, businessId, dto);
  }

  @Put('product/:id')
  @RequireAccess('pos', 'manage')
  async updateProduct(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: UpdateProductDto,
  ) {
    const existing = await this.inventoryService.getProductById(orgId, id);
    assertEntityScope(user, 'pos', 'manage', {
      businessId: existing.businessId,
    });
    return this.inventoryService.updateProduct(orgId, id, dto);
  }

  @Post(':businessId/adjust-stock')
  @RequireAccess('pos', 'operate')
  adjustStock(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: AdjustStockDto,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.inventoryService.adjustStock(orgId, businessId, dto);
  }
}
