import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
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
  constructor(private readonly ops: InventoryOpsService) {}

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
  listReceivings(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
  ) {
    assertEntityScope(user, 'pos', 'read', { businessId });
    return this.ops.listReceivings(orgId, businessId);
  }

  @Post(':businessId/receivings')
  @RequireAccess('pos', 'operate')
  createReceiving(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CreateStockReceivingDto,
  ) {
    assertEntityScope(user, 'pos', 'operate', { businessId });
    return this.ops.createStockReceiving(orgId, businessId, dto, user?.userId);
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
  listAudits(
    @CurrentOrg() orgId: string,
    @Param() { businessId }: BusinessIdParamDto,
  ) {
    return this.ops.listAuditSessions(orgId, businessId);
  }

  @Post(':businessId/audits')
  @RequireAccess('pos', 'operate')
  createAudit(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId }: BusinessIdParamDto,
    @Body() dto: CreateAuditSessionDto,
  ) {
    return this.ops.createAuditSession(orgId, businessId, dto, user?.userId);
  }

  @Get(':businessId/audits/:sessionId')
  @RequireAccess('pos', 'read')
  getAudit(
    @CurrentOrg() orgId: string,
    @Param() { businessId, sessionId }: BusinessAuditParamDto,
  ) {
    return this.ops.getAuditSession(orgId, businessId, sessionId);
  }

  @Patch(':businessId/audits/:sessionId/counts')
  @RequireAccess('pos', 'operate')
  updateAuditCounts(
    @CurrentOrg() orgId: string,
    @Param() { businessId, sessionId }: BusinessAuditParamDto,
    @Body() dto: UpsertAuditCountsDto,
  ) {
    return this.ops.upsertAuditCounts(orgId, businessId, sessionId, dto);
  }

  @Post(':businessId/audits/:sessionId/confirm')
  @RequireAccess('pos', 'manage')
  confirmAudit(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { businessId, sessionId }: BusinessAuditParamDto,
  ) {
    return this.ops.confirmAuditSession(
      orgId,
      businessId,
      sessionId,
      user?.userId,
    );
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
