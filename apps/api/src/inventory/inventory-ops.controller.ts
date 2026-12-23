import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  POS_CASHIER_TOKEN_HEADER,
  PosCashiersService,
} from '../pos/pos-cashiers.service.js';
import {
  maskAuditCost,
  maskStockReceivingCost,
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
import { BusinessIdParamDto } from '../common/dto/params.dto.js';
import {
  AddProductBarcodeDto,
  BusinessAuditParamDto,
  BusinessBarcodeIdParamDto,
  BusinessProductParamDto,
  CreateAuditSessionDto,
  CreateStockReceivingDto,
  CreateSupplierDto,
  SetProductBomDto,
  SupplierIdParamDto,
  TransferStockDto,
  UpdateSupplierDto,
  UpsertAuditCountsDto,
  UpsertWeightedBarcodeRuleDto,
} from './dto/inventory-ops.dto.js';
import { InventoryOpsService } from './inventory-ops.service.js';

@RequiresModule('pos')
@Controller('inventory')
export class InventoryOpsController {
  constructor(
    private readonly ops: InventoryOpsService,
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

  @Get('suppliers')
  @RequireAccess('pos', 'read')
  listSuppliers(
    @CurrentOrg() orgId: string,
    @Query('businessId') businessId?: string,
  ) {
    return this.ops.listSuppliers(orgId, businessId);
  }

  @Post('suppliers')
  @RequireAccess('pos', 'manage')
  createSupplier(@CurrentOrg() orgId: string, @Body() dto: CreateSupplierDto) {
    return this.ops.createSupplier(orgId, dto);
  }

  @Patch('suppliers/:id')
  @RequireAccess('pos', 'manage')
  updateSupplier(
    @CurrentOrg() orgId: string,
    @Param() { id }: SupplierIdParamDto,
    @Body() dto: UpdateSupplierDto,
  ) {
    return this.ops.updateSupplier(orgId, id, dto);
  }

  @Post('transfers')
  @RequireAccess('pos', 'manage')
  transferStock(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: TransferStockDto,
  ) {
    assertEntityScope(user, 'pos', 'manage', {
      businessId: dto.sourceBusinessId,
    });
    assertEntityScope(user, 'pos', 'manage', {
      businessId: dto.targetBusinessId,
    });
    return this.ops.transferStock(orgId, dto, user?.userId);
  }

  @Get(':businessId/receivings')
  @RequireAccess('pos', 'read')
  async listReceivings(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    const [items, hideCost] = await Promise.all([
      this.ops.listReceivings(orgId, businessId),
      this.isCostHidden(orgId, businessId, user, cashierToken),
    ]);
    return hideCost ? items.map((r) => maskStockReceivingCost(r, true)) : items;
  }

  @Post(':businessId/receivings')
  @RequireAccess('pos', 'operate')
  async createReceiving(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CreateStockReceivingDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    const [receiving, hideCost] = await Promise.all([
      this.ops.createStockReceiving(orgId, businessId, dto, user?.userId),
      this.isCostHidden(orgId, businessId, user, cashierToken),
    ]);
    return maskStockReceivingCost(receiving, hideCost);
  }

  @Get(':businessId/products/:productId/barcodes')
  @RequireAccess('pos', 'read')
  listBarcodes(
    @CurrentOrg() orgId: string,
    @Param() { businessId, productId }: BusinessProductParamDto,
  ) {
    return this.ops.listProductBarcodes(orgId, businessId, productId);
  }

  @Post(':businessId/products/:productId/barcodes')
  @RequireAccess('pos', 'manage')
  addBarcode(
    @CurrentOrg() orgId: string,
    @Param() { businessId, productId }: BusinessProductParamDto,
    @Body() dto: AddProductBarcodeDto,
  ) {
    return this.ops.addProductBarcode(orgId, businessId, productId, dto);
  }

  @Delete(':businessId/barcodes/:barcodeId')
  @RequireAccess('pos', 'manage')
  deleteBarcode(
    @CurrentOrg() orgId: string,
    @Param() { businessId, barcodeId }: BusinessBarcodeIdParamDto,
  ) {
    return this.ops.deleteProductBarcode(orgId, businessId, barcodeId);
  }

  @Get(':businessId/products/:productId/bom')
  @RequireAccess('pos', 'read')
  getBom(
    @CurrentOrg() orgId: string,
    @Param() { businessId, productId }: BusinessProductParamDto,
  ) {
    return this.ops.getProductBom(orgId, businessId, productId);
  }

  @Put(':businessId/products/:productId/bom')
  @RequireAccess('pos', 'manage')
  setBom(
    @CurrentOrg() orgId: string,
    @Param() { businessId, productId }: BusinessProductParamDto,
    @Body() dto: SetProductBomDto,
  ) {
    return this.ops.setProductBom(orgId, businessId, productId, dto);
  }

  @Get(':businessId/audits')
  @RequireAccess('pos', 'read')
  async listAudits(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    const [audits, hideCost] = await Promise.all([
      this.ops.listAuditSessions(orgId, businessId),
      this.isCostHidden(orgId, businessId, user, cashierToken),
    ]);
    return hideCost ? audits.map((a) => maskAuditCost(a, true)) : audits;
  }

  @Post(':businessId/audits')
  @RequireAccess('pos', 'operate')
  async createAudit(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CreateAuditSessionDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    const [audit, hideCost] = await Promise.all([
      this.ops.createAuditSession(orgId, businessId, dto, user?.userId),
      this.isCostHidden(orgId, businessId, user, cashierToken),
    ]);
    return maskAuditCost(audit, hideCost);
  }

  @Get(':businessId/audits/:sessionId')
  @RequireAccess('pos', 'read')
  async getAudit(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, sessionId }: BusinessAuditParamDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    const [audit, hideCost] = await Promise.all([
      this.ops.getAuditSession(orgId, businessId, sessionId),
      this.isCostHidden(orgId, businessId, user, cashierToken),
    ]);
    return maskAuditCost(audit, hideCost);
  }

  @Patch(':businessId/audits/:sessionId/counts')
  @RequireAccess('pos', 'operate')
  async updateAuditCounts(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, sessionId }: BusinessAuditParamDto,
    @Body() dto: UpsertAuditCountsDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    const [audit, hideCost] = await Promise.all([
      this.ops.upsertAuditCounts(orgId, businessId, sessionId, dto),
      this.isCostHidden(orgId, businessId, user, cashierToken),
    ]);
    return maskAuditCost(audit, hideCost);
  }

  @Post(':businessId/audits/:sessionId/confirm')
  @RequireAccess('pos', 'manage')
  async confirmAudit(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, sessionId }: BusinessAuditParamDto,
    @Headers(POS_CASHIER_TOKEN_HEADER) cashierToken?: string,
  ) {
    assertEntityScope(user, 'pos', 'manage', { businessId });
    const [audit, hideCost] = await Promise.all([
      this.ops.confirmAuditSession(orgId, businessId, sessionId, user?.userId),
      this.isCostHidden(orgId, businessId, user, cashierToken),
    ]);
    return maskAuditCost(audit, hideCost);
  }

  @Get(':businessId/weighted-barcode-rule')
  @RequireAccess('pos', 'read')
  getWeightedRule(
    @CurrentOrg() orgId: string,
    @Param() { businessId }: BusinessIdParamDto,
  ) {
    return this.ops.getWeightedBarcodeRule(orgId, businessId);
  }

  @Put(':businessId/weighted-barcode-rule')
  @RequireAccess('pos', 'manage')
  upsertWeightedRule(
    @CurrentOrg() orgId: string,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: UpsertWeightedBarcodeRuleDto,
  ) {
    return this.ops.upsertWeightedBarcodeRule(orgId, businessId, dto);
  }
}
