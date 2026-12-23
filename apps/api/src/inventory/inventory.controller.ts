import {
  Controller,
  Get,
  Header,
  Headers,
  Post,
  Put,
  Param,
  Body,
  Query,
} from '@nestjs/common';
import {
  POS_CASHIER_TOKEN_HEADER,
  PosCashiersService,
} from '../pos/pos-cashiers.service.js';
import {
  maskProductCost,
  maskTransactionCost,
  shouldHideCostProfit,
} from './cost-visibility.util.js';
import { assertEntityScope } from '../auth/access-control.util.js';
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
import {
  BarcodeReferenceSyncQueryDto,
  InventoryProductsQueryDto,
  InventoryTransactionsQueryDto,
} from './dto/inventory-query.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { AdjustStockDto } from './dto/adjust-stock.dto.js';

@RequiresModule('pos')
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly cashiers: PosCashiersService,
  ) {}

  private async isCostHidden(
    orgId: string,
    businessId: string,
    user: AuthenticatedUser | undefined,
    cashierToken?: string,
  ): Promise<boolean> {
    const token = cashierToken?.trim();
    if (!token) {
      return shouldHideCostProfit(user, null);
    }
    const resolved = await this.cashiers.resolveOptionalCashier(
      orgId,
      businessId,
      token,
      false,
    );
    return shouldHideCostProfit(user, resolved.cashier);
  }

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

  @Get('barcode-reference/sync')
  @RequireAccess('pos', 'read')
  syncBarcodeReference(
    @CurrentOrg() orgId: string,
    @Query() query: BarcodeReferenceSyncQueryDto,
  ) {
    return this.inventoryService.syncBarcodeReference(orgId, query);
  }

  @Get('barcode-reference/:barcode')
  @RequireAccess('pos', 'read')
  getBarcodeReference(
    @CurrentOrg() orgId: string,
    @Param() { barcode }: BarcodeParamDto,
  ) {
    return this.inventoryService.getBarcodeReference(orgId, barcode);
  }

  @Get(':businessId/products')
  @RequireAccess('pos', 'read')
  async getProducts(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Query() query: InventoryProductsQueryDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    const [products, hideCost] = await Promise.all([
      this.inventoryService.getProducts(orgId, businessId, query),
      this.isCostHidden(orgId, businessId, user, cashierToken),
    ]);
    return hideCost ? products.map((p) => maskProductCost(p, true)) : products;
  }

  @Get(':businessId/low-stock')
  @RequireAccess('pos', 'read')
  async getLowStockProducts(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    const [products, hideCost] = await Promise.all([
      this.inventoryService.getLowStockProducts(orgId, businessId),
      this.isCostHidden(orgId, businessId, user, cashierToken),
    ]);
    return hideCost ? products.map((p) => maskProductCost(p, true)) : products;
  }

  @Get(':businessId/transactions')
  @RequireAccess('pos', 'read')
  async getTransactions(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Query() query: InventoryTransactionsQueryDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    const [txs, hideCost] = await Promise.all([
      this.inventoryService.getTransactions(orgId, businessId, {
        type: query.type,
        productId: query.productId,
        limit: query.limit ?? 100,
      }),
      this.isCostHidden(orgId, businessId, user, cashierToken),
    ]);
    return hideCost ? txs.map((tx) => maskTransactionCost(tx, true)) : txs;
  }

  @Get(':businessId/scan/:barcode')
  @RequireAccess('pos', 'read')
  async scanBarcode(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, barcode }: BusinessBarcodeParamsDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    const [res, hideCost] = await Promise.all([
      this.inventoryService.scanBarcode(orgId, businessId, barcode),
      this.isCostHidden(orgId, businessId, user, cashierToken),
    ]);
    if (hideCost && res.status === 'found_in_inventory') {
      return { ...res, product: maskProductCost(res.product, true) };
    }
    return res;
  }

  @Get(':businessId/barcode/:barcode')
  @RequireAccess('pos', 'read')
  async getProductByBarcode(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, barcode }: BusinessBarcodeParamsDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    const [product, hideCost] = await Promise.all([
      this.inventoryService.getProductByBarcode(orgId, businessId, barcode),
      this.isCostHidden(orgId, businessId, user, cashierToken),
    ]);
    return maskProductCost(product, hideCost);
  }

  @Get('product/:id')
  @RequireAccess('pos', 'read')
  async getProductById(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    const product = await this.inventoryService.getProductById(orgId, id);
    assertEntityScope(user, 'pos', 'read', { businessId: product.businessId });
    const hideCost = await this.isCostHidden(
      orgId,
      product.businessId,
      user,
      cashierToken,
    );
    return maskProductCost(product, hideCost);
  }

  @Post(':businessId/products')
  @RequireAccess('pos', 'manage')
  async createProduct(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CreateProductDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'manage', { businessId });
    const [product, hideCost] = await Promise.all([
      this.inventoryService.createProduct(orgId, businessId, dto),
      this.isCostHidden(orgId, businessId, user, cashierToken),
    ]);
    return maskProductCost(product, hideCost);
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
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    const existing = await this.inventoryService.getProductById(orgId, id);
    assertEntityScope(user, 'pos', 'manage', {
      businessId: existing.businessId,
    });
    const [product, hideCost] = await Promise.all([
      this.inventoryService.updateProduct(orgId, id, dto),
      this.isCostHidden(orgId, existing.businessId, user, cashierToken),
    ]);
    return maskProductCost(product, hideCost);
  }

  @Post('product/:id/generate-barcode')
  @RequireAccess('pos', 'manage')
  async generateProductBarcode(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    const existing = await this.inventoryService.getProductById(orgId, id);
    assertEntityScope(user, 'pos', 'manage', {
      businessId: existing.businessId,
    });
    const [product, hideCost] = await Promise.all([
      this.inventoryService.generateProductBarcode(orgId, id),
      this.isCostHidden(orgId, existing.businessId, user, cashierToken),
    ]);
    return maskProductCost(product, hideCost);
  }

  @Post(':businessId/adjust-stock')
  @RequireAccess('pos', 'operate')
  adjustStock(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: AdjustStockDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.inventoryService.adjustStock(orgId, businessId, dto, {
      cashierToken,
      user,
    });
  }
}
