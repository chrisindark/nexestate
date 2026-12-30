import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { hashCacheKey } from '../cache/cache-key.util.js';
import { CacheService } from '../cache/cache.service.js';
import { runSequentially } from '../common/async.util.js';
import {
  computePayloadHash,
  maskIdProofValue,
  normalizeIdValue,
  PiiCryptoService,
} from '../common/crypto/pii-crypto.service.js';
import {
  addDaysYmd,
  daysInMonth,
  diffDaysBetween,
  formatYmd,
  getTodayKolkata,
  parseYmd,
  toYmdString,
} from '../common/date.util.js';
import {
  computeFolioBalance,
  computeStayNights,
  halfOpenStaysOverlap,
} from '../common/stay.util.js';
import { computeTaxBreakdown } from '../common/tax.util.js';
import type {
  LodgeCharge,
  LodgeChargeType,
  LodgeGuest,
  LodgeHousekeepingStatus,
  LodgeOperationalStatus,
  LodgePayment,
  LodgeReservation,
  LodgeReservationAuditAction,
  LodgeReservationAuditLog,
  LodgeReservationGuest,
  LodgeReservationGuestRole,
  LodgeReservationStatus,
  LodgeRoom,
  LodgeRoomCategory,
  LodgeSummary,
  RentPaymentMethod,
  Space,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import {
  CreateLodgeChargeDto,
  RecordLodgePaymentDto,
  ReverseLodgePaymentDto,
  VoidLodgeChargeDto,
} from './dto/folio.dto.js';
import { CreateLodgeGuestDto, UpdateLodgeGuestDto } from './dto/guest.dto.js';
import {
  AddLodgeReservationGuestDto,
  CancelReservationDto,
  CheckInReservationDto,
  CheckOutReservationDto,
  CreateLodgeReservationDto,
  ExtendLodgeReservationDto,
  RevertCheckInReservationDto,
  UpdateLodgeReservationDto,
} from './dto/reservation.dto.js';
import { ConfigureLodgeRoomDto, UpdateLodgeRoomDto } from './dto/room.dto.js';

type ActorInput = AuthenticatedUser | string | undefined;

@Injectable()
export class LodgeService {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly cache?: CacheService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly piiCrypto?: PiiCryptoService,
  ) {}

  private normalizeActor(actor: ActorInput): {
    userId: string | null;
    email: string | null;
    user: AuthenticatedUser | null;
  } {
    if (!actor) {
      return { userId: null, email: null, user: null };
    }
    if (typeof actor === 'string') {
      return { userId: actor, email: null, user: null };
    }
    return {
      userId: actor.userId ?? null,
      email: actor.email ?? null,
      user: actor,
    };
  }

  private async recordAuditLogInTx(
    client: pg.PoolClient,
    orgId: string,
    reservationId: string,
    action: LodgeReservationAuditAction,
    actor: ActorInput,
    reason?: string | null,
    changes: Record<string, unknown> = {},
  ): Promise<void> {
    const normalized = this.normalizeActor(actor);
    let actorName: string | null = null;
    let actorEmail = normalized.email;

    if (normalized.userId) {
      const memberRes = await client.query<{
        full_name: string | null;
        email: string | null;
      }>(
        `SELECT full_name, email
         FROM organization_members
         WHERE organization_id = $1 AND user_id = $2
         LIMIT 1;`,
        [orgId, normalized.userId],
      );
      if (memberRes.rows.length > 0) {
        actorName = memberRes.rows[0].full_name ?? null;
        actorEmail = actorEmail ?? memberRes.rows[0].email ?? null;
      }
    }

    const cleanReason = reason?.trim() || null;

    await client.query(
      `INSERT INTO lodge_reservation_audit_logs (
        id, organization_id, reservation_id, action,
        actor_user_id, actor_name, actor_email, reason, changes
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb);`,
      [
        `lral-${crypto.randomUUID().slice(0, 12)}`,
        orgId,
        reservationId,
        action,
        normalized.userId,
        actorName,
        actorEmail,
        cleanReason,
        JSON.stringify(changes),
      ],
    );

    if (this.audit) {
      await this.audit.record({
        client,
        category: 'operations',
        action: `lodge.reservation.${action}`,
        organizationId: orgId,
        user: normalized.user,
        actorUserId: normalized.userId,
        actorEmail,
        resourceType: 'lodge_reservation',
        resourceId: reservationId,
        metadata: {
          reason: cleanReason,
          changes,
        },
      });
    }
  }

  private asOptionalTimestamp(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.toISOString();
    return typeof value === 'string' ? value : null;
  }

  private asOptionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  private makeCode(prefix: string, ymd: string, seq: number): string {
    const ym = ymd.slice(0, 7).replace('-', '');
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `${prefix}-${ym}-${String(seq).padStart(4, '0')}-${suffix}`;
  }

  private mapRoomRow(row: Record<string, unknown>): LodgeRoom {
    const spaceIdentifier =
      this.asOptionalString(row.spaceIdentifier) ??
      this.asOptionalString(row.roomNumber) ??
      'Room';
    const spaceDisplayName =
      this.asOptionalString(row.spaceDisplayName) ??
      this.asOptionalString(row.roomName) ??
      spaceIdentifier;

    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      businessId: (row.businessId as string | null) ?? null,
      spaceId: (row.spaceId as string | null) ?? null,
      roomNumber: (row.roomNumber as string | null) ?? null,
      roomName: (row.roomName as string | null) ?? null,
      spaceIdentifier,
      spaceDisplayName,
      propertyId: (row.propertyId as string | null) ?? null,
      propertyName: (row.propertyName as string | null) ?? null,
      buildingId: (row.buildingId as string | null) ?? null,
      buildingName: (row.buildingName as string | null) ?? null,
      floorId: (row.floorId as string | null) ?? null,
      floorName: (row.floorName as string | null) ?? null,
      roomCategory: row.roomCategory as LodgeRoomCategory,
      bedCount: Number(row.bedCount ?? 1),
      maxOccupancy: Number(row.maxOccupancy ?? 2),
      baseNightlyRatePaise: Number(row.baseNightlyRatePaise ?? 0),
      isSellable: Boolean(row.isSellable),
      operationalStatus: row.operationalStatus as LodgeOperationalStatus,
      housekeepingStatus: row.housekeepingStatus as LodgeHousekeepingStatus,
      amenities: (row.amenities as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      activeReservationId: (row.activeReservationId as string | null) ?? null,
      activeGuestName: (row.activeGuestName as string | null) ?? null,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
    };
  }

  private mapGuestRow(row: Record<string, unknown>): LodgeGuest {
    const rawMasked = (row.idProofMasked as string | null) ?? null;
    const legacyRaw = (row.idProofNumber as string | null) ?? null;
    const idProofType = (row.idProofType as string | null) ?? null;
    const idProofMasked =
      rawMasked ??
      (legacyRaw ? maskIdProofValue(legacyRaw, idProofType) : null);
    const idProofLast4 =
      (row.idProofLast4 as string | null) ??
      (legacyRaw ? normalizeIdValue(legacyRaw).slice(-4) || null : null);
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      name: String(row.name),
      phone: (row.phone as string | null) ?? null,
      email: (row.email as string | null) ?? null,
      idProofType,
      idProofNumber: idProofMasked,
      idProofMasked,
      idProofLast4,
      hasIdProof: Boolean(idProofMasked || row.hasEncryptedId),
      address: (row.address as string | null) ?? null,
      nationality: (row.nationality as string | null) ?? null,
      taxId: (row.taxId as string | null) ?? null,
      taxStateName: (row.taxStateName as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      status: row.status as LodgeGuest['status'],
      totalStaysCount:
        row.totalStaysCount !== undefined
          ? Number(row.totalStaysCount)
          : undefined,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
    };
  }

  private mapChargeRow(row: Record<string, unknown>): LodgeCharge {
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      reservationId: String(row.reservationId),
      guestId: String(row.guestId),
      chargeDate: toYmdString(row.chargeDate as string | Date) ?? '',
      chargeType: row.chargeType as LodgeChargeType,
      description: String(row.description),
      quantity: Number(row.quantity ?? 1),
      unitAmountPaise: Number(row.unitAmountPaise ?? 0),
      totalPaise: Number(row.totalPaise ?? 0),
      sacCode: (row.sacCode as string | null) ?? null,
      gstRateBps: Number(row.gstRateBps ?? 0),
      taxInclusive: Boolean(row.taxInclusive),
      taxablePaise: Number(
        row.taxablePaise ?? Math.max(0, Number(row.totalPaise ?? 0)),
      ),
      cgstPaise: Number(row.cgstPaise ?? 0),
      sgstPaise: Number(row.sgstPaise ?? 0),
      igstPaise: Number(row.igstPaise ?? 0),
      taxPaise: Number(row.taxPaise ?? 0),
      status: row.status as LodgeCharge['status'],
      voidReason: (row.voidReason as string | null) ?? null,
      voidedAt: this.asOptionalTimestamp(row.voidedAt),
      voidedBy: (row.voidedBy as string | null) ?? null,
      replacesChargeId: (row.replacesChargeId as string | null) ?? null,
      sourceEvent: (row.sourceEvent as string | null) ?? null,
      createdBy: (row.createdBy as string | null) ?? null,
      createdAt: String(row.createdAt),
    };
  }

  private mapReservationGuestRow(
    row: Record<string, unknown>,
  ): LodgeReservationGuest {
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      reservationId: String(row.reservationId),
      guestId: String(row.guestId),
      isPrimary: Boolean(row.isPrimary),
      guestRole: row.guestRole as LodgeReservationGuestRole,
      notes: (row.notes as string | null) ?? null,
      addedBy: (row.addedBy as string | null) ?? null,
      createdAt: String(row.createdAt),
      guestName: String(row.guestName),
      guestPhone: (row.guestPhone as string | null) ?? null,
      guestEmail: (row.guestEmail as string | null) ?? null,
      idProofType: (row.idProofType as string | null) ?? null,
      idProofNumber:
        (row.idProofMasked as string | null) ??
        (typeof row.idProofNumber === 'string' && row.idProofNumber
          ? maskIdProofValue(
              row.idProofNumber,
              (row.idProofType as string | null) ?? null,
            )
          : null),
      idProofMasked:
        (row.idProofMasked as string | null) ??
        (typeof row.idProofNumber === 'string' && row.idProofNumber
          ? maskIdProofValue(
              row.idProofNumber,
              (row.idProofType as string | null) ?? null,
            )
          : null),
      idProofLast4:
        (row.idProofLast4 as string | null) ??
        (typeof row.idProofNumber === 'string' && row.idProofNumber
          ? normalizeIdValue(row.idProofNumber).slice(-4) || null
          : null),
      hasIdProof: Boolean(
        row.idProofMasked || row.idProofNumber || row.hasEncryptedId,
      ),
      nationality: (row.nationality as string | null) ?? null,
      address: (row.address as string | null) ?? null,
      documentCount:
        row.documentCount !== undefined ? Number(row.documentCount) : 0,
    };
  }

  private mapReservationAuditLogRow(
    row: Record<string, unknown>,
  ): LodgeReservationAuditLog {
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      reservationId: String(row.reservationId),
      action: row.action as LodgeReservationAuditAction,
      actorUserId: (row.actorUserId as string | null) ?? null,
      actorName: (row.actorName as string | null) ?? null,
      actorEmail: (row.actorEmail as string | null) ?? null,
      reason: (row.reason as string | null) ?? null,
      changes:
        row.changes && typeof row.changes === 'object'
          ? (row.changes as Record<string, unknown>)
          : {},
      createdAt:
        row.createdAt instanceof Date
          ? row.createdAt.toISOString()
          : String(row.createdAt),
    };
  }

  private mapPaymentRow(row: Record<string, unknown>): LodgePayment {
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      reservationId: String(row.reservationId),
      guestId: String(row.guestId),
      receiptNumber: String(row.receiptNumber),
      paymentDate: toYmdString(row.paymentDate as string | Date) ?? '',
      amountPaise: Number(row.amountPaise ?? 0),
      paymentMethod: row.paymentMethod as RentPaymentMethod,
      referenceNumber: (row.referenceNumber as string | null) ?? null,
      status: row.status as LodgePayment['status'],
      reversedAt: this.asOptionalTimestamp(row.reversedAt),
      reversalReason: (row.reversalReason as string | null) ?? null,
      reversedBy: (row.reversedBy as string | null) ?? null,
      recordedBy: (row.recordedBy as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      createdAt: String(row.createdAt),
    };
  }

  private mapReservationRow(row: Record<string, unknown>): LodgeReservation {
    const checkInDate = toYmdString(row.checkInDate as string | Date) ?? '';
    const checkOutDate = toYmdString(row.checkOutDate as string | Date) ?? '';
    const nights =
      checkInDate && checkOutDate
        ? computeStayNights(checkInDate, checkOutDate)
        : 1;
    const totalChargesPaise = Number(row.totalChargesPaise ?? 0);
    const totalPaymentsPaise = Number(row.totalPaymentsPaise ?? 0);

    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      reservationNumber: String(row.reservationNumber),
      roomId: String(row.roomId),
      spaceId: this.asOptionalString(row.spaceId),
      roomIdentifier: this.asOptionalString(row.roomIdentifier),
      roomDisplayName: this.asOptionalString(row.roomDisplayName),
      propertyName: this.asOptionalString(row.propertyName),
      guestId: String(row.guestId),
      guestName: this.asOptionalString(row.guestName),
      guestPhone: (row.guestPhone as string | null) ?? null,
      checkInDate,
      checkOutDate,
      nights,
      adultsCount: Number(row.adultsCount ?? 1),
      childrenCount: Number(row.childrenCount ?? 0),
      nightlyRatePaise: Number(row.nightlyRatePaise ?? 0),
      sacCode: (row.sacCode as string | null) ?? null,
      gstRateBps: Number(row.gstRateBps ?? 0),
      taxInclusive: Boolean(row.taxInclusive),
      status: row.status as LodgeReservationStatus,
      checkedInAt: this.asOptionalTimestamp(row.checkedInAt),
      checkedOutAt: this.asOptionalTimestamp(row.checkedOutAt),
      cancelledAt: this.asOptionalTimestamp(row.cancelledAt),
      cancellationReason: (row.cancellationReason as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      totalChargesPaise,
      totalPaymentsPaise,
      balanceDuePaise: totalChargesPaise - totalPaymentsPaise,
      registeredGuestsCount:
        row.registeredGuestsCount !== undefined
          ? Number(row.registeredGuestsCount)
          : undefined,
      missingGuestIdCount:
        row.missingGuestIdCount !== undefined
          ? Number(row.missingGuestIdCount)
          : undefined,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
    };
  }

  private async ensureRoomSellableForStay(
    room: {
      is_sellable: boolean;
      operational_status: string;
      housekeeping_status: string;
      max_occupancy: number;
    },
    adultsCount: number,
    childrenCount: number,
  ): Promise<void> {
    if (!room.is_sellable) {
      throw new ConflictException(
        'Selected lodge room is marked non-sellable.',
      );
    }
    if (
      room.operational_status === 'maintenance' ||
      room.housekeeping_status === 'out_of_order'
    ) {
      throw new ConflictException(
        'Selected lodge room is under maintenance or out of order.',
      );
    }
    if (adultsCount + childrenCount > Number(room.max_occupancy)) {
      throw new BadRequestException(
        `Guest count (${adultsCount + childrenCount}) exceeds room max occupancy (${room.max_occupancy}).`,
      );
    }
  }

  private async insertRoomTariffChargeInTx(
    client: pg.PoolClient,
    orgId: string,
    params: {
      reservationId: string;
      guestId: string;
      chargeDate: string;
      nights: number;
      nightlyRatePaise: number;
      reservationNumber: string;
      description?: string;
      sacCode?: string | null;
      gstRateBps?: number;
      taxInclusive?: boolean;
      replacesChargeId?: string | null;
      sourceEvent?: string | null;
      actorId?: string | null;
    },
  ): Promise<string | null> {
    const baseTotalPaise = params.nights * params.nightlyRatePaise;
    if (baseTotalPaise <= 0) return null;

    const sacCode = params.sacCode?.trim().toUpperCase() || null;
    const gstRateBps = Math.max(0, Math.round(params.gstRateBps ?? 0));
    const taxInclusive = Boolean(params.taxInclusive);

    let taxablePaise = baseTotalPaise;
    let cgstPaise = 0;
    let sgstPaise = 0;
    let igstPaise = 0;
    let taxPaise = 0;
    let totalPaise = baseTotalPaise;

    if (gstRateBps > 0) {
      const orgTaxRes = await client.query<{
        tax_registration_number: string | null;
        tax_state_name: string | null;
      }>(
        `SELECT tax_registration_number, tax_state_name
         FROM public.organizations WHERE id = $1 LIMIT 1;`,
        [orgId],
      );
      const guestTaxRes = await client.query<{
        tax_id: string | null;
        tax_state_name: string | null;
      }>(
        `SELECT tax_id, tax_state_name FROM public.lodge_guests
         WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
        [orgId, params.guestId],
      );
      const tax = computeTaxBreakdown({
        amountPaise: baseTotalPaise,
        gstRateBps,
        taxInclusive,
        supplierState: orgTaxRes.rows[0]?.tax_state_name ?? null,
        supplierTaxId: orgTaxRes.rows[0]?.tax_registration_number ?? null,
        recipientState: guestTaxRes.rows[0]?.tax_state_name ?? null,
        recipientTaxId: guestTaxRes.rows[0]?.tax_id ?? null,
      });
      taxablePaise = tax.taxablePaise;
      cgstPaise = tax.cgstPaise;
      sgstPaise = tax.sgstPaise;
      igstPaise = tax.igstPaise;
      taxPaise = tax.taxPaise;
      totalPaise = tax.totalPaise;
    }

    const chargeId = `lchg-${crypto.randomUUID().slice(0, 12)}`;
    await client.query(
      `INSERT INTO lodge_charges (
        id, organization_id, reservation_id, guest_id, charge_date, charge_type,
        description, quantity, unit_amount_paise, total_paise,
        sac_code, gst_rate_bps, tax_inclusive,
        taxable_paise, cgst_paise, sgst_paise, igst_paise, tax_paise,
        replaces_charge_id, source_event,
        status, created_by
      ) VALUES ($1, $2, $3, $4, $5, 'room_tariff', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, 'posted', $20);`,
      [
        chargeId,
        orgId,
        params.reservationId,
        params.guestId,
        params.chargeDate,
        params.description ??
          `Room tariff (${params.nights} night${params.nights === 1 ? '' : 's'}) — ${params.reservationNumber}`,
        params.nights,
        params.nightlyRatePaise,
        totalPaise,
        sacCode,
        gstRateBps,
        taxInclusive,
        taxablePaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        taxPaise,
        params.replacesChargeId ?? null,
        params.sourceEvent ?? null,
        params.actorId ?? null,
      ],
    );
    return chargeId;
  }

  async getUnconfiguredSpaces(orgId: string): Promise<Space[]> {
    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        s.id,
        s.organization_id AS "organizationId",
        s.floor_id AS "floorId",
        s.identifier,
        s.display_name AS "displayName",
        s.space_type AS "spaceType",
        s.status,
        s.area_sqft AS "areaSqFt",
        s.notes,
        f.name AS "floorName",
        b.id AS "buildingId",
        b.name AS "buildingName",
        p.id AS "propertyId",
        p.name AS "propertyName",
        s.created_at AS "createdAt",
        s.updated_at AS "updatedAt"
      FROM spaces s
      JOIN floors f ON f.id = s.floor_id
      JOIN buildings b ON b.id = f.building_id
      JOIN properties p ON p.id = b.property_id
      WHERE s.organization_id = $1
        AND s.space_type IN ('accommodation', 'lodge_room', 'dorm_bed')
        AND s.status != 'inactive'
        AND NOT EXISTS (
          SELECT 1 FROM lodge_rooms lr
          WHERE lr.organization_id = s.organization_id AND lr.space_id = s.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM dorm_rooms dr
          WHERE dr.organization_id = s.organization_id AND dr.space_id = s.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM business_space_assignments bsa
          WHERE bsa.organization_id = s.organization_id
            AND bsa.space_id = s.id
            AND bsa.status = 'active'
        )
        AND NOT EXISTS (
          SELECT 1 FROM lease_spaces ls
          JOIN leases l ON l.id = ls.lease_id
          WHERE ls.organization_id = s.organization_id
            AND ls.space_id = s.id
            AND ls.status = 'active'
            AND l.status = 'active'
        )
      ORDER BY p.name ASC, b.name ASC, f.sort_order ASC, s.identifier ASC;`,
      [orgId],
    );
    return res.rows as Space[];
  }

  async getRooms(
    orgId: string,
    filters?: {
      propertyId?: string;
      businessId?: string;
      buildingId?: string;
      floorId?: string;
      roomCategory?: LodgeRoomCategory;
      operationalStatus?: LodgeOperationalStatus;
      housekeepingStatus?: LodgeHousekeepingStatus;
      search?: string;
      updatedSince?: string;
    },
  ): Promise<LodgeRoom[]> {
    const where: string[] = [
      'lr.organization_id = $1',
      "(s.id IS NULL OR s.status != 'inactive')",
    ];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (filters?.propertyId) {
      where.push(`p.id = $${idx++}`);
      params.push(filters.propertyId);
    }
    if (filters?.businessId) {
      where.push(`lr.business_id = $${idx++}`);
      params.push(filters.businessId);
    }
    if (filters?.buildingId) {
      where.push(`b.id = $${idx++}`);
      params.push(filters.buildingId);
    }
    if (filters?.floorId) {
      where.push(`f.id = $${idx++}`);
      params.push(filters.floorId);
    }
    if (filters?.roomCategory) {
      where.push(`lr.room_category = $${idx++}`);
      params.push(filters.roomCategory);
    }
    if (filters?.operationalStatus) {
      where.push(`lr.operational_status = $${idx++}`);
      params.push(filters.operationalStatus);
    }
    if (filters?.housekeepingStatus) {
      where.push(`lr.housekeeping_status = $${idx++}`);
      params.push(filters.housekeepingStatus);
    }
    if (filters?.search?.trim()) {
      const q = `%${filters.search.trim()}%`;
      where.push(
        `(COALESCE(s.identifier, '') ILIKE $${idx} OR COALESCE(s.display_name, '') ILIKE $${idx} OR COALESCE(lr.room_number, '') ILIKE $${idx} OR COALESCE(lr.room_name, '') ILIKE $${idx} OR COALESCE(f.name, '') ILIKE $${idx} OR COALESCE(b.name, '') ILIKE $${idx})`,
      );
      params.push(q);
      idx += 1;
    }
    if (filters?.updatedSince?.trim()) {
      const dt = new Date(filters.updatedSince.trim());
      if (!Number.isNaN(dt.getTime())) {
        where.push(`lr.updated_at >= $${idx++}::timestamptz`);
        params.push(dt.toISOString());
      }
    }

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        lr.id,
        lr.organization_id AS "organizationId",
        lr.business_id AS "businessId",
        lr.space_id AS "spaceId",
        lr.room_number AS "roomNumber",
        lr.room_name AS "roomName",
        s.identifier AS "spaceIdentifier",
        s.display_name AS "spaceDisplayName",
        p.id AS "propertyId",
        p.name AS "propertyName",
        b.id AS "buildingId",
        b.name AS "buildingName",
        f.id AS "floorId",
        f.name AS "floorName",
        lr.room_category AS "roomCategory",
        lr.bed_count AS "bedCount",
        lr.max_occupancy AS "maxOccupancy",
        lr.base_nightly_rate_paise AS "baseNightlyRatePaise",
        lr.is_sellable AS "isSellable",
        lr.operational_status AS "operationalStatus",
        lr.housekeeping_status AS "housekeepingStatus",
        lr.amenities,
        lr.notes,
        active_res.id AS "activeReservationId",
        active_guest.name AS "activeGuestName",
        lr.created_at AS "createdAt",
        lr.updated_at AS "updatedAt"
      FROM lodge_rooms lr
      LEFT JOIN spaces s ON s.id = lr.space_id
      LEFT JOIN floors f ON f.id = s.floor_id
      LEFT JOIN buildings b ON b.id = f.building_id
      LEFT JOIN properties p ON p.id = b.property_id
      LEFT JOIN lodge_reservations active_res
        ON active_res.room_id = lr.id AND active_res.status = 'checked_in'
      LEFT JOIN lodge_guests active_guest
        ON active_guest.id = active_res.guest_id
      WHERE ${where.join(' AND ')}
      ORDER BY COALESCE(p.name, '') ASC, COALESCE(b.name, '') ASC, COALESCE(f.sort_order, 0) ASC, COALESCE(s.identifier, lr.room_number, lr.id) ASC;`,
      params,
    );

    return res.rows.map((r) => this.mapRoomRow(r));
  }

  async getRoomById(orgId: string, id: string): Promise<LodgeRoom> {
    const rooms = await this.getRooms(orgId);
    const found = rooms.find((r) => r.id === id);
    if (!found) {
      throw new NotFoundException(`Lodge room '${id}' not found.`);
    }
    return found;
  }

  async getAvailableRooms(
    orgId: string,
    checkInDate: string,
    checkOutDate: string,
    filters?: {
      propertyId?: string;
      buildingId?: string;
      floorId?: string;
      roomCategory?: LodgeRoomCategory;
      minOccupancy?: number;
      housekeepingStatus?: LodgeHousekeepingStatus;
      search?: string;
    },
  ): Promise<LodgeRoom[]> {
    computeStayNights(checkInDate, checkOutDate);
    const where: string[] = [
      'lr.organization_id = $1',
      "(s.id IS NULL OR s.status != 'inactive')",
      'lr.is_sellable = TRUE',
      "lr.operational_status != 'maintenance'",
      "lr.housekeeping_status != 'out_of_order'",
      `NOT EXISTS (
          SELECT 1
          FROM lodge_reservations res
          WHERE res.organization_id = lr.organization_id
            AND res.room_id = lr.id
            AND res.status IN ('confirmed', 'checked_in')
            AND res.check_in_date < $3::date
            AND res.check_out_date > $2::date
        )`,
    ];
    const params: unknown[] = [orgId, checkInDate, checkOutDate];
    let idx = 4;
    if (filters?.propertyId) {
      where.push(`p.id = $${idx++}`);
      params.push(filters.propertyId);
    }
    if (filters?.buildingId) {
      where.push(`b.id = $${idx++}`);
      params.push(filters.buildingId);
    }
    if (filters?.floorId) {
      where.push(`f.id = $${idx++}`);
      params.push(filters.floorId);
    }
    if (filters?.roomCategory) {
      where.push(`lr.room_category = $${idx++}`);
      params.push(filters.roomCategory);
    }
    if (filters?.minOccupancy) {
      where.push(`lr.max_occupancy >= $${idx++}`);
      params.push(filters.minOccupancy);
    }
    if (filters?.housekeepingStatus) {
      where.push(`lr.housekeeping_status = $${idx++}`);
      params.push(filters.housekeepingStatus);
    }
    if (filters?.search?.trim()) {
      const q = `%${filters.search.trim()}%`;
      where.push(
        `(COALESCE(s.identifier, '') ILIKE $${idx} OR COALESCE(s.display_name, '') ILIKE $${idx} OR COALESCE(lr.room_number, '') ILIKE $${idx} OR COALESCE(lr.room_name, '') ILIKE $${idx} OR COALESCE(f.name, '') ILIKE $${idx} OR COALESCE(b.name, '') ILIKE $${idx})`,
      );
      params.push(q);
      idx += 1;
    }

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        lr.id,
        lr.organization_id AS "organizationId",
        lr.business_id AS "businessId",
        lr.space_id AS "spaceId",
        lr.room_number AS "roomNumber",
        lr.room_name AS "roomName",
        s.identifier AS "spaceIdentifier",
        s.display_name AS "spaceDisplayName",
        p.id AS "propertyId",
        p.name AS "propertyName",
        b.id AS "buildingId",
        b.name AS "buildingName",
        f.id AS "floorId",
        f.name AS "floorName",
        lr.room_category AS "roomCategory",
        lr.bed_count AS "bedCount",
        lr.max_occupancy AS "maxOccupancy",
        lr.base_nightly_rate_paise AS "baseNightlyRatePaise",
        lr.is_sellable AS "isSellable",
        lr.operational_status AS "operationalStatus",
        lr.housekeeping_status AS "housekeepingStatus",
        lr.amenities,
        lr.notes,
        NULL::text AS "activeReservationId",
        NULL::text AS "activeGuestName",
        lr.created_at AS "createdAt",
        lr.updated_at AS "updatedAt"
      FROM lodge_rooms lr
      LEFT JOIN spaces s ON s.id = lr.space_id
      LEFT JOIN floors f ON f.id = s.floor_id
      LEFT JOIN buildings b ON b.id = f.building_id
      LEFT JOIN properties p ON p.id = b.property_id
      WHERE ${where.join(' AND ')}
      ORDER BY COALESCE(p.name, '') ASC, COALESCE(b.name, '') ASC, COALESCE(f.sort_order, 0) ASC, COALESCE(s.identifier, lr.room_number, lr.id) ASC;`,
      params,
    );

    return res.rows.map((r) => this.mapRoomRow(r));
  }

  async getFloorAvailability(
    orgId: string,
    query?: {
      checkInDate?: string;
      checkOutDate?: string;
      propertyId?: string;
      buildingId?: string;
    },
  ) {
    const checkIn = query?.checkInDate ?? getTodayKolkata();
    const checkOut = query?.checkOutDate ?? addDaysYmd(checkIn, 1);
    computeStayNights(checkIn, checkOut);

    const where: string[] = [
      'lr.organization_id = $1',
      "(s.id IS NULL OR s.status != 'inactive')",
    ];
    const params: unknown[] = [orgId, checkIn, checkOut];
    let idx = 4;
    if (query?.propertyId) {
      where.push(`p.id = $${idx++}`);
      params.push(query.propertyId);
    }
    if (query?.buildingId) {
      where.push(`b.id = $${idx++}`);
      params.push(query.buildingId);
    }

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        lr.business_id AS "businessId",
        p.id AS "propertyId",
        COALESCE(p.name, 'Standalone Lodge') AS "propertyName",
        b.id AS "buildingId",
        COALESCE(b.name, 'Standalone') AS "buildingName",
        f.id AS "floorId",
        COALESCE(f.name, 'Unassigned Floor') AS "floorName",
        COALESCE(f.sort_order, 0) AS "sortOrder",
        COUNT(*)::int AS total,
        COUNT(*) FILTER (
          WHERE lr.is_sellable = TRUE
            AND lr.operational_status != 'maintenance'
            AND lr.housekeeping_status != 'out_of_order'
            AND NOT EXISTS (
              SELECT 1 FROM lodge_reservations res
              WHERE res.organization_id = lr.organization_id
                AND res.room_id = lr.id
                AND res.status IN ('confirmed', 'checked_in')
                AND res.check_in_date < $3::date
                AND res.check_out_date > $2::date
            )
        )::int AS available,
        COUNT(*) FILTER (
          WHERE lr.is_sellable = TRUE
            AND lr.operational_status != 'maintenance'
            AND lr.housekeeping_status = 'clean'
            AND NOT EXISTS (
              SELECT 1 FROM lodge_reservations res
              WHERE res.organization_id = lr.organization_id
                AND res.room_id = lr.id
                AND res.status IN ('confirmed', 'checked_in')
                AND res.check_in_date < $3::date
                AND res.check_out_date > $2::date
            )
        )::int AS "cleanAvailable",
        COUNT(*) FILTER (WHERE lr.operational_status = 'occupied')::int AS occupied,
        COUNT(*) FILTER (WHERE lr.housekeeping_status = 'dirty')::int AS dirty,
        COUNT(*) FILTER (WHERE lr.operational_status = 'maintenance' OR lr.housekeeping_status = 'out_of_order')::int AS maintenance
      FROM lodge_rooms lr
      LEFT JOIN spaces s ON s.id = lr.space_id
      LEFT JOIN floors f ON f.id = s.floor_id
      LEFT JOIN buildings b ON b.id = f.building_id
      LEFT JOIN properties p ON p.id = b.property_id
      WHERE ${where.join(' AND ')}
      GROUP BY lr.business_id, p.id, p.name, b.id, b.name, f.id, f.name, f.sort_order
      ORDER BY "propertyName" ASC, "buildingName" ASC, "sortOrder" ASC, "floorName" ASC;`,
      params,
    );

    return res.rows.map((r) => ({
      businessId: (r.businessId as string | null) ?? null,
      propertyId: (r.propertyId as string | null) ?? null,
      propertyName: String(r.propertyName),
      buildingId: (r.buildingId as string | null) ?? null,
      buildingName: String(r.buildingName),
      floorId: (r.floorId as string | null) ?? null,
      floorName: String(r.floorName),
      total: Number(r.total ?? 0),
      available: Number(r.available ?? 0),
      cleanAvailable: Number(r.cleanAvailable ?? 0),
      occupied: Number(r.occupied ?? 0),
      dirty: Number(r.dirty ?? 0),
      maintenance: Number(r.maintenance ?? 0),
    }));
  }

  private async validateBusinessInTx(
    client: pg.PoolClient,
    orgId: string,
    businessId: string,
  ): Promise<void> {
    const bizRes = await client.query<{ id: string }>(
      `SELECT id FROM businesses WHERE organization_id = $1 AND id = $2 AND status != 'inactive';`,
      [orgId, businessId],
    );
    if (bizRes.rows.length === 0) {
      throw new NotFoundException(`Business '${businessId}' not found.`);
    }
  }

  private async assertSpaceLinkableInTx(
    client: pg.PoolClient,
    orgId: string,
    spaceId: string,
    excludeRoomId?: string,
  ): Promise<void> {
    const spaceRes = await client.query<{
      id: string;
      space_type: string;
      status: string;
    }>(
      `SELECT id, space_type, status FROM spaces WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
      [orgId, spaceId],
    );
    if (spaceRes.rows.length === 0) {
      throw new NotFoundException(`Space '${spaceId}' not found.`);
    }
    const sp = spaceRes.rows[0];
    if (sp.status === 'inactive') {
      throw new ConflictException(
        'Cannot link an inactive space to a lodge room.',
      );
    }
    if (!['accommodation', 'lodge_room', 'dorm_bed'].includes(sp.space_type)) {
      throw new BadRequestException(
        `Space '${spaceId}' has type '${sp.space_type}'; expected 'accommodation'.`,
      );
    }

    const lodgeExisting = await client.query<{ id: string }>(
      `SELECT id FROM lodge_rooms
       WHERE organization_id = $1
         AND space_id = $2
         AND ($3::varchar IS NULL OR id != $3)
       LIMIT 1;`,
      [orgId, spaceId, excludeRoomId ?? null],
    );
    if (lodgeExisting.rows.length > 0) {
      throw new ConflictException(
        'This space is already configured as a lodge room.',
      );
    }

    const dormExisting = await client.query<{ id: string }>(
      `SELECT id FROM dorm_rooms
       WHERE organization_id = $1 AND space_id = $2
       LIMIT 1;`,
      [orgId, spaceId],
    );
    if (dormExisting.rows.length > 0) {
      throw new ConflictException(
        'This space is already configured as a dormitory room.',
      );
    }

    const bizAssign = await client.query(
      `SELECT 1 FROM business_space_assignments
       WHERE organization_id = $1 AND space_id = $2 AND status = 'active'
       LIMIT 1;`,
      [orgId, spaceId],
    );
    if (bizAssign.rows.length > 0) {
      throw new ConflictException(
        'This space is actively assigned to a business. Release that assignment first.',
      );
    }

    const leaseRes = await client.query(
      `SELECT 1 FROM lease_spaces ls
       JOIN leases l ON l.id = ls.lease_id
       WHERE ls.organization_id = $1
         AND ls.space_id = $2
         AND ls.status = 'active'
         AND l.status = 'active'
       LIMIT 1;`,
      [orgId, spaceId],
    );
    if (leaseRes.rows.length > 0) {
      throw new ConflictException(
        'This space is allocated to an active lease. End the lease first.',
      );
    }
  }

  private async releaseSpaceInTx(
    client: pg.PoolClient,
    orgId: string,
    spaceId: string,
  ): Promise<void> {
    await client.query(
      `UPDATE spaces SET status = 'available', updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $1 AND id = $2 AND status != 'inactive';`,
      [orgId, spaceId],
    );
  }

  private async syncSpaceStatusInTx(
    client: pg.PoolClient,
    orgId: string,
    spaceId: string,
    opStatus: LodgeOperationalStatus,
    hkStatus: LodgeHousekeepingStatus,
  ): Promise<void> {
    const nextStatus =
      opStatus === 'maintenance' || hkStatus === 'out_of_order'
        ? 'maintenance'
        : 'available';
    await client.query(
      `UPDATE spaces SET status = $1, updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $2 AND id = $3 AND status != 'inactive';`,
      [nextStatus, orgId, spaceId],
    );
  }

  async configureRoom(
    orgId: string,
    dto: ConfigureLodgeRoomDto,
  ): Promise<LodgeRoom> {
    if (!dto.spaceId?.trim() && !dto.roomNumber?.trim()) {
      throw new BadRequestException(
        'Either spaceId or roomNumber is required.',
      );
    }

    const roomId = await this.db.tenantTransaction(orgId, async (client) => {
      const spaceId = dto.spaceId?.trim() || null;
      const roomNumber = dto.roomNumber?.trim() || null;
      const roomName = dto.roomName?.trim() || null;
      const businessId = dto.businessId?.trim() || null;

      if (businessId) {
        await this.validateBusinessInTx(client, orgId, businessId);
      }

      if (spaceId) {
        await this.assertSpaceLinkableInTx(client, orgId, spaceId);
      } else if (roomNumber) {
        const dupRes = await client.query<{ id: string }>(
          `SELECT id FROM lodge_rooms
           WHERE organization_id = $1 AND space_id IS NULL AND room_number = $2;`,
          [orgId, roomNumber],
        );
        if (dupRes.rows.length > 0) {
          throw new ConflictException(
            `Standalone lodge room '${roomNumber}' already exists.`,
          );
        }
      }

      const id = `lrm-${crypto.randomUUID().slice(0, 12)}`;
      const opStatus = dto.operationalStatus ?? 'available';
      const hkStatus = dto.housekeepingStatus ?? 'clean';

      await client.query(
        `INSERT INTO lodge_rooms (
          id, organization_id, business_id, space_id, room_number, room_name,
          room_category, bed_count, max_occupancy,
          base_nightly_rate_paise, is_sellable, operational_status, housekeeping_status,
          amenities, notes
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15);`,
        [
          id,
          orgId,
          businessId,
          spaceId,
          roomNumber,
          roomName,
          dto.roomCategory ?? 'standard',
          dto.bedCount ?? 1,
          dto.maxOccupancy ?? 2,
          dto.baseNightlyRatePaise,
          dto.isSellable ?? true,
          opStatus,
          hkStatus,
          dto.amenities?.trim() || null,
          dto.notes?.trim() || null,
        ],
      );

      if (spaceId) {
        await this.syncSpaceStatusInTx(
          client,
          orgId,
          spaceId,
          opStatus,
          hkStatus,
        );
      }

      return id;
    });

    return this.getRoomById(orgId, roomId);
  }

  async updateRoom(
    orgId: string,
    id: string,
    dto: UpdateLodgeRoomDto,
  ): Promise<LodgeRoom> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const existingRes = await client.query<{
        id: string;
        business_id: string | null;
        space_id: string | null;
        operational_status: LodgeOperationalStatus;
        housekeeping_status: LodgeHousekeepingStatus;
      }>(
        `SELECT id, business_id, space_id, operational_status, housekeeping_status
         FROM lodge_rooms
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, id],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundException(`Lodge room '${id}' not found.`);
      }
      const existing = existingRes.rows[0];

      if (
        dto.operationalStatus &&
        dto.operationalStatus !== existing.operational_status
      ) {
        const activeStay = await client.query(
          `SELECT id FROM lodge_reservations
           WHERE organization_id = $1 AND room_id = $2 AND status = 'checked_in'
           LIMIT 1;`,
          [orgId, id],
        );
        if (
          activeStay.rows.length > 0 &&
          dto.operationalStatus !== 'occupied'
        ) {
          throw new ConflictException(
            'Cannot change operational status away from occupied while a guest is checked in.',
          );
        }
      }

      const nextSpaceId =
        dto.spaceId === undefined
          ? existing.space_id
          : dto.spaceId?.trim() || null;
      const nextBusinessId =
        dto.businessId === undefined
          ? existing.business_id
          : dto.businessId?.trim() || null;
      const spaceChanged = nextSpaceId !== existing.space_id;
      const businessChanged = nextBusinessId !== existing.business_id;

      if (spaceChanged) {
        const activeRes = await client.query(
          `SELECT id FROM lodge_reservations
           WHERE organization_id = $1
             AND room_id = $2
             AND status IN ('confirmed', 'checked_in')
           LIMIT 1;`,
          [orgId, id],
        );
        if (activeRes.rows.length > 0) {
          throw new ConflictException(
            'Cannot change or unlink the room space while it has confirmed or in-house reservations.',
          );
        }
        if (nextSpaceId) {
          await this.assertSpaceLinkableInTx(client, orgId, nextSpaceId, id);
        }
      }
      if (businessChanged && nextBusinessId) {
        await this.validateBusinessInTx(client, orgId, nextBusinessId);
      }

      const fields: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      if (dto.spaceId !== undefined) {
        fields.push(`space_id = $${idx++}`);
        values.push(nextSpaceId);
      }
      if (dto.businessId !== undefined) {
        fields.push(`business_id = $${idx++}`);
        values.push(nextBusinessId);
      }
      if (dto.roomNumber !== undefined) {
        fields.push(`room_number = $${idx++}`);
        values.push(dto.roomNumber?.trim() || null);
      }
      if (dto.roomName !== undefined) {
        fields.push(`room_name = $${idx++}`);
        values.push(dto.roomName?.trim() || null);
      }
      if (dto.roomCategory !== undefined) {
        fields.push(`room_category = $${idx++}`);
        values.push(dto.roomCategory);
      }
      if (dto.bedCount !== undefined) {
        fields.push(`bed_count = $${idx++}`);
        values.push(dto.bedCount);
      }
      if (dto.maxOccupancy !== undefined) {
        fields.push(`max_occupancy = $${idx++}`);
        values.push(dto.maxOccupancy);
      }
      if (dto.baseNightlyRatePaise !== undefined) {
        fields.push(`base_nightly_rate_paise = $${idx++}`);
        values.push(dto.baseNightlyRatePaise);
      }
      if (dto.isSellable !== undefined) {
        fields.push(`is_sellable = $${idx++}`);
        values.push(dto.isSellable);
      }
      if (dto.operationalStatus !== undefined) {
        fields.push(`operational_status = $${idx++}`);
        values.push(dto.operationalStatus);
      }
      if (dto.housekeepingStatus !== undefined) {
        fields.push(`housekeeping_status = $${idx++}`);
        values.push(dto.housekeepingStatus);
      }
      if (dto.amenities !== undefined) {
        fields.push(`amenities = $${idx++}`);
        values.push(dto.amenities?.trim() || null);
      }
      if (dto.notes !== undefined) {
        fields.push(`notes = $${idx++}`);
        values.push(dto.notes?.trim() || null);
      }

      if (fields.length > 0) {
        fields.push('updated_at = CURRENT_TIMESTAMP');
        values.push(orgId, id);
        await client.query(
          `UPDATE lodge_rooms
           SET ${fields.join(', ')}
           WHERE organization_id = $${idx++} AND id = $${idx++};`,
          values,
        );
      }

      const nextOp = dto.operationalStatus ?? existing.operational_status;
      const nextHk = dto.housekeepingStatus ?? existing.housekeeping_status;
      if (spaceChanged && existing.space_id) {
        await this.releaseSpaceInTx(client, orgId, existing.space_id);
      }
      if (nextSpaceId && nextOp !== 'occupied') {
        await this.syncSpaceStatusInTx(
          client,
          orgId,
          nextSpaceId,
          nextOp,
          nextHk,
        );
      }
    });

    return this.getRoomById(orgId, id);
  }

  async deleteRoom(orgId: string, id: string): Promise<void> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const roomRes = await client.query<{
        id: string;
        space_id: string | null;
      }>(
        `SELECT id, space_id FROM lodge_rooms
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, id],
      );
      if (roomRes.rows.length === 0) {
        throw new NotFoundException(`Lodge room '${id}' not found.`);
      }
      const reservationRes = await client.query(
        `SELECT 1 FROM lodge_reservations
         WHERE organization_id = $1 AND room_id = $2
         LIMIT 1;`,
        [orgId, id],
      );
      if (reservationRes.rows.length > 0) {
        throw new ConflictException(
          'Cannot delete this room because it has reservation records that must be preserved.',
        );
      }
      const spaceId = roomRes.rows[0].space_id;
      await client.query(
        `DELETE FROM lodge_rooms WHERE organization_id = $1 AND id = $2;`,
        [orgId, id],
      );
      if (spaceId) {
        await this.releaseSpaceInTx(client, orgId, spaceId);
      }
    });
  }

  async getGuests(
    orgId: string,
    search?: string,
    scope?: { businessIds: 'all' | string[]; propertyIds: 'all' | string[] },
    updatedSince?: string,
  ): Promise<LodgeGuest[]> {
    const where: string[] = ['g.organization_id = $1'];
    const params: unknown[] = [orgId];
    if (search?.trim()) {
      const trimmed = search.trim();
      const norm = normalizeIdValue(trimmed);
      const orClauses = [
        `g.name ILIKE $${params.length + 1}`,
        `COALESCE(g.phone, '') ILIKE $${params.length + 1}`,
      ];
      params.push(`%${trimmed}%`);
      if (this.piiCrypto && norm.length >= 6) {
        orClauses.push(`g.id_proof_hash = $${params.length + 1}`);
        params.push(this.piiCrypto.hashForLookup(norm));
      }
      if (norm.length === 4 && /\d/.test(norm)) {
        orClauses.push(`g.id_proof_last4 = $${params.length + 1}`);
        params.push(norm);
      }
      where.push(`(${orClauses.join(' OR ')})`);
    }
    if (updatedSince?.trim()) {
      const dt = new Date(updatedSince.trim());
      if (!Number.isNaN(dt.getTime())) {
        where.push(`g.updated_at >= $${params.length + 1}::timestamptz`);
        params.push(dt.toISOString());
      }
    }

    if (scope && (scope.businessIds !== 'all' || scope.propertyIds !== 'all')) {
      const parts: string[] = [];
      if (scope.businessIds === 'all') {
        parts.push('lrm.business_id IS NOT NULL');
      } else if (scope.businessIds.length > 0) {
        parts.push(`lrm.business_id = ANY($${params.length + 1}::text[])`);
        params.push(scope.businessIds);
      }
      if (scope.propertyIds === 'all') {
        parts.push('b.property_id IS NOT NULL');
      } else if (scope.propertyIds.length > 0) {
        parts.push(`b.property_id = ANY($${params.length + 1}::text[])`);
        params.push(scope.propertyIds);
      }
      if (parts.length === 0) return [];
      where.push(`EXISTS (
        SELECT 1
        FROM lodge_reservations lr
        JOIN lodge_rooms lrm ON lrm.id = lr.room_id
        LEFT JOIN spaces sp ON sp.id = lrm.space_id
        LEFT JOIN floors fl ON fl.id = sp.floor_id
        LEFT JOIN buildings b ON b.id = fl.building_id
        WHERE lr.guest_id = g.id
          AND lr.organization_id = g.organization_id
          AND (${parts.join(' OR ')})
      )`);
    }

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        g.id,
        g.organization_id AS "organizationId",
        g.name,
        g.phone,
        g.email,
        g.id_proof_type AS "idProofType",
        g.id_proof_masked AS "idProofMasked",
        g.id_proof_last4 AS "idProofLast4",
        (g.id_proof_encrypted IS NOT NULL OR g.id_proof_number IS NOT NULL) AS "hasEncryptedId",
        g.id_proof_number AS "idProofNumber",
        g.address,
        g.nationality,
        g.tax_id AS "taxId",
        g.tax_state_name AS "taxStateName",
        g.notes,
        g.status,
        g.created_at AS "createdAt",
        g.updated_at AS "updatedAt",
        COUNT(r.id) FILTER (WHERE r.status IN ('checked_in', 'checked_out'))::int AS "totalStaysCount"
      FROM lodge_guests g
      LEFT JOIN lodge_reservations r ON r.guest_id = g.id
      WHERE ${where.join(' AND ')}
      GROUP BY g.id
      ORDER BY g.created_at DESC, g.name ASC;`,
      params,
    );

    return res.rows.map((r) => this.mapGuestRow(r));
  }

  async createGuest(
    orgId: string,
    dto: CreateLodgeGuestDto,
  ): Promise<LodgeGuest> {
    const idempotencyKey = dto.clientIdempotencyKey?.trim() || null;
    const payloadHash = idempotencyKey
      ? computePayloadHash({
          name: dto.name.trim(),
          phone: dto.phone?.trim() || null,
          idProofType: dto.idProofType?.trim() || null,
          idProofLast4: dto.idProofNumber
            ? normalizeIdValue(dto.idProofNumber).slice(-4)
            : null,
        })
      : null;

    if (idempotencyKey) {
      const existingRes = await this.db.tenantQuery(
        orgId,
        `SELECT id, organization_id AS "organizationId", name, phone, email,
                id_proof_type AS "idProofType", id_proof_masked AS "idProofMasked",
                id_proof_last4 AS "idProofLast4",
                (id_proof_encrypted IS NOT NULL OR id_proof_number IS NOT NULL) AS "hasEncryptedId",
                id_proof_number AS "idProofNumber",
                address, nationality, tax_id AS "taxId", tax_state_name AS "taxStateName",
                notes, status, client_idempotency_payload_hash AS "payloadHash",
                created_at AS "createdAt", updated_at AS "updatedAt"
         FROM lodge_guests
         WHERE organization_id = $1 AND client_idempotency_key = $2
         LIMIT 1;`,
        [orgId, idempotencyKey],
      );
      if (existingRes.rows[0]) {
        if (
          existingRes.rows[0].payloadHash &&
          existingRes.rows[0].payloadHash !== payloadHash
        ) {
          throw new ConflictException(
            'This idempotency key was already used for a different guest payload.',
          );
        }
        return this.mapGuestRow({ ...existingRes.rows[0], totalStaysCount: 0 });
      }
    }

    const rawId = dto.idProofNumber?.trim() || null;
    const idProofType = dto.idProofType?.trim() || null;
    const enc =
      rawId && this.piiCrypto
        ? this.piiCrypto.encryptId(rawId, idProofType)
        : null;

    const id = `lgst-${crypto.randomUUID().slice(0, 12)}`;
    const res = await this.db.tenantQuery(
      orgId,
      `INSERT INTO lodge_guests (
        id, organization_id, name, phone, email, id_proof_type, id_proof_number,
        id_proof_encrypted, id_proof_masked, id_proof_hash, id_proof_last4, id_key_version,
        address, nationality, tax_id, tax_state_name, notes,
        client_idempotency_key, client_idempotency_payload_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
      RETURNING id, organization_id AS "organizationId", name, phone, email,
                id_proof_type AS "idProofType", id_proof_masked AS "idProofMasked",
                id_proof_last4 AS "idProofLast4",
                (id_proof_encrypted IS NOT NULL OR id_proof_number IS NOT NULL) AS "hasEncryptedId",
                id_proof_number AS "idProofNumber",
                address, nationality, tax_id AS "taxId", tax_state_name AS "taxStateName",
                notes, status,
                created_at AS "createdAt", updated_at AS "updatedAt";`,
      [
        id,
        orgId,
        dto.name.trim(),
        dto.phone?.trim() || null,
        dto.email?.trim() || null,
        idProofType,
        enc ? null : rawId,
        enc?.encrypted ?? null,
        enc?.masked ?? (rawId ? maskIdProofValue(rawId, idProofType) : null),
        enc?.hash ?? null,
        enc?.last4 ?? (rawId ? normalizeIdValue(rawId).slice(-4) : null),
        enc?.keyVersion ?? 1,
        dto.address?.trim() || null,
        dto.nationality?.trim() || null,
        dto.taxId?.trim().toUpperCase() || null,
        dto.taxStateName?.trim() || null,
        dto.notes?.trim() || null,
        idempotencyKey,
        payloadHash,
      ],
    );
    return this.mapGuestRow({ ...res.rows[0], totalStaysCount: 0 });
  }

  async revealGuestId(
    orgId: string,
    id: string,
    reason: string,
    user?: AuthenticatedUser,
  ): Promise<{
    idProofType: string | null;
    idProofNumber: string | null;
    idProofMasked: string | null;
    revealedAt: string;
  }> {
    const res = await this.db.tenantQuery<{
      id_proof_type: string | null;
      id_proof_encrypted: string | null;
      id_proof_masked: string | null;
      id_proof_last4: string | null;
      id_proof_number: string | null;
    }>(
      orgId,
      `SELECT id_proof_type, id_proof_encrypted, id_proof_masked, id_proof_last4, id_proof_number
       FROM lodge_guests
       WHERE organization_id = $1 AND id = $2
       LIMIT 1;`,
      [orgId, id],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException(`Lodge guest '${id}' not found.`);
    }
    const plaintext = row.id_proof_encrypted
      ? this.piiCrypto
        ? this.piiCrypto.decryptId(row.id_proof_encrypted)
        : null
      : (row.id_proof_number ?? null);

    if (this.audit) {
      await this.audit.record({
        category: 'document',
        action: 'pii.id_revealed',
        organizationId: orgId,
        user: user ?? null,
        resourceType: 'lodge_guest',
        resourceId: id,
        metadata: {
          reason: reason.trim(),
          idProofType: row.id_proof_type,
          last4: row.id_proof_last4,
        },
      });
    }

    return {
      idProofType: row.id_proof_type,
      idProofNumber: plaintext,
      idProofMasked:
        row.id_proof_masked ??
        (plaintext ? maskIdProofValue(plaintext, row.id_proof_type) : null),
      revealedAt: new Date().toISOString(),
    };
  }

  async updateGuest(
    orgId: string,
    id: string,
    dto: UpdateLodgeGuestDto,
  ): Promise<LodgeGuest> {
    let effectiveIdProofType = dto.idProofType ?? null;
    if (dto.idProofNumber !== undefined && dto.idProofType === undefined) {
      const existingTypeRes = await this.db.tenantQuery<{
        id_proof_type: string | null;
      }>(
        orgId,
        `SELECT id_proof_type FROM lodge_guests
         WHERE organization_id = $1 AND id = $2
         LIMIT 1;`,
        [orgId, id],
      );
      effectiveIdProofType = existingTypeRes.rows[0]?.id_proof_type ?? null;
    }
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (dto.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(dto.name.trim());
    }
    if (dto.phone !== undefined) {
      fields.push(`phone = $${idx++}`);
      values.push(dto.phone?.trim() || null);
    }
    if (dto.email !== undefined) {
      fields.push(`email = $${idx++}`);
      values.push(dto.email?.trim() || null);
    }
    if (dto.idProofType !== undefined) {
      fields.push(`id_proof_type = $${idx++}`);
      values.push(dto.idProofType?.trim() || null);
    }
    if (dto.idProofNumber !== undefined) {
      const rawId = dto.idProofNumber?.trim() || null;
      if (!rawId) {
        fields.push(
          `id_proof_number = NULL`,
          `id_proof_encrypted = NULL`,
          `id_proof_masked = NULL`,
          `id_proof_hash = NULL`,
          `id_proof_last4 = NULL`,
        );
      } else if (this.piiCrypto) {
        const enc = this.piiCrypto.encryptId(rawId, effectiveIdProofType);
        fields.push(`id_proof_number = NULL`);
        fields.push(`id_proof_encrypted = $${idx++}`);
        values.push(enc.encrypted);
        fields.push(`id_proof_masked = $${idx++}`);
        values.push(enc.masked);
        fields.push(`id_proof_hash = $${idx++}`);
        values.push(enc.hash);
        fields.push(`id_proof_last4 = $${idx++}`);
        values.push(enc.last4);
        fields.push(`id_key_version = $${idx++}`);
        values.push(enc.keyVersion);
      } else {
        fields.push(`id_proof_number = $${idx++}`);
        values.push(rawId);
        fields.push(`id_proof_masked = $${idx++}`);
        values.push(maskIdProofValue(rawId, effectiveIdProofType));
        fields.push(`id_proof_last4 = $${idx++}`);
        values.push(normalizeIdValue(rawId).slice(-4));
      }
    }
    if (dto.address !== undefined) {
      fields.push(`address = $${idx++}`);
      values.push(dto.address?.trim() || null);
    }
    if (dto.nationality !== undefined) {
      fields.push(`nationality = $${idx++}`);
      values.push(dto.nationality?.trim() || null);
    }
    if (dto.taxId !== undefined) {
      fields.push(`tax_id = $${idx++}`);
      values.push(dto.taxId?.trim().toUpperCase() || null);
    }
    if (dto.taxStateName !== undefined) {
      fields.push(`tax_state_name = $${idx++}`);
      values.push(dto.taxStateName?.trim() || null);
    }
    if (dto.notes !== undefined) {
      fields.push(`notes = $${idx++}`);
      values.push(dto.notes?.trim() || null);
    }
    if (dto.status !== undefined) {
      fields.push(`status = $${idx++}`);
      values.push(dto.status);
    }

    if (fields.length > 0) {
      fields.push('updated_at = CURRENT_TIMESTAMP');
      values.push(orgId, id);
      const upd = await this.db.tenantQuery(
        orgId,
        `UPDATE lodge_guests SET ${fields.join(', ')}
         WHERE organization_id = $${idx++} AND id = $${idx++}
         RETURNING id;`,
        values,
      );
      if (upd.rows.length === 0) {
        throw new NotFoundException(`Lodge guest '${id}' not found.`);
      }
    }

    const guests = await this.getGuests(orgId);
    const found = guests.find((g) => g.id === id);
    if (!found) {
      throw new NotFoundException(`Lodge guest '${id}' not found.`);
    }
    return found;
  }

  async getReservations(
    orgId: string,
    filters?: {
      status?: LodgeReservationStatus;
      roomId?: string;
      guestId?: string;
      fromDate?: string;
      toDate?: string;
      view?: 'arrivals' | 'departures' | 'in_house';
      updatedSince?: string;
      scope?: {
        businessIds: 'all' | string[];
        propertyIds: 'all' | string[];
      };
    },
  ): Promise<LodgeReservation[]> {
    const today = getTodayKolkata();
    const where: string[] = ['r.organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (filters?.scope) {
      const { businessIds, propertyIds } = filters.scope;
      if (businessIds !== 'all' || propertyIds !== 'all') {
        const parts: string[] = [];
        if (businessIds === 'all') {
          parts.push('rm.business_id IS NOT NULL');
        } else if (businessIds.length > 0) {
          parts.push(`rm.business_id = ANY($${idx++}::text[])`);
          params.push(businessIds);
        }
        if (propertyIds === 'all') {
          parts.push('b.property_id IS NOT NULL');
        } else if (propertyIds.length > 0) {
          parts.push(`b.property_id = ANY($${idx++}::text[])`);
          params.push(propertyIds);
        }
        if (parts.length === 0) {
          return [];
        }
        where.push(`(${parts.join(' OR ')})`);
      }
    }

    if (filters?.status) {
      where.push(`r.status = $${idx++}`);
      params.push(filters.status);
    }
    if (filters?.roomId) {
      where.push(`r.room_id = $${idx++}`);
      params.push(filters.roomId);
    }
    if (filters?.guestId) {
      where.push(`r.guest_id = $${idx++}`);
      params.push(filters.guestId);
    }
    if (filters?.fromDate) {
      parseYmd(filters.fromDate);
      where.push(`r.check_out_date > $${idx++}::date`);
      params.push(filters.fromDate);
    }
    if (filters?.toDate) {
      parseYmd(filters.toDate);
      where.push(`r.check_in_date < $${idx++}::date`);
      params.push(filters.toDate);
    }
    if (filters?.view === 'arrivals') {
      where.push(
        `r.status = 'confirmed' AND r.check_in_date = $${idx++}::date`,
      );
      params.push(today);
    } else if (filters?.view === 'departures') {
      where.push(
        `r.status = 'checked_in' AND r.check_out_date = $${idx++}::date`,
      );
      params.push(today);
    } else if (filters?.view === 'in_house') {
      where.push(`r.status = 'checked_in'`);
    }
    if (filters?.updatedSince?.trim()) {
      const dt = new Date(filters.updatedSince.trim());
      if (!Number.isNaN(dt.getTime())) {
        where.push(`r.updated_at >= $${idx++}::timestamptz`);
        params.push(dt.toISOString());
      }
    }

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        r.id,
        r.organization_id AS "organizationId",
        r.reservation_number AS "reservationNumber",
        r.room_id AS "roomId",
        rm.space_id AS "spaceId",
        COALESCE(sp.identifier, rm.room_number, rm.id) AS "roomIdentifier",
        COALESCE(sp.display_name, rm.room_name, rm.room_number, 'Room') AS "roomDisplayName",
        p.name AS "propertyName",
        r.guest_id AS "guestId",
        g.name AS "guestName",
        g.phone AS "guestPhone",
        r.check_in_date AS "checkInDate",
        r.check_out_date AS "checkOutDate",
        r.adults_count AS "adultsCount",
        r.children_count AS "childrenCount",
        r.nightly_rate_paise AS "nightlyRatePaise",
        r.sac_code AS "sacCode",
        r.gst_rate_bps AS "gstRateBps",
        r.tax_inclusive AS "taxInclusive",
        r.status,
        r.checked_in_at AS "checkedInAt",
        r.checked_out_at AS "checkedOutAt",
        r.cancelled_at AS "cancelledAt",
        r.cancellation_reason AS "cancellationReason",
        r.notes,
        r.created_at AS "createdAt",
        r.updated_at AS "updatedAt",
        COALESCE((
          SELECT SUM(lc.total_paise)
          FROM lodge_charges lc
          WHERE lc.reservation_id = r.id AND lc.status = 'posted'
        ), 0)::bigint AS "totalChargesPaise",
        COALESCE((
          SELECT SUM(lp.amount_paise)
          FROM lodge_payments lp
          WHERE lp.reservation_id = r.id AND lp.status = 'posted'
        ), 0)::bigint AS "totalPaymentsPaise",
        GREATEST((
          SELECT COUNT(*)::int
          FROM lodge_reservation_guests lrg
          WHERE lrg.organization_id = r.organization_id AND lrg.reservation_id = r.id
        ), 1)::int AS "registeredGuestsCount",
        (
          COALESCE((
            SELECT COUNT(*)::int
            FROM lodge_reservation_guests lrg
            JOIN lodge_guests lg
              ON lg.id = lrg.guest_id
             AND lg.organization_id = lrg.organization_id
            WHERE lrg.organization_id = r.organization_id
              AND lrg.reservation_id = r.id
              AND (COALESCE(TRIM(lg.id_proof_type), '') = '' OR (COALESCE(TRIM(lg.id_proof_encrypted), '') = '' AND COALESCE(TRIM(lg.id_proof_number), '') = ''))
              AND NOT EXISTS (
                SELECT 1 FROM documents d
                WHERE d.organization_id = r.organization_id
                  AND d.entity_type = 'lodge_guest_id'
                  AND d.entity_id = lg.id
                  AND d.status = 'active'
              )
          ), 0)
          + CASE
              WHEN NOT EXISTS (
                SELECT 1 FROM lodge_reservation_guests lrg2
                WHERE lrg2.organization_id = r.organization_id
                  AND lrg2.reservation_id = r.id
              )
              AND EXISTS (
                SELECT 1 FROM lodge_guests lg
                WHERE lg.organization_id = r.organization_id
                  AND lg.id = r.guest_id
                  AND (COALESCE(TRIM(lg.id_proof_type), '') = '' OR (COALESCE(TRIM(lg.id_proof_encrypted), '') = '' AND COALESCE(TRIM(lg.id_proof_number), '') = ''))
                  AND NOT EXISTS (
                    SELECT 1 FROM documents d
                    WHERE d.organization_id = r.organization_id
                      AND d.entity_type = 'lodge_guest_id'
                      AND d.entity_id = lg.id
                      AND d.status = 'active'
                  )
              )
            THEN 1
            ELSE 0
            END
        )::int AS "missingGuestIdCount"
      FROM lodge_reservations r
      JOIN lodge_rooms rm ON rm.id = r.room_id
      LEFT JOIN spaces sp ON sp.id = rm.space_id
      LEFT JOIN floors f ON f.id = sp.floor_id
      LEFT JOIN buildings b ON b.id = f.building_id
      LEFT JOIN properties p ON p.id = b.property_id
      JOIN lodge_guests g ON g.id = r.guest_id
      WHERE ${where.join(' AND ')}
      ORDER BY r.check_in_date DESC, r.created_at DESC;`,
      params,
    );

    return res.rows.map((r) => this.mapReservationRow(r));
  }

  async getReservationById(
    orgId: string,
    id: string,
  ): Promise<LodgeReservation> {
    const [resRows, chargeRows, paymentRows, guestRows, auditRows] =
      await this.db.tenantTransaction(orgId, (client) =>
        runSequentially([
          () =>
            client.query(
              `SELECT
              r.id,
              r.organization_id AS "organizationId",
              r.reservation_number AS "reservationNumber",
              r.room_id AS "roomId",
              rm.space_id AS "spaceId",
              COALESCE(sp.identifier, rm.room_number, rm.id) AS "roomIdentifier",
              COALESCE(sp.display_name, rm.room_name, rm.room_number, 'Room') AS "roomDisplayName",
              p.name AS "propertyName",
              r.guest_id AS "guestId",
              g.name AS "guestName",
              g.phone AS "guestPhone",
              g.id_proof_type AS "primaryIdProofType",
              (g.id_proof_encrypted IS NOT NULL OR g.id_proof_number IS NOT NULL) AS "primaryHasIdProof",
              g.id_proof_number AS "primaryIdProofNumber",
              COALESCE((
                SELECT COUNT(*)::int
                FROM documents d
                WHERE d.organization_id = r.organization_id
                  AND d.entity_type = 'lodge_guest_id'
                  AND d.entity_id = r.guest_id
                  AND d.status = 'active'
              ), 0)::int AS "primaryDocumentCount",
              r.check_in_date AS "checkInDate",
              r.check_out_date AS "checkOutDate",
              r.adults_count AS "adultsCount",
              r.children_count AS "childrenCount",
              r.nightly_rate_paise AS "nightlyRatePaise",
              r.sac_code AS "sacCode",
              r.gst_rate_bps AS "gstRateBps",
              r.tax_inclusive AS "taxInclusive",
              r.status,
              r.checked_in_at AS "checkedInAt",
              r.checked_out_at AS "checkedOutAt",
              r.cancelled_at AS "cancelledAt",
              r.cancellation_reason AS "cancellationReason",
              r.notes,
              r.created_at AS "createdAt",
              r.updated_at AS "updatedAt"
            FROM lodge_reservations r
            JOIN lodge_rooms rm ON rm.id = r.room_id
            LEFT JOIN spaces sp ON sp.id = rm.space_id
            LEFT JOIN floors f ON f.id = sp.floor_id
            LEFT JOIN buildings b ON b.id = f.building_id
            LEFT JOIN properties p ON p.id = b.property_id
            JOIN lodge_guests g ON g.id = r.guest_id
            WHERE r.organization_id = $1 AND r.id = $2;`,
              [orgId, id],
            ),
          () =>
            client.query(
              `SELECT
              id, organization_id AS "organizationId", reservation_id AS "reservationId",
              guest_id AS "guestId", charge_date AS "chargeDate", charge_type AS "chargeType",
              description, quantity, unit_amount_paise AS "unitAmountPaise",
              total_paise AS "totalPaise", sac_code AS "sacCode",
              gst_rate_bps AS "gstRateBps", tax_inclusive AS "taxInclusive",
              taxable_paise AS "taxablePaise", cgst_paise AS "cgstPaise",
              sgst_paise AS "sgstPaise", igst_paise AS "igstPaise",
              tax_paise AS "taxPaise", status, void_reason AS "voidReason",
              voided_at AS "voidedAt", voided_by AS "voidedBy",
              replaces_charge_id AS "replacesChargeId", source_event AS "sourceEvent",
              created_by AS "createdBy", created_at AS "createdAt"
            FROM lodge_charges
            WHERE organization_id = $1 AND reservation_id = $2
            ORDER BY (status = 'void') ASC, created_at DESC, id DESC;`,
              [orgId, id],
            ),
          () =>
            client.query(
              `SELECT
              id, organization_id AS "organizationId", reservation_id AS "reservationId",
              guest_id AS "guestId", receipt_number AS "receiptNumber",
              payment_date AS "paymentDate", amount_paise AS "amountPaise",
              payment_method AS "paymentMethod", reference_number AS "referenceNumber",
              status, reversed_at AS "reversedAt", reversal_reason AS "reversalReason",
              reversed_by AS "reversedBy", recorded_by AS "recordedBy",
              notes, created_at AS "createdAt"
            FROM lodge_payments
            WHERE organization_id = $1 AND reservation_id = $2
            ORDER BY payment_date DESC, created_at DESC;`,
              [orgId, id],
            ),
          () =>
            client.query(
              `SELECT
              lrg.id,
              lrg.organization_id AS "organizationId",
              lrg.reservation_id AS "reservationId",
              lrg.guest_id AS "guestId",
              lrg.is_primary AS "isPrimary",
              lrg.guest_role AS "guestRole",
              lrg.notes,
              lrg.added_by AS "addedBy",
              lrg.created_at AS "createdAt",
              g.name AS "guestName",
              g.phone AS "guestPhone",
              g.email AS "guestEmail",
              g.id_proof_type AS "idProofType",
              g.id_proof_masked AS "idProofMasked",
              g.id_proof_last4 AS "idProofLast4",
              (g.id_proof_encrypted IS NOT NULL OR g.id_proof_number IS NOT NULL) AS "hasEncryptedId",
              g.id_proof_number AS "idProofNumber",
              g.nationality,
              g.address,
              COALESCE((
                SELECT COUNT(*)::int
                FROM documents d
                WHERE d.organization_id = lrg.organization_id
                  AND d.entity_type = 'lodge_guest_id'
                  AND d.entity_id = lrg.guest_id
                  AND d.status = 'active'
              ), 0)::int AS "documentCount"
            FROM lodge_reservation_guests lrg
            JOIN lodge_guests g ON g.id = lrg.guest_id
            WHERE lrg.organization_id = $1 AND lrg.reservation_id = $2
            ORDER BY lrg.is_primary DESC, lrg.created_at ASC;`,
              [orgId, id],
            ),
          () =>
            client.query(
              `SELECT
              id,
              organization_id AS "organizationId",
              reservation_id AS "reservationId",
              action,
              actor_user_id AS "actorUserId",
              actor_name AS "actorName",
              actor_email AS "actorEmail",
              reason,
              changes,
              created_at AS "createdAt"
            FROM lodge_reservation_audit_logs
            WHERE organization_id = $1 AND reservation_id = $2
            ORDER BY created_at DESC, id DESC;`,
              [orgId, id],
            ),
        ]),
      );

    if (resRows.rows.length === 0) {
      throw new NotFoundException(`Lodge reservation '${id}' not found.`);
    }

    const charges = chargeRows.rows.map((c) => this.mapChargeRow(c));
    const payments = paymentRows.rows.map((p) => this.mapPaymentRow(p));
    const guests = guestRows.rows.map((g) => this.mapReservationGuestRow(g));
    const auditLogs = auditRows.rows.map((a) =>
      this.mapReservationAuditLogRow(a),
    );
    const missingGuestIdCount = guests.filter(
      (g) =>
        (!g.idProofType?.trim() ||
          (!g.hasIdProof && !g.idProofNumber?.trim())) &&
        (g.documentCount ?? 0) === 0,
    ).length;
    const primaryGuestMissingId =
      guests.length === 0 &&
      (!String(resRows.rows[0].primaryIdProofType ?? '').trim() ||
        (!resRows.rows[0].primaryHasIdProof &&
          !String(resRows.rows[0].primaryIdProofNumber ?? '').trim())) &&
      Number(resRows.rows[0].primaryDocumentCount ?? 0) === 0;
    const folio = computeFolioBalance(charges, payments);
    const reservation = this.mapReservationRow({
      ...resRows.rows[0],
      totalChargesPaise: folio.totalChargesPaise,
      totalPaymentsPaise: folio.totalPaymentsPaise,
      registeredGuestsCount: guests.length || 1,
      missingGuestIdCount:
        missingGuestIdCount + (primaryGuestMissingId ? 1 : 0),
    });
    reservation.charges = charges;
    reservation.payments = payments;
    reservation.guests = guests;
    reservation.auditLogs = auditLogs;
    return reservation;
  }

  async createReservation(
    orgId: string,
    dto: CreateLodgeReservationDto,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    const actorInfo = this.normalizeActor(actor);
    const actorId = actorInfo.userId ?? undefined;
    let nights: number;
    try {
      nights = computeStayNights(dto.checkInDate, dto.checkOutDate);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid stay dates.',
      );
    }

    const primaryGuestId = dto.guestId.trim();
    const additionalGuestIds = Array.from(
      new Set(
        (dto.additionalGuestIds ?? [])
          .map((gid) => gid.trim())
          .filter((gid) => gid.length > 0 && gid !== primaryGuestId),
      ),
    );
    const adultsCount = dto.adultsCount ?? 1;
    const childrenCount = dto.childrenCount ?? 0;
    const totalRegisteredGuests = 1 + additionalGuestIds.length;
    const idempotencyKey = dto.clientIdempotencyKey?.trim() || null;
    const payloadHash = idempotencyKey
      ? computePayloadHash({
          roomId: dto.roomId,
          guestId: primaryGuestId,
          additionalGuestIds: [...additionalGuestIds].sort(),
          checkInDate: dto.checkInDate,
          checkOutDate: dto.checkOutDate,
          nightlyRatePaise: dto.nightlyRatePaise ?? null,
          checkInImmediately: Boolean(dto.checkInImmediately),
        })
      : null;

    const reservationId = await this.db.tenantTransaction(
      orgId,
      async (client) => {
        if (idempotencyKey) {
          const idemRes = await client.query<{
            id: string;
            client_idempotency_payload_hash: string | null;
          }>(
            `SELECT id, client_idempotency_payload_hash
             FROM lodge_reservations
             WHERE organization_id = $1 AND client_idempotency_key = $2
             LIMIT 1;`,
            [orgId, idempotencyKey],
          );
          if (idemRes.rows[0]) {
            if (
              idemRes.rows[0].client_idempotency_payload_hash &&
              idemRes.rows[0].client_idempotency_payload_hash !== payloadHash
            ) {
              throw new ConflictException(
                'This idempotency key was already used for a different reservation payload.',
              );
            }
            return idemRes.rows[0].id;
          }
        }

        const roomRes = await client.query<{
          id: string;
          space_id: string | null;
          base_nightly_rate_paise: string | number;
          is_sellable: boolean;
          operational_status: string;
          housekeeping_status: string;
          max_occupancy: number;
        }>(
          `SELECT id, space_id, base_nightly_rate_paise, is_sellable, operational_status,
                housekeeping_status, max_occupancy
         FROM lodge_rooms
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
          [orgId, dto.roomId],
        );
        if (roomRes.rows.length === 0) {
          throw new NotFoundException(`Lodge room '${dto.roomId}' not found.`);
        }
        const room = roomRes.rows[0];
        await this.ensureRoomSellableForStay(room, adultsCount, childrenCount);
        if (totalRegisteredGuests > Number(room.max_occupancy)) {
          throw new BadRequestException(
            `Registered guests (${totalRegisteredGuests}) exceed room max occupancy (${room.max_occupancy}).`,
          );
        }

        const allGuestIds = [primaryGuestId, ...additionalGuestIds];
        const guestRes = await client.query<{ id: string; status: string }>(
          `SELECT id, status FROM lodge_guests
           WHERE organization_id = $1 AND id = ANY($2::text[]);`,
          [orgId, allGuestIds],
        );
        const guestMap = new Map(guestRes.rows.map((g) => [g.id, g.status]));
        for (const gid of allGuestIds) {
          const st = guestMap.get(gid);
          if (!st) {
            throw new NotFoundException(`Lodge guest '${gid}' not found.`);
          }
          if (st !== 'active') {
            throw new ConflictException(
              `Cannot create a reservation for inactive guest '${gid}'.`,
            );
          }
        }

        const existingRes = await client.query<{
          id: string;
          reservation_number: string;
          check_in_date: string | Date;
          check_out_date: string | Date;
        }>(
          `SELECT id, reservation_number, check_in_date, check_out_date
         FROM lodge_reservations
         WHERE organization_id = $1
           AND room_id = $2
           AND status IN ('confirmed', 'checked_in');`,
          [orgId, dto.roomId],
        );

        for (const ex of existingRes.rows) {
          const exStart = toYmdString(ex.check_in_date) ?? '';
          const exEnd = toYmdString(ex.check_out_date) ?? '';
          if (
            halfOpenStaysOverlap(
              dto.checkInDate,
              dto.checkOutDate,
              exStart,
              exEnd,
            )
          ) {
            throw new ConflictException(
              `Room is already booked (${ex.reservation_number}: ${exStart} to ${exEnd}).`,
            );
          }
        }

        const countRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM lodge_reservations WHERE organization_id = $1;`,
          [orgId],
        );
        const seq = (countRes.rows[0]?.cnt ?? 0) + 1;
        const resNumber = this.makeCode('RES', dto.checkInDate, seq);
        const id = `lres-${crypto.randomUUID().slice(0, 12)}`;
        const nightlyRatePaise =
          dto.nightlyRatePaise ?? Number(room.base_nightly_rate_paise ?? 0);
        const sacCode = dto.sacCode?.trim().toUpperCase() || null;
        const gstRateBps = dto.gstRateBps ?? 0;
        const taxInclusive = dto.taxInclusive ?? false;

        const checkInNow = Boolean(dto.checkInImmediately);
        if (checkInNow && room.operational_status === 'occupied') {
          throw new ConflictException(
            'Room is currently occupied by another guest.',
          );
        }

        await client.query(
          `INSERT INTO lodge_reservations (
          id, organization_id, reservation_number, room_id, guest_id,
          check_in_date, check_out_date, adults_count, children_count,
          nightly_rate_paise, sac_code, gst_rate_bps, tax_inclusive,
          status, checked_in_at, notes, created_by,
          client_idempotency_key, client_idempotency_payload_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19);`,
          [
            id,
            orgId,
            resNumber,
            dto.roomId,
            primaryGuestId,
            dto.checkInDate,
            dto.checkOutDate,
            adultsCount,
            childrenCount,
            nightlyRatePaise,
            sacCode,
            gstRateBps,
            taxInclusive,
            checkInNow ? 'checked_in' : 'confirmed',
            checkInNow ? new Date().toISOString() : null,
            dto.notes?.trim() || null,
            actorId ?? null,
            idempotencyKey,
            payloadHash,
          ],
        );

        if (checkInNow) {
          await client.query(
            `UPDATE lodge_rooms
             SET operational_status = 'occupied', updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $1 AND id = $2;`,
            [orgId, room.id],
          );
          if (room.space_id) {
            await client.query(
              `UPDATE spaces
               SET status = 'occupied', updated_at = CURRENT_TIMESTAMP
               WHERE organization_id = $1 AND id = $2;`,
              [orgId, room.space_id],
            );
          }
        }

        await client.query(
          `INSERT INTO lodge_reservation_guests (
            id, organization_id, reservation_id, guest_id, is_primary, guest_role, added_by
          ) VALUES ($1, $2, $3, $4, TRUE, 'primary', $5);`,
          [
            `lrg-${crypto.randomUUID().slice(0, 12)}`,
            orgId,
            id,
            primaryGuestId,
            actorId ?? null,
          ],
        );

        for (const coGuestId of additionalGuestIds) {
          await client.query(
            `INSERT INTO lodge_reservation_guests (
              id, organization_id, reservation_id, guest_id, is_primary, guest_role, added_by
            ) VALUES ($1, $2, $3, $4, FALSE, 'co_guest', $5);`,
            [
              `lrg-${crypto.randomUUID().slice(0, 12)}`,
              orgId,
              id,
              coGuestId,
              actorId ?? null,
            ],
          );
        }

        let postedChargeId: string | null = null;
        if (dto.postRoomCharge !== false && nightlyRatePaise > 0) {
          postedChargeId = await this.insertRoomTariffChargeInTx(
            client,
            orgId,
            {
              reservationId: id,
              guestId: primaryGuestId,
              chargeDate: dto.checkInDate,
              nights,
              nightlyRatePaise,
              reservationNumber: resNumber,
              sacCode,
              gstRateBps,
              taxInclusive,
              sourceEvent: 'reservation_create',
              actorId,
            },
          );
        }

        await this.recordAuditLogInTx(
          client,
          orgId,
          id,
          'created',
          actor,
          null,
          {
            reservationNumber: resNumber,
            roomId: dto.roomId,
            guestIds: allGuestIds,
            checkInDate: dto.checkInDate,
            checkOutDate: dto.checkOutDate,
            adultsCount,
            childrenCount,
            nightlyRatePaise,
            sacCode,
            gstRateBps,
            taxInclusive,
            postedChargeId,
            walkInCheckedIn: checkInNow,
          },
        );

        if (checkInNow) {
          await this.recordAuditLogInTx(
            client,
            orgId,
            id,
            'checked_in',
            actor,
            'Walk-in immediate check-in',
            { roomId: room.id, postedChargeId },
          );
        }

        return id;
      },
    );

    return this.getReservationById(orgId, reservationId);
  }

  async updateReservation(
    orgId: string,
    id: string,
    dto: UpdateLodgeReservationDto,
    actor?: ActorInput,
    options?: { canManage?: boolean },
  ): Promise<LodgeReservation> {
    const canManage = options?.canManage ?? true;
    const actorInfo = this.normalizeActor(actor);

    await this.db.tenantTransaction(orgId, async (client) => {
      const resRow = await client.query<Record<string, unknown>>(
        `SELECT * FROM lodge_reservations
         WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, id],
      );
      if (resRow.rows.length === 0) {
        throw new NotFoundException(`Lodge reservation '${id}' not found.`);
      }
      const res = resRow.rows[0];
      const status = String(res.status);
      if (status !== 'confirmed' && status !== 'checked_in') {
        throw new ConflictException(
          `Only confirmed or checked-in reservations can be edited (current status: '${status}').`,
        );
      }

      const oldRoomId = String(res.room_id);
      const oldCheckIn = toYmdString(res.check_in_date as string | Date) ?? '';
      const oldCheckOut =
        toYmdString(res.check_out_date as string | Date) ?? '';
      const oldAdults = Number(res.adults_count ?? 1);
      const oldChildren = Number(res.children_count ?? 0);
      const oldRate = Number(res.nightly_rate_paise ?? 0);
      const oldSacCode = (res.sac_code as string | null) ?? null;
      const oldGstRateBps = Number(res.gst_rate_bps ?? 0);
      const oldTaxInclusive = Boolean(res.tax_inclusive);
      const oldNotes = (res.notes as string | null) ?? null;

      const nextRoomId = dto.roomId !== undefined ? dto.roomId : oldRoomId;
      const nextCheckIn =
        dto.checkInDate !== undefined ? dto.checkInDate : oldCheckIn;
      const nextCheckOut =
        dto.checkOutDate !== undefined ? dto.checkOutDate : oldCheckOut;
      const nextAdults =
        dto.adultsCount !== undefined ? dto.adultsCount : oldAdults;
      const nextChildren =
        dto.childrenCount !== undefined ? dto.childrenCount : oldChildren;
      const nextRate =
        dto.nightlyRatePaise !== undefined ? dto.nightlyRatePaise : oldRate;
      const nextSacCode =
        dto.sacCode !== undefined
          ? dto.sacCode?.trim().toUpperCase() || null
          : oldSacCode;
      const nextGstRateBps =
        dto.gstRateBps !== undefined ? dto.gstRateBps : oldGstRateBps;
      const nextTaxInclusive =
        dto.taxInclusive !== undefined ? dto.taxInclusive : oldTaxInclusive;
      const nextNotes =
        dto.notes !== undefined ? dto.notes?.trim() || null : oldNotes;

      const roomChanged = nextRoomId !== oldRoomId;
      const datesChanged =
        nextCheckIn !== oldCheckIn || nextCheckOut !== oldCheckOut;
      const financialChanged =
        nextRate !== oldRate ||
        nextSacCode !== oldSacCode ||
        nextGstRateBps !== oldGstRateBps ||
        nextTaxInclusive !== oldTaxInclusive;
      const sensitiveChanged = roomChanged || datesChanged || financialChanged;

      const changes: Record<string, { before: unknown; after: unknown }> = {};
      if (roomChanged)
        changes.roomId = { before: oldRoomId, after: nextRoomId };
      if (nextCheckIn !== oldCheckIn)
        changes.checkInDate = { before: oldCheckIn, after: nextCheckIn };
      if (nextCheckOut !== oldCheckOut)
        changes.checkOutDate = { before: oldCheckOut, after: nextCheckOut };
      if (nextAdults !== oldAdults)
        changes.adultsCount = { before: oldAdults, after: nextAdults };
      if (nextChildren !== oldChildren)
        changes.childrenCount = { before: oldChildren, after: nextChildren };
      if (nextRate !== oldRate)
        changes.nightlyRatePaise = { before: oldRate, after: nextRate };
      if (nextSacCode !== oldSacCode)
        changes.sacCode = { before: oldSacCode, after: nextSacCode };
      if (nextGstRateBps !== oldGstRateBps)
        changes.gstRateBps = { before: oldGstRateBps, after: nextGstRateBps };
      if (nextTaxInclusive !== oldTaxInclusive)
        changes.taxInclusive = {
          before: oldTaxInclusive,
          after: nextTaxInclusive,
        };
      if (nextNotes !== oldNotes)
        changes.notes = { before: oldNotes, after: nextNotes };

      if (Object.keys(changes).length === 0) {
        return;
      }

      if (sensitiveChanged && !canManage) {
        throw new ForbiddenException(
          'Only managers or owners can edit room, stay dates, nightly rate, or GST settings on a saved reservation.',
        );
      }

      const trimmedReason = dto.reason?.trim() ?? '';
      if (sensitiveChanged && trimmedReason.length < 5) {
        throw new BadRequestException(
          'Please provide a reason (at least 5 characters) when modifying room, dates, rate, or GST details.',
        );
      }

      let nextNights: number;
      try {
        nextNights = computeStayNights(nextCheckIn, nextCheckOut);
      } catch (err) {
        throw new BadRequestException(
          err instanceof Error ? err.message : 'Invalid stay dates.',
        );
      }

      const targetRoomRes = await client.query<{
        id: string;
        space_id: string | null;
        is_sellable: boolean;
        operational_status: string;
        housekeeping_status: string;
        max_occupancy: number;
      }>(
        `SELECT id, space_id, is_sellable, operational_status,
                housekeeping_status, max_occupancy
         FROM lodge_rooms
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, nextRoomId],
      );
      if (targetRoomRes.rows.length === 0) {
        throw new NotFoundException(`Lodge room '${nextRoomId}' not found.`);
      }
      const targetRoom = targetRoomRes.rows[0];
      await this.ensureRoomSellableForStay(
        targetRoom,
        nextAdults,
        nextChildren,
      );

      if (roomChanged && status === 'checked_in') {
        if (targetRoom.operational_status === 'occupied') {
          throw new ConflictException(
            'Target room is currently occupied by another guest.',
          );
        }
      }

      if (roomChanged || datesChanged) {
        const overlapping = await client.query<{
          reservation_number: string;
          check_in_date: string | Date;
          check_out_date: string | Date;
        }>(
          `SELECT reservation_number, check_in_date, check_out_date
           FROM lodge_reservations
           WHERE organization_id = $1
             AND room_id = $2
             AND id <> $3
             AND status IN ('confirmed', 'checked_in');`,
          [orgId, nextRoomId, id],
        );
        for (const ex of overlapping.rows) {
          const exStart = toYmdString(ex.check_in_date) ?? '';
          const exEnd = toYmdString(ex.check_out_date) ?? '';
          if (halfOpenStaysOverlap(nextCheckIn, nextCheckOut, exStart, exEnd)) {
            throw new ConflictException(
              `Room is already booked (${ex.reservation_number}: ${exStart} to ${exEnd}).`,
            );
          }
        }
      }

      if (roomChanged && status === 'checked_in') {
        const oldRoomRes = await client.query<{
          id: string;
          space_id: string | null;
        }>(
          `SELECT id, space_id FROM lodge_rooms
           WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
          [orgId, oldRoomId],
        );
        const oldRoom = oldRoomRes.rows[0];
        if (oldRoom) {
          await client.query(
            `UPDATE lodge_rooms
             SET operational_status = 'available',
                 housekeeping_status = 'dirty',
                 updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $1 AND id = $2;`,
            [orgId, oldRoom.id],
          );
          if (oldRoom.space_id) {
            await client.query(
              `UPDATE spaces
               SET status = 'available', updated_at = CURRENT_TIMESTAMP
               WHERE organization_id = $1 AND id = $2;`,
              [orgId, oldRoom.space_id],
            );
          }
        }
        await client.query(
          `UPDATE lodge_rooms
           SET operational_status = 'occupied', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2;`,
          [orgId, targetRoom.id],
        );
        if (targetRoom.space_id) {
          await client.query(
            `UPDATE spaces
             SET status = 'occupied', updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $1 AND id = $2;`,
            [orgId, targetRoom.space_id],
          );
        }
      }

      await client.query(
        `UPDATE lodge_reservations
         SET room_id = $1,
             check_in_date = $2,
             check_out_date = $3,
             adults_count = $4,
             children_count = $5,
             nightly_rate_paise = $6,
             sac_code = $7,
             gst_rate_bps = $8,
             tax_inclusive = $9,
             notes = $10,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $11 AND id = $12;`,
        [
          nextRoomId,
          nextCheckIn,
          nextCheckOut,
          nextAdults,
          nextChildren,
          nextRate,
          nextSacCode,
          nextGstRateBps,
          nextTaxInclusive,
          nextNotes,
          orgId,
          id,
        ],
      );

      let auditTariffMeta: Record<string, unknown> = {};
      if (datesChanged || financialChanged) {
        const postedTariffs = await client.query<{
          id: string;
          total_paise: string | number;
        }>(
          `SELECT id, total_paise
           FROM lodge_charges
           WHERE organization_id = $1
             AND reservation_id = $2
             AND charge_type = 'room_tariff'
             AND status = 'posted'
             AND (
               COALESCE(source_event, '') <> 'manual'
               OR replaces_charge_id IS NOT NULL
             )
           ORDER BY created_at ASC;`,
          [orgId, id],
        );

        const voidedIds = postedTariffs.rows.map((r) => r.id);
        const oldTariffTotalPaise = postedTariffs.rows.reduce(
          (sum, r) => sum + Number(r.total_paise ?? 0),
          0,
        );
        if (voidedIds.length > 0) {
          const voidReason = `Reservation amended: ${trimmedReason}`;
          await client.query(
            `UPDATE lodge_charges
             SET status = 'void',
                 void_reason = $1,
                 voided_at = CURRENT_TIMESTAMP,
                 voided_by = $2
             WHERE organization_id = $3
               AND id = ANY($4::text[]);`,
            [voidReason, actorInfo.userId, orgId, voidedIds],
          );
        }

        const resNumber = String(res.reservation_number);
        let repostedChargeId: string | null = null;
        let newTariffTotalPaise = 0;
        if (nextNights > 0 && nextRate > 0) {
          repostedChargeId = await this.insertRoomTariffChargeInTx(
            client,
            orgId,
            {
              reservationId: id,
              guestId: String(res.guest_id),
              chargeDate: nextCheckIn,
              nights: nextNights,
              nightlyRatePaise: nextRate,
              reservationNumber: resNumber,
              description: `Amended room tariff (${nextNights} night${nextNights === 1 ? '' : 's'}) — ${resNumber}`,
              sacCode: nextSacCode,
              gstRateBps: nextGstRateBps,
              taxInclusive: nextTaxInclusive,
              replacesChargeId: voidedIds[voidedIds.length - 1] ?? null,
              sourceEvent: 'amendment',
              actorId: actorInfo.userId,
            },
          );

          if (repostedChargeId) {
            const newChRes = await client.query<{
              total_paise: string | number;
            }>(
              `SELECT total_paise FROM lodge_charges
               WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
              [orgId, repostedChargeId],
            );
            newTariffTotalPaise = Number(newChRes.rows[0]?.total_paise ?? 0);
          }
        }

        if (voidedIds.length > 0 || repostedChargeId) {
          auditTariffMeta = {
            tariffAdjustment: {
              voidedChargeIds: voidedIds,
              repostedChargeId,
              oldTariffTotalPaise,
              newTariffTotalPaise,
              deltaPaise: newTariffTotalPaise - oldTariffTotalPaise,
            },
          };
        }
      }

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'updated',
        actor,
        trimmedReason || null,
        { ...changes, ...auditTariffMeta },
      );
    });

    return this.getReservationById(orgId, id);
  }

  async checkInReservation(
    orgId: string,
    id: string,
    dto: CheckInReservationDto,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    const actorInfo = this.normalizeActor(actor);
    const actorId = actorInfo.userId ?? undefined;
    await this.db.tenantTransaction(orgId, async (client) => {
      const resRow = await client.query(
        `SELECT * FROM lodge_reservations WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, id],
      );
      if (resRow.rows.length === 0) {
        throw new NotFoundException(`Lodge reservation '${id}' not found.`);
      }
      const res = resRow.rows[0];
      if (res.status !== 'confirmed') {
        throw new ConflictException(
          `Only confirmed reservations can be checked in (current status: '${res.status}').`,
        );
      }

      const roomRes = await client.query<{
        id: string;
        space_id: string | null;
        is_sellable: boolean;
        operational_status: string;
        housekeeping_status: string;
        max_occupancy: number;
      }>(
        `SELECT id, space_id, is_sellable, operational_status, housekeeping_status, max_occupancy
         FROM lodge_rooms
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, res.room_id],
      );
      const room = roomRes.rows[0];
      if (!room) {
        throw new NotFoundException(`Lodge room '${res.room_id}' not found.`);
      }
      await this.ensureRoomSellableForStay(
        room,
        Number(res.adults_count),
        Number(res.children_count),
      );
      if (room.operational_status === 'occupied') {
        throw new ConflictException(
          'Room is currently occupied by another guest.',
        );
      }

      const nextNotes = dto.notes?.trim()
        ? [res.notes, dto.notes.trim()].filter(Boolean).join('\n')
        : (res.notes as string | null);

      await client.query(
        `UPDATE lodge_reservations
         SET status = 'checked_in',
             checked_in_at = CURRENT_TIMESTAMP,
             notes = $1,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $2 AND id = $3;`,
        [nextNotes ?? null, orgId, id],
      );

      await client.query(
        `UPDATE lodge_rooms
         SET operational_status = 'occupied', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, room.id],
      );

      if (room.space_id) {
        await client.query(
          `UPDATE spaces
           SET status = 'occupied', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2;`,
          [orgId, room.space_id],
        );
      }

      let postedChargeId: string | null = null;
      if (dto.postRoomCharge) {
        const existingTariff = await client.query(
          `SELECT id FROM lodge_charges
           WHERE organization_id = $1 AND reservation_id = $2
             AND charge_type = 'room_tariff' AND status = 'posted'
           LIMIT 1;`,
          [orgId, id],
        );
        if (existingTariff.rows.length === 0) {
          const checkIn =
            toYmdString(res.check_in_date as string | Date) ??
            getTodayKolkata();
          const checkOut =
            toYmdString(res.check_out_date as string | Date) ?? checkIn;
          postedChargeId = await this.insertRoomTariffChargeInTx(
            client,
            orgId,
            {
              reservationId: id,
              guestId: String(res.guest_id),
              chargeDate: getTodayKolkata(),
              nights: computeStayNights(checkIn, checkOut),
              nightlyRatePaise: Number(res.nightly_rate_paise),
              reservationNumber: String(res.reservation_number),
              sacCode: (res.sac_code as string | null) ?? null,
              gstRateBps: Number(res.gst_rate_bps ?? 0),
              taxInclusive: Boolean(res.tax_inclusive),
              sourceEvent: 'check_in',
              actorId,
            },
          );
        }
      }

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'checked_in',
        actor,
        dto.notes?.trim() || null,
        {
          roomId: room.id,
          postedChargeId,
        },
      );
    });

    return this.getReservationById(orgId, id);
  }

  async revertCheckInReservation(
    orgId: string,
    id: string,
    dto: RevertCheckInReservationDto,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    const actorInfo = this.normalizeActor(actor);
    const reason = dto.reason.trim();
    if (reason.length < 5) {
      throw new BadRequestException(
        'Please provide a clear reason (at least 5 characters).',
      );
    }

    await this.db.tenantTransaction(orgId, async (client) => {
      const resRow = await client.query<Record<string, unknown>>(
        `SELECT * FROM lodge_reservations
         WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, id],
      );
      if (resRow.rows.length === 0) {
        throw new NotFoundException(`Lodge reservation '${id}' not found.`);
      }
      const res = resRow.rows[0];
      if (res.status !== 'checked_in') {
        throw new ConflictException(
          `Only checked-in reservations can have check-in reverted (current status: '${String(res.status)}').`,
        );
      }

      const checkedInAt = res.checked_in_at as Date | string | null;

      // Block if any non-tariff folio charges (room service, F&B, POS, laundry, etc.)
      // are currently posted since check-in.
      if (checkedInAt) {
        const extraChargesRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt
           FROM lodge_charges
           WHERE organization_id = $1
             AND reservation_id = $2
             AND charge_type <> 'room_tariff'
             AND status = 'posted'
             AND created_at >= $3::timestamptz;`,
          [orgId, id, checkedInAt],
        );
        if ((extraChargesRes.rows[0]?.cnt ?? 0) > 0) {
          throw new ConflictException(
            'Cannot revert check-in while extra/POS charges posted after check-in remain active. Void those charges first.',
          );
        }

        const postCheckInPaymentsRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt
           FROM lodge_payments
           WHERE organization_id = $1
             AND reservation_id = $2
             AND status = 'posted'
             AND created_at >= $3::timestamptz;`,
          [orgId, id, checkedInAt],
        );
        if ((postCheckInPaymentsRes.rows[0]?.cnt ?? 0) > 0) {
          throw new ConflictException(
            'Cannot revert check-in while payments recorded after check-in remain posted. Reverse those payments first.',
          );
        }
      }

      // Void only room_tariff charges created by check-in itself; preserve any
      // pre-existing booking tariff created when the reservation was made.
      const checkInTariffsRes = await client.query<{ id: string }>(
        `SELECT id FROM lodge_charges
         WHERE organization_id = $1
           AND reservation_id = $2
           AND charge_type = 'room_tariff'
           AND status = 'posted'
           AND (
             source_event = 'check_in'
             OR (
               source_event IS NULL
               AND $3::timestamptz IS NOT NULL
               AND created_at >= $3::timestamptz
             )
             OR id = COALESCE((
               SELECT changes->>'postedChargeId'
               FROM lodge_reservation_audit_logs
               WHERE organization_id = $1
                 AND reservation_id = $2
                 AND action = 'checked_in'
               ORDER BY created_at DESC, id DESC
               LIMIT 1
             ), '')
           );`,
        [orgId, id, checkedInAt],
      );
      const voidedChargeIds = checkInTariffsRes.rows.map((r) => r.id);
      if (voidedChargeIds.length > 0) {
        await client.query(
          `UPDATE lodge_charges
           SET status = 'void',
               void_reason = $1,
               voided_at = CURRENT_TIMESTAMP,
               voided_by = $2
           WHERE organization_id = $3
             AND id = ANY($4::text[]);`,
          [
            `Reverted check-in: ${reason}`,
            actorInfo.userId,
            orgId,
            voidedChargeIds,
          ],
        );
      }

      await client.query(
        `UPDATE lodge_reservations
         SET status = 'confirmed',
             checked_in_at = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, id],
      );

      const roomRes = await client.query<{
        id: string;
        space_id: string | null;
      }>(
        `SELECT id, space_id FROM lodge_rooms
         WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, res.room_id],
      );
      const room = roomRes.rows[0];
      if (room) {
        await client.query(
          `UPDATE lodge_rooms
           SET operational_status = 'available', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2;`,
          [orgId, room.id],
        );
        if (room.space_id) {
          await client.query(
            `UPDATE spaces
             SET status = 'available', updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $1 AND id = $2;`,
            [orgId, room.space_id],
          );
        }
      }

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'check_in_reverted',
        actor,
        reason,
        {
          previousStatus: 'checked_in',
          nextStatus: 'confirmed',
          previousCheckedInAt: this.asOptionalTimestamp(checkedInAt),
          roomId: String(res.room_id),
          voidedChargeIds,
        },
      );
    });

    return this.getReservationById(orgId, id);
  }

  async addReservationGuest(
    orgId: string,
    reservationId: string,
    dto: AddLodgeReservationGuestDto,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    const actorInfo = this.normalizeActor(actor);
    const guestId = dto.guestId.trim();

    await this.db.tenantTransaction(orgId, async (client) => {
      const resRow = await client.query<{
        id: string;
        room_id: string;
        status: string;
      }>(
        `SELECT id, room_id, status FROM lodge_reservations
         WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, reservationId],
      );
      if (resRow.rows.length === 0) {
        throw new NotFoundException(
          `Lodge reservation '${reservationId}' not found.`,
        );
      }
      const res = resRow.rows[0];
      if (res.status !== 'confirmed' && res.status !== 'checked_in') {
        throw new ConflictException(
          `Cannot modify guests on a '${res.status}' reservation.`,
        );
      }

      const guestRes = await client.query<{
        id: string;
        name: string;
        status: string;
        id_proof_type: string | null;
        id_proof_encrypted: string | null;
        id_proof_number: string | null;
      }>(
        `SELECT id, name, status, id_proof_type, id_proof_encrypted, id_proof_number
         FROM lodge_guests
         WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
        [orgId, guestId],
      );
      if (guestRes.rows.length === 0) {
        throw new NotFoundException(`Lodge guest '${guestId}' not found.`);
      }
      const guest = guestRes.rows[0];
      if (guest.status !== 'active') {
        throw new ConflictException('Cannot attach an inactive guest.');
      }

      const dupRes = await client.query<{ id: string }>(
        `SELECT id FROM lodge_reservation_guests
         WHERE organization_id = $1 AND reservation_id = $2 AND guest_id = $3
         LIMIT 1;`,
        [orgId, reservationId, guestId],
      );
      if (dupRes.rows.length > 0) {
        throw new ConflictException(
          'This guest is already registered on this reservation.',
        );
      }

      const roomRes = await client.query<{ max_occupancy: number }>(
        `SELECT max_occupancy FROM lodge_rooms
         WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
        [orgId, res.room_id],
      );
      const countRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM lodge_reservation_guests
         WHERE organization_id = $1 AND reservation_id = $2;`,
        [orgId, reservationId],
      );
      const currentGuests = countRes.rows[0]?.cnt ?? 1;
      const maxOccupancy = Number(roomRes.rows[0]?.max_occupancy ?? 1);
      if (currentGuests + 1 > maxOccupancy) {
        throw new BadRequestException(
          `Cannot add guest: total registered guests (${currentGuests + 1}) would exceed room max occupancy (${maxOccupancy}).`,
        );
      }

      const guestRole = dto.guestRole ?? 'co_guest';
      await client.query(
        `INSERT INTO lodge_reservation_guests (
          id, organization_id, reservation_id, guest_id, is_primary, guest_role, notes, added_by
        ) VALUES ($1, $2, $3, $4, FALSE, $5, $6, $7);`,
        [
          `lrg-${crypto.randomUUID().slice(0, 12)}`,
          orgId,
          reservationId,
          guestId,
          guestRole,
          dto.notes?.trim() || null,
          actorInfo.userId,
        ],
      );

      await this.touchReservationInTx(client, orgId, reservationId);

      await this.recordAuditLogInTx(
        client,
        orgId,
        reservationId,
        'guest_added',
        actor,
        dto.notes?.trim() || null,
        {
          guestId: guest.id,
          guestName: guest.name,
          guestRole,
          hasIdProof: Boolean(
            guest.id_proof_type &&
            (guest.id_proof_encrypted || guest.id_proof_number),
          ),
        },
      );
    });

    return this.getReservationById(orgId, reservationId);
  }

  async removeReservationGuest(
    orgId: string,
    reservationId: string,
    guestId: string,
    reason?: string,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const resRow = await client.query<{ status: string }>(
        `SELECT status FROM lodge_reservations
         WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, reservationId],
      );
      if (resRow.rows.length === 0) {
        throw new NotFoundException(
          `Lodge reservation '${reservationId}' not found.`,
        );
      }
      const status = resRow.rows[0].status;
      if (status !== 'confirmed' && status !== 'checked_in') {
        throw new ConflictException(
          `Cannot modify guests on a '${status}' reservation.`,
        );
      }

      const linkRes = await client.query<{
        id: string;
        is_primary: boolean;
        guest_role: string;
        guest_name: string;
      }>(
        `SELECT lrg.id, lrg.is_primary, lrg.guest_role, g.name AS guest_name
         FROM lodge_reservation_guests lrg
         JOIN lodge_guests g ON g.id = lrg.guest_id
         WHERE lrg.organization_id = $1
           AND lrg.reservation_id = $2
           AND lrg.guest_id = $3
         LIMIT 1;`,
        [orgId, reservationId, guestId],
      );
      if (linkRes.rows.length === 0) {
        throw new NotFoundException(
          'Guest is not registered on this reservation.',
        );
      }
      const link = linkRes.rows[0];
      if (link.is_primary) {
        throw new BadRequestException(
          'Cannot remove the primary billing guest from a reservation.',
        );
      }

      await client.query(
        `DELETE FROM lodge_reservation_guests
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, link.id],
      );

      await this.touchReservationInTx(client, orgId, reservationId);

      await this.recordAuditLogInTx(
        client,
        orgId,
        reservationId,
        'guest_removed',
        actor,
        reason?.trim() || null,
        {
          guestId,
          guestName: link.guest_name,
          guestRole: link.guest_role,
        },
      );
    });

    return this.getReservationById(orgId, reservationId);
  }

  private async touchReservationInTx(
    client: pg.PoolClient,
    orgId: string,
    reservationId: string,
  ): Promise<void> {
    await client.query(
      `UPDATE lodge_reservations
       SET updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $1 AND id = $2;`,
      [orgId, reservationId],
    );
  }

  private async getFolioTotalsInTx(
    client: pg.PoolClient,
    orgId: string,
    reservationId: string,
  ): Promise<{ totalChargesPaise: number; totalPaymentsPaise: number }> {
    const res = await client.query<{
      totalChargesPaise: string | number;
      totalPaymentsPaise: string | number;
    }>(
      `SELECT
         COALESCE((
           SELECT SUM(total_paise)
           FROM lodge_charges
           WHERE organization_id = $1 AND reservation_id = $2 AND status = 'posted'
         ), 0)::bigint AS "totalChargesPaise",
         COALESCE((
           SELECT SUM(amount_paise)
           FROM lodge_payments
           WHERE organization_id = $1 AND reservation_id = $2 AND status = 'posted'
         ), 0)::bigint AS "totalPaymentsPaise";`,
      [orgId, reservationId],
    );
    return {
      totalChargesPaise: Number(res.rows[0]?.totalChargesPaise ?? 0),
      totalPaymentsPaise: Number(res.rows[0]?.totalPaymentsPaise ?? 0),
    };
  }

  async getReservationSettlementPreview(
    orgId: string,
    id: string,
    asOfDateInput?: string,
  ): Promise<{
    reservationId: string;
    asOfDate: string;
    bookedCheckOutDate: string;
    overstayNights: number;
    additionalChargePaise: number;
    totalChargesPaise: number;
    totalPaymentsPaise: number;
    balanceDuePaise: number;
  }> {
    const asOfDate = asOfDateInput ?? getTodayKolkata();
    parseYmd(asOfDate);
    return this.db.tenantTransaction(orgId, async (client) => {
      const resRow = await client.query(
        `SELECT id, status, check_in_date, check_out_date, nightly_rate_paise
         FROM lodge_reservations
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, id],
      );
      if (resRow.rows.length === 0) {
        throw new NotFoundException(`Lodge reservation '${id}' not found.`);
      }
      const row = resRow.rows[0];
      if (row.status !== 'checked_in') {
        throw new ConflictException(
          `Only checked-in reservations can be settled (current status: '${row.status}').`,
        );
      }
      const checkInDate = toYmdString(row.check_in_date as string | Date) ?? '';
      if (checkInDate && asOfDate < checkInDate) {
        throw new BadRequestException(
          'asOfDate cannot be earlier than checkInDate.',
        );
      }
      const bookedCheckOutDate =
        toYmdString(row.check_out_date as string | Date) ?? asOfDate;
      const overstayNights =
        asOfDate > bookedCheckOutDate
          ? diffDaysBetween(bookedCheckOutDate, asOfDate)
          : 0;
      const additionalChargePaise =
        overstayNights > 0
          ? overstayNights * Number(row.nightly_rate_paise ?? 0)
          : 0;
      const totals = await this.getFolioTotalsInTx(client, orgId, id);
      const totalChargesPaise =
        totals.totalChargesPaise + additionalChargePaise;
      return {
        reservationId: id,
        asOfDate,
        bookedCheckOutDate,
        overstayNights,
        additionalChargePaise,
        totalChargesPaise,
        totalPaymentsPaise: totals.totalPaymentsPaise,
        balanceDuePaise: totalChargesPaise - totals.totalPaymentsPaise,
      };
    });
  }

  async extendReservation(
    orgId: string,
    id: string,
    dto: ExtendLodgeReservationDto,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    const actorId = this.normalizeActor(actor).userId ?? undefined;
    parseYmd(dto.checkOutDate);
    await this.db.tenantTransaction(orgId, async (client) => {
      const resRow = await client.query(
        `SELECT * FROM lodge_reservations
         WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, id],
      );
      if (resRow.rows.length === 0) {
        throw new NotFoundException(`Lodge reservation '${id}' not found.`);
      }
      const res = resRow.rows[0] as Record<string, unknown>;
      if (res.status !== 'confirmed' && res.status !== 'checked_in') {
        throw new ConflictException(
          `Only confirmed or checked-in reservations can be extended (current status: '${String(res.status)}').`,
        );
      }
      const oldCheckOut =
        toYmdString(res.check_out_date as string | Date) ?? '';
      const checkIn = toYmdString(res.check_in_date as string | Date) ?? '';
      if (dto.checkOutDate <= oldCheckOut) {
        throw new BadRequestException(
          'New checkOutDate must be later than the current checkOutDate.',
        );
      }
      try {
        computeStayNights(checkIn, dto.checkOutDate);
      } catch (err) {
        throw new BadRequestException(
          err instanceof Error ? err.message : 'Invalid stay dates.',
        );
      }
      const roomId = String(res.room_id);
      const existing = await client.query<{
        reservation_number: string;
        check_in_date: string | Date;
        check_out_date: string | Date;
      }>(
        `SELECT reservation_number, check_in_date, check_out_date
         FROM lodge_reservations
         WHERE organization_id = $1
           AND room_id = $2
           AND id <> $3
           AND status IN ('confirmed', 'checked_in');`,
        [orgId, roomId, id],
      );
      for (const ex of existing.rows) {
        const exStart = toYmdString(ex.check_in_date) ?? '';
        const exEnd = toYmdString(ex.check_out_date) ?? '';
        if (
          halfOpenStaysOverlap(oldCheckOut, dto.checkOutDate, exStart, exEnd)
        ) {
          throw new ConflictException(
            `Room is already booked (${ex.reservation_number}: ${exStart} to ${exEnd}).`,
          );
        }
      }
      const extraNights = diffDaysBetween(oldCheckOut, dto.checkOutDate);
      const oldRate = Number(res.nightly_rate_paise ?? 0);
      const nightlyRatePaise = dto.nightlyRatePaise ?? oldRate;
      const reservationNumber = String(res.reservation_number);
      const oldNotes = (res.notes as string | null) ?? null;
      const nextNotes = dto.notes?.trim()
        ? [oldNotes, dto.notes.trim()].filter(Boolean).join('\n')
        : oldNotes;
      await client.query(
        `UPDATE lodge_reservations
         SET check_out_date = $1,
             nightly_rate_paise = $2,
             notes = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $4 AND id = $5;`,
        [dto.checkOutDate, nightlyRatePaise, nextNotes, orgId, id],
      );
      const postedRes = await client.query<{ id: string }>(
        `SELECT id FROM lodge_charges
         WHERE organization_id = $1 AND reservation_id = $2
           AND charge_type = 'room_tariff' AND status = 'posted'
         LIMIT 1;`,
        [orgId, id],
      );
      let extensionChargeId: string | null = null;
      if (
        postedRes.rows.length > 0 &&
        extraNights > 0 &&
        nightlyRatePaise > 0
      ) {
        extensionChargeId = await this.insertRoomTariffChargeInTx(
          client,
          orgId,
          {
            reservationId: id,
            guestId: String(res.guest_id),
            chargeDate: oldCheckOut,
            nights: extraNights,
            nightlyRatePaise,
            reservationNumber,
            description: `Room tariff extension (${extraNights} night${extraNights === 1 ? '' : 's'}) — ${reservationNumber}`,
            sacCode: (res.sac_code as string | null) ?? null,
            gstRateBps: Number(res.gst_rate_bps ?? 0),
            taxInclusive: Boolean(res.tax_inclusive),
            sourceEvent: 'extension',
            actorId,
          },
        );
      }

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'extended',
        actor,
        dto.notes?.trim() || null,
        {
          checkOutDate: { before: oldCheckOut, after: dto.checkOutDate },
          nightlyRatePaise: { before: oldRate, after: nightlyRatePaise },
          extraNights,
          extensionChargeId,
        },
      );
    });
    return this.getReservationById(orgId, id);
  }

  async checkOutReservation(
    orgId: string,
    id: string,
    dto: CheckOutReservationDto,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    const actorId = this.normalizeActor(actor).userId ?? undefined;
    await this.db.tenantTransaction(orgId, async (client) => {
      const resRow = await client.query(
        `SELECT * FROM lodge_reservations WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, id],
      );
      if (resRow.rows.length === 0) {
        throw new NotFoundException(`Lodge reservation '${id}' not found.`);
      }
      const res = resRow.rows[0];
      if (res.status !== 'checked_in') {
        throw new ConflictException(
          `Only checked-in reservations can be checked out (current status: '${res.status}').`,
        );
      }
      const asOfDate = dto.asOfDate ?? getTodayKolkata();
      parseYmd(asOfDate);
      const checkInDate = toYmdString(res.check_in_date as string | Date) ?? '';
      if (checkInDate && asOfDate < checkInDate) {
        throw new BadRequestException(
          'asOfDate cannot be earlier than checkInDate.',
        );
      }
      const bookedCheckOut =
        toYmdString(res.check_out_date as string | Date) ?? asOfDate;
      const overstayNights =
        asOfDate > bookedCheckOut
          ? diffDaysBetween(bookedCheckOut, asOfDate)
          : 0;
      const nightlyRate = Number(res.nightly_rate_paise ?? 0);
      let overstayChargeId: string | null = null;
      if (overstayNights > 0 && nightlyRate > 0) {
        overstayChargeId = await this.insertRoomTariffChargeInTx(
          client,
          orgId,
          {
            reservationId: id,
            guestId: String(res.guest_id),
            chargeDate: bookedCheckOut,
            nights: overstayNights,
            nightlyRatePaise: nightlyRate,
            reservationNumber: String(res.reservation_number),
            description: `Overstay room tariff (${overstayNights} night${overstayNights === 1 ? '' : 's'}) — ${String(res.reservation_number)}`,
            sacCode: (res.sac_code as string | null) ?? null,
            gstRateBps: Number(res.gst_rate_bps ?? 0),
            taxInclusive: Boolean(res.tax_inclusive),
            sourceEvent: 'overstay',
            actorId,
          },
        );
      }
      const folioTotals = await this.getFolioTotalsInTx(client, orgId, id);
      const balanceDue =
        folioTotals.totalChargesPaise - folioTotals.totalPaymentsPaise;
      if (balanceDue > 0 && !dto.allowOutstandingBalance) {
        throw new ConflictException(
          `Reservation has an outstanding balance of ₹${(balanceDue / 100).toFixed(2)}. Confirm with allowOutstandingBalance=true to check out.`,
        );
      }

      const roomRes = await client.query<{
        id: string;
        space_id: string | null;
      }>(
        `SELECT id, space_id FROM lodge_rooms WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, res.room_id],
      );
      const room = roomRes.rows[0];

      const nextNotes = dto.notes?.trim()
        ? [res.notes, dto.notes.trim()].filter(Boolean).join('\n')
        : (res.notes as string | null);

      const finalCheckOut =
        asOfDate > bookedCheckOut ? asOfDate : bookedCheckOut;
      await client.query(
        `UPDATE lodge_reservations
         SET status = 'checked_out',
             check_out_date = $1,
             checked_out_at = CURRENT_TIMESTAMP,
             notes = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $3 AND id = $4;`,
        [finalCheckOut, nextNotes ?? null, orgId, id],
      );

      if (room) {
        await client.query(
          `UPDATE lodge_rooms
           SET operational_status = 'available',
               housekeeping_status = $1,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $2 AND id = $3;`,
          [dto.markDirty === false ? 'clean' : 'dirty', orgId, room.id],
        );

        if (room.space_id) {
          await client.query(
            `UPDATE spaces
             SET status = 'available', updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $1 AND id = $2;`,
            [orgId, room.space_id],
          );
        }
      }

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'checked_out',
        actor,
        dto.notes?.trim() || null,
        {
          checkOutDate: finalCheckOut,
          overstayNights,
          overstayChargeId,
          balanceDuePaise: balanceDue,
          allowOutstandingBalance: Boolean(dto.allowOutstandingBalance),
        },
      );
    });

    return this.getReservationById(orgId, id);
  }

  private async cancelOrNoShowReservation(
    orgId: string,
    id: string,
    targetStatus: 'cancelled' | 'no_show',
    dto: CancelReservationDto,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    const actorInfo = this.normalizeActor(actor);
    await this.db.tenantTransaction(orgId, async (client) => {
      const resRow = await client.query(
        `SELECT * FROM lodge_reservations WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, id],
      );
      if (resRow.rows.length === 0) {
        throw new NotFoundException(`Lodge reservation '${id}' not found.`);
      }
      const res = resRow.rows[0];
      if (res.status !== 'confirmed') {
        throw new ConflictException(
          `Only confirmed reservations can be marked '${targetStatus}' (current status: '${res.status}').`,
        );
      }

      await client.query(
        `UPDATE lodge_reservations
         SET status = $1,
             cancelled_at = CURRENT_TIMESTAMP,
             cancellation_reason = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $3 AND id = $4;`,
        [targetStatus, dto.reason?.trim() || null, orgId, id],
      );

      const payRes = await client.query<{ paid: string }>(
        `SELECT COALESCE(SUM(amount_paise), 0)::bigint AS paid
         FROM lodge_payments
         WHERE organization_id = $1 AND reservation_id = $2 AND status = 'posted';`,
        [orgId, id],
      );
      let voidedTariff = false;
      if (Number(payRes.rows[0]?.paid ?? 0) === 0) {
        const voidRes = await client.query<{ id: string }>(
          `UPDATE lodge_charges
           SET status = 'void',
               void_reason = $1,
               voided_at = CURRENT_TIMESTAMP,
               voided_by = $2
           WHERE organization_id = $3
             AND reservation_id = $4
             AND charge_type = 'room_tariff'
             AND status = 'posted'
           RETURNING id;`,
          [`Reservation marked ${targetStatus}`, actorInfo.userId, orgId, id],
        );
        voidedTariff = voidRes.rows.length > 0;
      }

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        targetStatus,
        actor,
        dto.reason?.trim() || null,
        { voidedTariff },
      );
    });

    return this.getReservationById(orgId, id);
  }

  async cancelReservation(
    orgId: string,
    id: string,
    dto: CancelReservationDto,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    return this.cancelOrNoShowReservation(orgId, id, 'cancelled', dto, actor);
  }

  async markNoShowReservation(
    orgId: string,
    id: string,
    dto: CancelReservationDto,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    return this.cancelOrNoShowReservation(orgId, id, 'no_show', dto, actor);
  }

  async addFolioCharge(
    orgId: string,
    reservationId: string,
    dto: CreateLodgeChargeDto,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    const actorId = this.normalizeActor(actor).userId ?? undefined;
    if (dto.chargeType !== 'discount' && dto.unitAmountPaise < 0) {
      throw new BadRequestException(
        'Only discount charges may have a negative unitAmountPaise.',
      );
    }
    if (dto.chargeType === 'discount' && dto.unitAmountPaise === 0) {
      throw new BadRequestException('Discount amount cannot be zero.');
    }

    const quantity = dto.quantity ?? 1;
    const totalPaise =
      dto.chargeType === 'discount' && dto.unitAmountPaise > 0
        ? -(quantity * dto.unitAmountPaise)
        : quantity * dto.unitAmountPaise;

    await this.db.tenantTransaction(orgId, async (client) => {
      const resRow = await client.query<{
        id: string;
        guest_id: string;
        status: string;
        sac_code: string | null;
        gst_rate_bps: number | null;
        tax_inclusive: boolean | null;
      }>(
        `SELECT id, guest_id, status, sac_code, gst_rate_bps, tax_inclusive
         FROM lodge_reservations WHERE organization_id = $1 AND id = $2;`,
        [orgId, reservationId],
      );
      if (resRow.rows.length === 0) {
        throw new NotFoundException(
          `Lodge reservation '${reservationId}' not found.`,
        );
      }
      if (
        resRow.rows[0].status === 'cancelled' ||
        resRow.rows[0].status === 'no_show'
      ) {
        throw new ConflictException(
          'Cannot add charges to a cancelled or no-show reservation.',
        );
      }

      const sacCode =
        dto.sacCode !== undefined
          ? dto.sacCode?.trim().toUpperCase() || null
          : resRow.rows[0].sac_code;
      const gstRateBps =
        dto.chargeType === 'discount'
          ? 0
          : (dto.gstRateBps ?? Number(resRow.rows[0].gst_rate_bps ?? 0));
      const taxInclusive =
        dto.taxInclusive ?? Boolean(resRow.rows[0].tax_inclusive);

      let finalTotalPaise = totalPaise;
      let taxablePaise = Math.max(0, totalPaise);
      let cgstPaise = 0;
      let sgstPaise = 0;
      let igstPaise = 0;
      let taxPaise = 0;

      if (totalPaise > 0 && gstRateBps > 0) {
        const orgTaxRes = await client.query<{
          tax_registration_number: string | null;
          tax_state_name: string | null;
        }>(
          `SELECT tax_registration_number, tax_state_name
           FROM public.organizations WHERE id = $1 LIMIT 1;`,
          [orgId],
        );
        const guestTaxRes = await client.query<{
          tax_id: string | null;
          tax_state_name: string | null;
        }>(
          `SELECT tax_id, tax_state_name FROM public.lodge_guests
           WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
          [orgId, resRow.rows[0].guest_id],
        );
        const tax = computeTaxBreakdown({
          amountPaise: totalPaise,
          gstRateBps,
          taxInclusive,
          supplierState: orgTaxRes.rows[0]?.tax_state_name ?? null,
          supplierTaxId: orgTaxRes.rows[0]?.tax_registration_number ?? null,
          recipientState: guestTaxRes.rows[0]?.tax_state_name ?? null,
          recipientTaxId: guestTaxRes.rows[0]?.tax_id ?? null,
        });
        taxablePaise = tax.taxablePaise;
        cgstPaise = tax.cgstPaise;
        sgstPaise = tax.sgstPaise;
        igstPaise = tax.igstPaise;
        taxPaise = tax.taxPaise;
        finalTotalPaise = tax.totalPaise;
      }

      const replacesChargeId = dto.replacesChargeId?.trim() || null;
      if (replacesChargeId) {
        const prevRes = await client.query<{ id: string }>(
          `SELECT id FROM lodge_charges
           WHERE organization_id = $1 AND reservation_id = $2 AND id = $3
           LIMIT 1;`,
          [orgId, reservationId, replacesChargeId],
        );
        if (prevRes.rows.length === 0) {
          throw new BadRequestException(
            `Referenced charge '${replacesChargeId}' was not found on this reservation.`,
          );
        }
      }

      const chargeId = `lchg-${crypto.randomUUID().slice(0, 12)}`;
      await client.query(
        `INSERT INTO lodge_charges (
          id, organization_id, reservation_id, guest_id, charge_date, charge_type,
          description, quantity, unit_amount_paise, total_paise,
          sac_code, gst_rate_bps, tax_inclusive,
          taxable_paise, cgst_paise, sgst_paise, igst_paise, tax_paise,
          replaces_charge_id, source_event, status, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, 'manual', 'posted', $20);`,
        [
          chargeId,
          orgId,
          reservationId,
          resRow.rows[0].guest_id,
          dto.chargeDate ?? getTodayKolkata(),
          dto.chargeType,
          dto.description.trim(),
          quantity,
          dto.unitAmountPaise,
          finalTotalPaise,
          sacCode,
          gstRateBps,
          taxInclusive,
          taxablePaise,
          cgstPaise,
          sgstPaise,
          igstPaise,
          taxPaise,
          replacesChargeId,
          actorId ?? null,
        ],
      );

      await this.touchReservationInTx(client, orgId, reservationId);

      await this.recordAuditLogInTx(
        client,
        orgId,
        reservationId,
        'charge_added',
        actor,
        dto.description.trim(),
        {
          chargeId,
          chargeType: dto.chargeType,
          totalPaise: finalTotalPaise,
          gstRateBps,
          replacesChargeId,
        },
      );
    });

    return this.getReservationById(orgId, reservationId);
  }

  async voidFolioCharge(
    orgId: string,
    chargeId: string,
    dto: VoidLodgeChargeDto,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    const actorInfo = this.normalizeActor(actor);
    const reservationId = await this.db.tenantTransaction(
      orgId,
      async (client) => {
        const chRes = await client.query<{
          id: string;
          reservation_id: string;
          charge_type: string;
          total_paise: string | number;
          status: string;
        }>(
          `SELECT id, reservation_id, charge_type, total_paise, status FROM lodge_charges
         WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
          [orgId, chargeId],
        );
        if (chRes.rows.length === 0) {
          throw new NotFoundException(`Lodge charge '${chargeId}' not found.`);
        }
        if (chRes.rows[0].status === 'void') {
          throw new ConflictException('Charge is already void.');
        }

        await client.query(
          `UPDATE lodge_charges
           SET status = 'void',
               void_reason = $1,
               voided_at = CURRENT_TIMESTAMP,
               voided_by = $2
           WHERE organization_id = $3 AND id = $4;`,
          [dto.reason.trim(), actorInfo.userId, orgId, chargeId],
        );

        await this.touchReservationInTx(
          client,
          orgId,
          chRes.rows[0].reservation_id,
        );

        await this.recordAuditLogInTx(
          client,
          orgId,
          chRes.rows[0].reservation_id,
          'charge_voided',
          actor,
          dto.reason.trim(),
          {
            chargeId,
            chargeType: chRes.rows[0].charge_type,
            totalPaise: Number(chRes.rows[0].total_paise ?? 0),
          },
        );

        return chRes.rows[0].reservation_id;
      },
    );

    return this.getReservationById(orgId, reservationId);
  }

  async recordPayment(
    orgId: string,
    reservationId: string,
    dto: RecordLodgePaymentDto,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    const actorId = this.normalizeActor(actor).userId ?? undefined;
    const paymentDate = dto.paymentDate ?? getTodayKolkata();

    await this.db.tenantTransaction(orgId, async (client) => {
      const resRow = await client.query<{
        id: string;
        guest_id: string;
        guest_name: string;
        reservation_number: string;
        property_id: string | null;
        business_id: string | null;
        status: string;
      }>(
        `SELECT r.id, r.guest_id, g.name AS guest_name, r.reservation_number,
                p.id AS property_id, rm.business_id, r.status
         FROM lodge_reservations r
         JOIN lodge_guests g ON g.id = r.guest_id
         JOIN lodge_rooms rm ON rm.id = r.room_id
         LEFT JOIN spaces sp ON sp.id = rm.space_id
         LEFT JOIN floors f ON f.id = sp.floor_id
         LEFT JOIN buildings b ON b.id = f.building_id
         LEFT JOIN properties p ON p.id = b.property_id
         WHERE r.organization_id = $1 AND r.id = $2;`,
        [orgId, reservationId],
      );
      if (resRow.rows.length === 0) {
        throw new NotFoundException(
          `Lodge reservation '${reservationId}' not found.`,
        );
      }
      const res = resRow.rows[0];

      const countRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM lodge_payments WHERE organization_id = $1;`,
        [orgId],
      );
      const seq = (countRes.rows[0]?.cnt ?? 0) + 1;
      const receiptNumber = this.makeCode('LREC', paymentDate, seq);
      const paymentId = `lpay-${crypto.randomUUID().slice(0, 12)}`;

      await client.query(
        `INSERT INTO lodge_payments (
          id, organization_id, reservation_id, guest_id, receipt_number,
          payment_date, amount_paise, payment_method, reference_number,
          status, recorded_by, notes
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'posted', $10, $11);`,
        [
          paymentId,
          orgId,
          reservationId,
          res.guest_id,
          receiptNumber,
          paymentDate,
          dto.amountPaise,
          dto.paymentMethod,
          dto.referenceNumber?.trim() || null,
          actorId ?? null,
          dto.notes?.trim() || null,
        ],
      );

      if (dto.financeAccountId) {
        const accRes = await client.query<{ id: string }>(
          `SELECT id FROM finance_accounts
           WHERE organization_id = $1 AND id = $2 AND status = 'active';`,
          [orgId, dto.financeAccountId],
        );
        if (accRes.rows.length === 0) {
          throw new BadRequestException(
            `Finance account '${dto.financeAccountId}' is invalid or archived.`,
          );
        }

        await client.query(
          `INSERT INTO finance_categories (id, organization_id, name, kind, is_system)
           VALUES ($1, $2, 'Lodge & Guesthouse', 'income', TRUE)
           ON CONFLICT (organization_id, kind, name) DO NOTHING;`,
          [`fcat-${crypto.randomUUID().slice(0, 12)}`, orgId],
        );

        const catRes = await client.query<{ id: string }>(
          `SELECT id FROM finance_categories
           WHERE organization_id = $1 AND kind = 'income' AND name = 'Lodge & Guesthouse'
           LIMIT 1;`,
          [orgId],
        );
        const categoryId = catRes.rows[0]?.id;
        const finCountRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM finance_transactions WHERE organization_id = $1;`,
          [orgId],
        );
        const finSeq = (finCountRes.rows[0]?.cnt ?? 0) + 1;
        const txNumber = this.makeCode('FIN', paymentDate, finSeq);

        await client.query(
          `INSERT INTO finance_transactions (
            id, organization_id, transaction_number, transaction_date, transaction_type,
            account_id, category_id, amount_paise, payment_method, counterparty,
            reference_number, property_id, business_id, source_type, source_id, status, recorded_by, notes
          ) VALUES (
            $1, $2, $3, $4, 'income',
            $5, $6, $7, $8, $9,
            $10, $11, $12, 'lodge_payment', $13, 'posted', $14, $15
          );`,
          [
            `fin-${crypto.randomUUID().slice(0, 12)}`,
            orgId,
            txNumber,
            paymentDate,
            dto.financeAccountId,
            categoryId,
            dto.amountPaise,
            dto.paymentMethod,
            res.guest_name,
            dto.referenceNumber?.trim() || receiptNumber,
            res.property_id,
            res.business_id,
            paymentId,
            actorId ?? null,
            `Lodge receipt ${receiptNumber} (${res.reservation_number})`,
          ],
        );
      }

      await this.touchReservationInTx(client, orgId, reservationId);

      await this.recordAuditLogInTx(
        client,
        orgId,
        reservationId,
        'payment_recorded',
        actor,
        dto.notes?.trim() || null,
        {
          paymentId,
          receiptNumber,
          amountPaise: dto.amountPaise,
          paymentMethod: dto.paymentMethod,
        },
      );
    });

    return this.getReservationById(orgId, reservationId);
  }

  async reversePayment(
    orgId: string,
    paymentId: string,
    dto: ReverseLodgePaymentDto,
    actor?: ActorInput,
  ): Promise<LodgeReservation> {
    const actorId = this.normalizeActor(actor).userId ?? undefined;
    const reservationId = await this.db.tenantTransaction(
      orgId,
      async (client) => {
        const pRes = await client.query<{
          id: string;
          reservation_id: string;
          receipt_number: string;
          amount_paise: string | number;
          status: string;
        }>(
          `SELECT id, reservation_id, receipt_number, amount_paise, status
         FROM lodge_payments
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
          [orgId, paymentId],
        );
        if (pRes.rows.length === 0) {
          throw new NotFoundException(
            `Lodge payment '${paymentId}' not found.`,
          );
        }
        const p = pRes.rows[0];
        if (p.status === 'reversed') {
          throw new ConflictException(
            'Lodge payment receipt has already been reversed.',
          );
        }

        await client.query(
          `UPDATE lodge_payments
         SET status = 'reversed',
             reversed_at = CURRENT_TIMESTAMP,
             reversal_reason = $1,
             reversed_by = $2
         WHERE organization_id = $3 AND id = $4;`,
          [dto.reason.trim(), actorId ?? null, orgId, paymentId],
        );

        await client.query(
          `UPDATE finance_transactions
         SET status = 'reversed',
             reversed_at = CURRENT_TIMESTAMP,
             reversal_reason = $1,
             reversed_by = $2
         WHERE organization_id = $3
           AND source_type = 'lodge_payment'
           AND source_id = $4
           AND status = 'posted';`,
          [
            `Lodge receipt ${p.receipt_number} reversed: ${dto.reason.trim()}`,
            actorId ?? null,
            orgId,
            paymentId,
          ],
        );

        await this.touchReservationInTx(client, orgId, p.reservation_id);

        await this.recordAuditLogInTx(
          client,
          orgId,
          p.reservation_id,
          'payment_reversed',
          actor,
          dto.reason.trim(),
          {
            paymentId,
            receiptNumber: p.receipt_number,
            amountPaise: Number(p.amount_paise ?? 0),
          },
        );

        return p.reservation_id;
      },
    );

    return this.getReservationById(orgId, reservationId);
  }

  async getSummary(
    orgId: string,
    scope?: {
      businessIds: 'all' | string[];
      propertyIds: 'all' | string[];
    },
  ): Promise<LodgeSummary> {
    const key = hashCacheKey({
      businessIds:
        scope === undefined
          ? 'all'
          : scope.businessIds === 'all'
            ? 'all'
            : [...new Set(scope.businessIds)].sort(),
      propertyIds:
        scope === undefined
          ? 'all'
          : scope.propertyIds === 'all'
            ? 'all'
            : [...new Set(scope.propertyIds)].sort(),
      today: getTodayKolkata(),
    });
    const loader = () => this.loadSummary(orgId, scope);
    if (!this.cache) return loader();
    return this.cache.remember(
      {
        orgId,
        namespace: CACHE_NAMESPACES.LODGE,
        key: `summary:${key}`,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      loader,
    );
  }

  private async loadSummary(
    orgId: string,
    scope?: {
      businessIds: 'all' | string[];
      propertyIds: 'all' | string[];
    },
  ): Promise<LodgeSummary> {
    const today = getTodayKolkata();
    const parts = parseYmd(today);
    const monthStart = formatYmd(parts.year, parts.month, 1);
    const monthEnd = formatYmd(
      parts.year,
      parts.month,
      daysInMonth(parts.year, parts.month),
    );

    const isScoped = Boolean(
      scope && (scope.businessIds !== 'all' || scope.propertyIds !== 'all'),
    );
    const buildRmScope = (baseParams: unknown[]) => {
      if (!scope || !isScoped) return { clause: '', params: baseParams };
      const next = [...baseParams];
      let pIdx = next.length + 1;
      const conds: string[] = [];
      if (scope.businessIds === 'all') {
        conds.push('rm.business_id IS NOT NULL');
      } else if (scope.businessIds.length > 0) {
        conds.push(`rm.business_id = ANY($${pIdx++}::text[])`);
        next.push(scope.businessIds);
      }
      if (scope.propertyIds === 'all') {
        conds.push('b.property_id IS NOT NULL');
      } else if (scope.propertyIds.length > 0) {
        conds.push(`b.property_id = ANY($${pIdx++}::text[])`);
        next.push(scope.propertyIds);
      }
      if (conds.length === 0)
        return { clause: 'AND FALSE', params: baseParams };
      return { clause: `AND (${conds.join(' OR ')})`, params: next };
    };

    const roomScope = buildRmScope([orgId]);
    const stayScope = buildRmScope([orgId, today]);
    const moneyScope = buildRmScope([orgId, monthStart, monthEnd]);

    const [roomRes, stayRes, moneyRes] = await this.db.tenantTransaction(
      orgId,
      (client) =>
        runSequentially([
          () =>
            client.query(
              `SELECT
              COUNT(*)::int AS "totalRooms",
              COUNT(*) FILTER (WHERE rm.is_sellable = TRUE)::int AS "sellableRooms",
              COUNT(*) FILTER (
                WHERE rm.is_sellable = TRUE
                  AND rm.operational_status = 'available'
                  AND rm.housekeeping_status != 'out_of_order'
              )::int AS "availableRooms",
              COUNT(*) FILTER (WHERE rm.operational_status = 'occupied')::int AS "occupiedRooms",
              COUNT(*) FILTER (
                WHERE rm.operational_status = 'maintenance' OR rm.housekeeping_status = 'out_of_order'
              )::int AS "maintenanceRooms",
              COUNT(*) FILTER (WHERE rm.housekeeping_status = 'dirty')::int AS "dirtyRooms"
            FROM lodge_rooms rm
            LEFT JOIN spaces s ON s.id = rm.space_id
            LEFT JOIN floors f ON f.id = s.floor_id
            LEFT JOIN buildings b ON b.id = f.building_id
            WHERE rm.organization_id = $1 AND (s.id IS NULL OR s.status != 'inactive')
              ${roomScope.clause};`,
              roomScope.params,
            ),
          () =>
            client.query(
              `SELECT
              COUNT(*) FILTER (WHERE r.status = 'confirmed' AND r.check_in_date = $2::date)::int AS "arrivalsTodayCount",
              COUNT(*) FILTER (WHERE r.status = 'checked_in' AND r.check_out_date = $2::date)::int AS "departuresTodayCount",
              COUNT(*) FILTER (WHERE r.status = 'checked_in')::int AS "inHouseCount",
              COUNT(*) FILTER (WHERE r.status = 'confirmed' AND r.check_in_date >= $2::date)::int AS "confirmedUpcomingCount"
            FROM lodge_reservations r
            JOIN lodge_rooms rm ON rm.id = r.room_id
            LEFT JOIN spaces s ON s.id = rm.space_id
            LEFT JOIN floors f ON f.id = s.floor_id
            LEFT JOIN buildings b ON b.id = f.building_id
            WHERE r.organization_id = $1
              ${stayScope.clause};`,
              stayScope.params,
            ),
          () =>
            client.query(
              `SELECT
              COALESCE((
                SELECT SUM(lp.amount_paise)
                FROM lodge_payments lp
                JOIN lodge_reservations r ON r.id = lp.reservation_id
                JOIN lodge_rooms rm ON rm.id = r.room_id
                LEFT JOIN spaces s ON s.id = rm.space_id
                LEFT JOIN floors f ON f.id = s.floor_id
                LEFT JOIN buildings b ON b.id = f.building_id
                WHERE lp.organization_id = $1
                  AND lp.status = 'posted'
                  AND lp.payment_date BETWEEN $2::date AND $3::date
                  ${moneyScope.clause}
              ), 0)::bigint AS "collectedThisMonthPaise",
              COALESCE((
                SELECT SUM(
                  GREATEST(
                    0,
                    COALESCE((SELECT SUM(lc.total_paise) FROM lodge_charges lc WHERE lc.reservation_id = lr.id AND lc.status = 'posted'), 0)
                    - COALESCE((SELECT SUM(lp.amount_paise) FROM lodge_payments lp WHERE lp.reservation_id = lr.id AND lp.status = 'posted'), 0)
                  )
                )
                FROM lodge_reservations lr
                JOIN lodge_rooms rm ON rm.id = lr.room_id
                LEFT JOIN spaces s ON s.id = rm.space_id
                LEFT JOIN floors f ON f.id = s.floor_id
                LEFT JOIN buildings b ON b.id = f.building_id
                WHERE lr.organization_id = $1
                  AND lr.status IN ('confirmed', 'checked_in', 'checked_out')
                  ${moneyScope.clause}
              ), 0)::bigint AS "totalOutstandingFolioPaise";`,
              moneyScope.params,
            ),
        ]),
    );

    const rm = roomRes.rows[0] ?? {};
    const st = stayRes.rows[0] ?? {};
    const mn = moneyRes.rows[0] ?? {};

    const sellableRooms = Number(rm.sellableRooms ?? 0);
    const occupiedRooms = Number(rm.occupiedRooms ?? 0);

    return {
      asOfDate: today,
      timezone: 'Asia/Kolkata',
      totalRooms: Number(rm.totalRooms ?? 0),
      sellableRooms,
      availableRooms: Number(rm.availableRooms ?? 0),
      occupiedRooms,
      maintenanceRooms: Number(rm.maintenanceRooms ?? 0),
      dirtyRooms: Number(rm.dirtyRooms ?? 0),
      occupancyPercent:
        sellableRooms > 0
          ? Math.round((occupiedRooms / sellableRooms) * 100)
          : 0,
      arrivalsTodayCount: Number(st.arrivalsTodayCount ?? 0),
      departuresTodayCount: Number(st.departuresTodayCount ?? 0),
      inHouseCount: Number(st.inHouseCount ?? 0),
      confirmedUpcomingCount: Number(st.confirmedUpcomingCount ?? 0),
      collectedThisMonthPaise: Number(mn.collectedThisMonthPaise ?? 0),
      totalOutstandingFolioPaise: Number(mn.totalOutstandingFolioPaise ?? 0),
    };
  }

  async getSpacePropertyId(
    orgId: string,
    spaceId: string,
  ): Promise<string | null> {
    const res = await this.db.tenantQuery<{ property_id: string }>(
      orgId,
      `SELECT b.property_id
       FROM spaces s
       JOIN floors f ON f.id = s.floor_id
       JOIN buildings b ON b.id = f.building_id
       WHERE s.organization_id = $1 AND s.id = $2
       LIMIT 1;`,
      [orgId, spaceId],
    );
    return res.rows[0]?.property_id ?? null;
  }

  /** Entities a guest has stayed at; an empty list means the guest is unassigned. */
  async getGuestScope(
    orgId: string,
    guestId: string,
  ): Promise<
    Array<{ businessId?: string | null; propertyId?: string | null }>
  > {
    const res = await this.db.tenantQuery<{
      business_id: string | null;
      property_id: string | null;
    }>(
      orgId,
      `SELECT DISTINCT rm.business_id, b.property_id
       FROM lodge_reservations lr
       JOIN lodge_rooms rm ON rm.id = lr.room_id
       LEFT JOIN spaces sp ON sp.id = rm.space_id
       LEFT JOIN floors f ON f.id = sp.floor_id
       LEFT JOIN buildings b ON b.id = f.building_id
       LEFT JOIN lodge_reservation_guests lrg
         ON lrg.organization_id = lr.organization_id
        AND lrg.reservation_id = lr.id
       WHERE lr.organization_id = $1
         AND (lr.guest_id = $2 OR lrg.guest_id = $2);`,
      [orgId, guestId],
    );
    return res.rows.map((r) => ({
      businessId: r.business_id ?? null,
      propertyId: r.property_id ?? null,
    }));
  }

  async getRoomScope(
    orgId: string,
    roomId: string,
  ): Promise<{ businessId?: string | null; propertyId?: string | null }> {
    const res = await this.db.tenantQuery<{
      business_id: string | null;
      property_id: string | null;
    }>(
      orgId,
      `SELECT rm.business_id, b.property_id
       FROM lodge_rooms rm
       LEFT JOIN spaces s ON s.id = rm.space_id
       LEFT JOIN floors f ON f.id = s.floor_id
       LEFT JOIN buildings b ON b.id = f.building_id
       WHERE rm.organization_id = $1 AND rm.id = $2
       LIMIT 1;`,
      [orgId, roomId],
    );
    return {
      businessId: res.rows[0]?.business_id ?? null,
      propertyId: res.rows[0]?.property_id ?? null,
    };
  }

  async getReservationScope(
    orgId: string,
    reservationId: string,
  ): Promise<{ businessId?: string | null; propertyId?: string | null }> {
    const res = await this.db.tenantQuery<{
      business_id: string | null;
      property_id: string | null;
    }>(
      orgId,
      `SELECT rm.business_id, b.property_id
       FROM lodge_reservations lr
       JOIN lodge_rooms rm ON rm.id = lr.room_id
       LEFT JOIN spaces s ON s.id = rm.space_id
       LEFT JOIN floors f ON f.id = s.floor_id
       LEFT JOIN buildings b ON b.id = f.building_id
       WHERE lr.organization_id = $1 AND lr.id = $2
       LIMIT 1;`,
      [orgId, reservationId],
    );
    return {
      businessId: res.rows[0]?.business_id ?? null,
      propertyId: res.rows[0]?.property_id ?? null,
    };
  }

  async getChargeScope(
    orgId: string,
    chargeId: string,
  ): Promise<{ businessId?: string | null; propertyId?: string | null }> {
    const res = await this.db.tenantQuery<{
      business_id: string | null;
      property_id: string | null;
    }>(
      orgId,
      `SELECT rm.business_id, b.property_id
       FROM lodge_charges lc
       JOIN lodge_reservations lr ON lr.id = lc.reservation_id
       JOIN lodge_rooms rm ON rm.id = lr.room_id
       LEFT JOIN spaces s ON s.id = rm.space_id
       LEFT JOIN floors f ON f.id = s.floor_id
       LEFT JOIN buildings b ON b.id = f.building_id
       WHERE lc.organization_id = $1 AND lc.id = $2
       LIMIT 1;`,
      [orgId, chargeId],
    );
    return {
      businessId: res.rows[0]?.business_id ?? null,
      propertyId: res.rows[0]?.property_id ?? null,
    };
  }

  async getPaymentScope(
    orgId: string,
    paymentId: string,
  ): Promise<{ businessId?: string | null; propertyId?: string | null }> {
    const res = await this.db.tenantQuery<{
      business_id: string | null;
      property_id: string | null;
    }>(
      orgId,
      `SELECT rm.business_id, b.property_id
       FROM lodge_payments lp
       JOIN lodge_reservations lr ON lr.id = lp.reservation_id
       JOIN lodge_rooms rm ON rm.id = lr.room_id
       LEFT JOIN spaces s ON s.id = rm.space_id
       LEFT JOIN floors f ON f.id = s.floor_id
       LEFT JOIN buildings b ON b.id = f.building_id
       WHERE lp.organization_id = $1 AND lp.id = $2
       LIMIT 1;`,
      [orgId, paymentId],
    );
    return {
      businessId: res.rows[0]?.business_id ?? null,
      propertyId: res.rows[0]?.property_id ?? null,
    };
  }
}
