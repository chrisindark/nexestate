import {
  Property,
  PropertiesSummary,
  Building,
  Floor,
  Space,
  SpaceType,
  SpaceStatus,
  Business,
  BusinessesSummary,
  BusinessType,
  DashboardSummary,
  DashboardOverview,
  DashboardSection,
  Product,
  InventoryTransaction,
  InventoryTransactionType,
  BarcodeReference,
  BarcodeReferenceSyncPage,
  BarcodeScanResult,
  BarcodeKind,
  BulkImportProductsResult,
  CopyProductsResult,
  SalesOrder,
  SalesOrderPayment,
  SalesReturn,
  SalesReturnRefundMethod,
  SplitTenderMethod,
  OrderDocumentType,
  OrderPaymentMethod,
  PaymentState,
  PosCustomer,
  PosCustomerLedgerResponse,
  PosCustomerPayment,
  PosHeldOrder,
  PosHeldOrderItem,
  OtcItem,
  VendorBill,
  PrintableReceipt,
  PosDailySummary,
  ShopExpense,
  DayEndReconciliation,
  PosShift,
  PosShiftListResponse,
  PrintReceiptAck,
  CashDrawerKickAck,
  PaymentMethod,
  ExpenseCategory,
  Tenant,
  TenantType,
  TenantStatus,
  Lease,
  LeaseType,
  LeaseBillingFrequency,
  LeaseBillingTiming,
  LeaseStatus,
  RentCharge,
  RentChargeType,
  RentChargeStatus,
  RentPayment,
  RentPaymentMethod,
  RentSummary,
  BulkVoidChargesResult,
  PaginatedResult,
  FinanceAccount,
  FinanceAccountType,
  FinanceCategory,
  FinanceCategoryKind,
  FinanceDomain,
  FinanceReconciliationReport,
  FinanceSummary,
  FinanceTransaction,
  FinanceTransactionType,
  LodgeChargeType,
  LodgeGuest,
  LodgeHousekeepingStatus,
  LodgeOperationalStatus,
  LodgeReservation,
  LodgeReservationStatus,
  LodgeSettlementPreview,
  LodgeRoom,
  LodgeRoomCategory,
  LodgeSummary,
  DormAllocation,
  DormAllocationStatus,
  DormSettlementPreview,
  DormBed,
  DormBedType,
  DormRoom,
  DormBillingCycle,
  DormFeeChargeType,
  DormGenderPolicy,
  DormHousekeepingStatus,
  DormOperationalStatus,
  DormResident,
  DormitorySummary,
  AppModuleKey,
  AccessLevel,
  ScopeType,
  MemberRole,
  OnboardingPreset,
  OrganizationSettings,
  OrgUsage,
  OrganizationMember,
  InviteRoleTemplate,
  OrganizationInvitation,
  CreateInvitationResponse,
  InvitationPreview,
  PlatformAccount,
  AdminOrganization,
  AdminOverview,
  AdminFunnelResponse,
  OrgPlan,
  SupportTicket,
  SupportTicketStatus,
  CreateSupportTicketInput,
  OrganizationExport,
  ActiveSessionsResponse,
  RevokeOtherSessionsResponse,
  RevokeSessionResponse,
  SelfPurgeOrganizationPayload,
  SelfPurgeOrganizationResult,
  DemoMode,
  DemoStatus,
  DemoSeedResult,
  DemoResetResult,
  ImportEntityType,
  ImportFileFormat,
  ImportDuplicateMode,
  ImportStockMode,
  ImportExecutionResult,
  ImportTemplateMetadata,
  PosCashier,
  PosCashierListResponse,
  PosCashierRole,
  PosCashierSession,
  PosCashierSettings,
  PosCounterHotkeys,
  PosCounterSettings,
  UniversalSearchResponse,
  DocumentEntityType,
  DocumentCategory,
  VaultDocument,
  DocumentUploadIntent,
  DocumentDownloadLink,
  AuditCategory,
  AuditLogListResponse,
  AuditRetentionSummary,
  AdminJobsListResponse,
  AdminJobRunResult,
  PurgeOrganizationInput,
  PurgeOrganizationResult,
  NotificationTriggerType,
  NotificationChannel,
  NotificationStatus,
  NotificationSettings,
  NotificationLogEntry,
  SendNotificationInput,
  SendNotificationResult,
  OrganizationTaxProfile,
  AccountingTaxSummary,
  BusinessDaypart,
  DietType,
  InventoryAuditSession,
  KitchenTicket,
  KotStatus,
  MoneyInvariantReport,
  PosCashMovement,
  PosServiceSlot,
  PosSlotType,
  ProductBarcodeAlias,
  ProductBomItem,
  PublicCafeMenuResponse,
  StockReceiving,
  Supplier,
  SupplierType,
  WeightedBarcodeRule,
  CreatePaymentLinkResponse,
  FeatureFlagAdminView,
  FeatureFlagDefinition,
  IssuePortalTokenResponse,
  MaintenanceCategory,
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTicket,
  OrganizationFeatureFlagOverride,
  OrganizationLocaleSettings,
  OrganizationPaymentSettings,
  OwnerDigestFrequency,
  OwnerDigestLog,
  OwnerDigestSettings,
  OwnerDigestSummary,
  PaymentLink,
  PaymentLinkProvider,
  PaymentLinkStatus,
  PaymentLinkTargetType,
  PortalAccessToken,
  PortalSubjectType,
  PublicPaymentLinkView,
  PublicPortalSummary,
  ResolvedFeatureFlags,
  UtilityMeter,
  UtilityMeterType,
  UtilityReading,
  UtilityReadingStatus,
  UtilityTargetType,
} from '@nexestate/types';

import {
  createCorrelationId,
  getSupabaseClient,
  logWebEvent,
} from '@nexestate/supabase';
import { buildApiCacheKey, cachedFetch, clearApiCache } from './api-cache';
import {
  clearPosCashierSession,
  getPosCashierToken,
  setPosCashierSession,
} from './pos-cashier-token';
import { captureApiError } from './sentry';
import { clearTwoFactorGrant, getTwoFactorGrant } from './two-factor-grant';

const CORRELATION_ID_HEADER = 'X-Correlation-ID';
const REQUEST_ID_HEADER = 'X-Request-ID';
const SAFE_CORRELATION_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;

function normalizeApiBase(rawUrl: string | undefined): string {
  const trimmed = (rawUrl || 'http://localhost:4000').trim().replace(/\/+$/, '');
  return trimmed;
}

export function withCorrelationHeaders(headersInit?: HeadersInit): Headers {
  const headers = new Headers(headersInit);
  const suppliedCorrelation = headers.get(CORRELATION_ID_HEADER)?.trim();
  const correlationId =
    suppliedCorrelation && SAFE_CORRELATION_ID_RE.test(suppliedCorrelation)
      ? suppliedCorrelation
      : createCorrelationId();
  headers.set(CORRELATION_ID_HEADER, correlationId);
  const suppliedRequest = headers.get(REQUEST_ID_HEADER)?.trim();
  if (!suppliedRequest || !SAFE_CORRELATION_ID_RE.test(suppliedRequest)) {
    headers.set(REQUEST_ID_HEADER, correlationId);
  }
  return headers;
}

export function fetchWithCorrelation(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  return fetch(input, {
    ...init,
    headers: withCorrelationHeaders(init?.headers),
  });
}

// Same-origin `/api/*` rewrite in next.config.ts keeps browser calls free of
// CORS preflight. Set NEXT_PUBLIC_API_PROXY=false to call the API origin directly.
export const API_BASE =
  process.env.NEXT_PUBLIC_API_PROXY === 'false'
    ? normalizeApiBase(process.env.NEXT_PUBLIC_API_URL)
    : '';

let tokenGetter: () => string | null = () => null;
let activeOrgGetter: () => string | null = () => null;
let impersonationGetter: () => string | null = () => null;

export function setAuthTokenProvider(getter: () => string | null) {
  tokenGetter = getter;
}

export function setActiveOrgIdProvider(getter: () => string | null) {
  activeOrgGetter = getter;
}

export function setImpersonationProvider(getter: () => string | null) {
  impersonationGetter = getter;
}

async function resolveAccessToken(): Promise<string | null> {
  const current = tokenGetter();
  if (current) return current;

  const supabase = getSupabaseClient();
  if (!supabase) return null;

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token ?? null;
  } catch {
    return null;
  }
}

export type ApiFetchInit = RequestInit & {
  bypassCache?: boolean;
};

export async function apiFetch(
  input: string,
  init: ApiFetchInit = {},
): Promise<Response> {
  const { bypassCache, ...fetchInit } = init;
  const headers = new Headers(fetchInit.headers);
  if (!headers.has('Authorization')) {
    const token = await resolveAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  if (!headers.has('x-organization-id')) {
    const orgId = activeOrgGetter();
    if (orgId) {
      headers.set('x-organization-id', orgId);
    }
  }
  const twoFactorGrant = getTwoFactorGrant();
  if (twoFactorGrant && !headers.has('x-2fa-token')) {
    headers.set('x-2fa-token', twoFactorGrant);
  }
  if (!headers.has('x-impersonation-id')) {
    const impersonationId = impersonationGetter();
    if (impersonationId) {
      headers.set('x-impersonation-id', impersonationId);
    }
  }
  const suppliedCorrelationId = headers.get('X-Correlation-ID')?.trim();
  const correlationId =
    suppliedCorrelationId && SAFE_CORRELATION_ID_RE.test(suppliedCorrelationId)
      ? suppliedCorrelationId
      : createCorrelationId();
  headers.set('X-Correlation-ID', correlationId);
  if (!headers.has(REQUEST_ID_HEADER)) {
    headers.set(REQUEST_ID_HEADER, correlationId);
  }

  const method = (fetchInit.method ?? 'GET').toUpperCase();
  const isRead = method === 'GET' || method === 'HEAD';
  const key = isRead ? buildApiCacheKey(input, headers) : null;
  const orgIdForLog = headers.get('x-organization-id');
  const runtime = typeof window === 'undefined' ? 'server' : 'browser';

  const executeFetch = async (): Promise<Response> => {
    const startedAt = Date.now();
    try {
      const res = await fetch(input, { ...fetchInit, headers });
      const durationMs = Date.now() - startedAt;
      const serverCid = res.headers.get('X-Correlation-ID') ?? correlationId;

      let errorMessage: string | undefined;
      if (!res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          try {
            const errBody = (await res.clone().json()) as {
              message?: string | string[];
            };
            if (errBody?.message) {
              errorMessage = Array.isArray(errBody.message)
                ? errBody.message.join(', ')
                : errBody.message;
            }
          } catch {
            // ignore non-JSON error bodies
          }
        }
        errorMessage ??= res.statusText || `HTTP ${res.status}`;
      }

      logWebEvent({
        kind: 'api',
        runtime,
        operation: `api.${method}`,
        method,
        url: input,
        status: res.status,
        statusText: res.statusText || undefined,
        ok: res.ok,
        durationMs,
        errorMessage,
        organizationId: orgIdForLog,
        correlationId: serverCid,
      });
      if (res.status >= 500) {
        captureApiError(
          new Error(
            `API ${method} ${input.split('?')[0]} failed (${res.status})`,
          ),
          {
            method,
            url: input,
            status: res.status,
            correlationId: serverCid,
            organizationId: orgIdForLog,
          },
        );
      }
      return res;
    } catch (error) {
      logWebEvent({
        kind: 'api',
        runtime,
        level: 'error',
        operation: `api.${method}`,
        method,
        url: input,
        status: null,
        ok: false,
        durationMs: Date.now() - startedAt,
        errorMessage: error instanceof Error ? error.message : String(error),
        organizationId: orgIdForLog,
        correlationId,
      });
      captureApiError(error, {
        method,
        url: input,
        status: null,
        correlationId,
        organizationId: orgIdForLog,
      });
      throw error;
    }
  };

  const response = await cachedFetch(key, executeFetch, { bypassCache });

  if (!isRead && response.ok) {
    clearApiCache();
  }
  return response;
}

export const ACCOUNT_PENDING_APPROVAL = 'ACCOUNT_PENDING_APPROVAL';
export const ACCOUNT_REVOKED = 'ACCOUNT_REVOKED';
export const TWO_FACTOR_REQUIRED = 'TWO_FACTOR_REQUIRED';
export const TWO_FACTOR_INVALID_CODE = 'TWO_FACTOR_INVALID_CODE';
export const TWO_FACTOR_LOCKED = 'TWO_FACTOR_LOCKED';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

// --- Platform admin (signup approval gate) ---
export async function fetchAdminAccounts(
  status?: 'pending' | 'approved' | 'revoked',
): Promise<PlatformAccount[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/admin/accounts${query}`, {
    cache: 'no-store',
  });
  return handleResponse<PlatformAccount[]>(res);
}

export async function decideAccount(
  userId: string,
  action: 'accept' | 'revoke',
  note?: string,
): Promise<PlatformAccount> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/admin/accounts/${encodeURIComponent(userId)}/${action}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: note ?? null }),
    },
  );
  return handleResponse<PlatformAccount>(res);
}

export async function fetchAdminOrganizations(options?: {
  search?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<AdminOrganization>> {
  const params = new URLSearchParams();
  if (options?.search) params.set('search', options.search);
  if (options?.page) params.set('page', String(options.page));
  if (options?.limit) params.set('limit', String(options.limit));
  const query = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/admin/organizations${query}`, {
    cache: 'no-store',
  });
  return handleResponse<PaginatedResult<AdminOrganization>>(res);
}

export async function fetchAdminOverview(): Promise<AdminOverview> {
  const res = await apiFetch(`${API_BASE}/api/v1/admin/overview`, {
    cache: 'no-store',
  });
  return handleResponse<AdminOverview>(res);
}

export async function fetchAdminFunnel(options?: {
  page?: number;
  limit?: number;
}): Promise<AdminFunnelResponse> {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', String(options.page));
  if (options?.limit) params.set('limit', String(options.limit));
  const query = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/admin/funnel${query}`, {
    cache: 'no-store',
  });
  return handleResponse<AdminFunnelResponse>(res);
}

export async function updateAdminOrganizationQuota(
  orgId: string,
  data: {
    plan?: OrgPlan;
    propertyPlan?: OrgPlan;
    posPlan?: OrgPlan;
    billingExempt?: boolean;
    auditRetentionDays?: number | null;
  },
): Promise<AdminOrganization> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/admin/organizations/${encodeURIComponent(orgId)}/quota`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<AdminOrganization>(res);
}

export async function purgeAdminOrganization(
  orgId: string,
  data: PurgeOrganizationInput,
): Promise<PurgeOrganizationResult> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/admin/organizations/${encodeURIComponent(orgId)}/purge`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<PurgeOrganizationResult>(res);
}

export async function fetchAdminJobs(): Promise<AdminJobsListResponse> {
  const res = await apiFetch(`${API_BASE}/api/v1/internal/jobs`, {
    cache: 'no-store',
  });
  return handleResponse<AdminJobsListResponse>(res);
}

export async function runAdminJob(options?: {
  jobName?: string;
  idempotencyKey?: string;
}): Promise<{ results: AdminJobRunResult[] }> {
  const res = await apiFetch(`${API_BASE}/api/v1/internal/jobs/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options ?? {}),
  });
  return handleResponse<{ results: AdminJobRunResult[] }>(res);
}

// --- Tenant & Guest Notifications (P2.3) ---

export async function fetchNotificationSettings(): Promise<NotificationSettings> {
  const res = await apiFetch(`${API_BASE}/api/v1/notifications/settings`, {
    cache: 'no-store',
  });
  return handleResponse<NotificationSettings>(res);
}

export async function updateNotificationSettings(
  data: Partial<Omit<NotificationSettings, 'organizationId' | 'updatedAt'>>,
): Promise<NotificationSettings> {
  const res = await apiFetch(`${API_BASE}/api/v1/notifications/settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<NotificationSettings>(res);
}

export async function fetchNotificationLogs(filters?: {
  triggerType?: NotificationTriggerType | '';
  channel?: NotificationChannel | '';
  status?: NotificationStatus | '';
  search?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<NotificationLogEntry>> {
  const params = new URLSearchParams();
  if (filters?.triggerType) params.set('triggerType', filters.triggerType);
  if (filters?.channel) params.set('channel', filters.channel);
  if (filters?.status) params.set('status', filters.status);
  if (filters?.search) params.set('search', filters.search);
  if (filters?.page) params.set('page', String(filters.page));
  if (filters?.limit) params.set('limit', String(filters.limit));
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/notifications/logs${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<PaginatedResult<NotificationLogEntry>>(res);
}

export async function sendNotification(
  data: SendNotificationInput,
): Promise<SendNotificationResult> {
  const res = await apiFetch(`${API_BASE}/api/v1/notifications/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<SendNotificationResult>(res);
}

export function dispatchUnauthorized(status = 401): void {
  clearApiCache();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('auth:unauthorized', { detail: { status } }),
    );
  }
}

export async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    const rawMessage = errorBody.message || `Request failed with status ${res.status}`;
    const message = Array.isArray(rawMessage) ? rawMessage.join(', ') : rawMessage;

    if (
      res.status === 401 &&
      message !== TWO_FACTOR_INVALID_CODE &&
      message !== TWO_FACTOR_LOCKED
    ) {
      dispatchUnauthorized(res.status);
    }
    if (
      message === TWO_FACTOR_REQUIRED &&
      typeof window !== 'undefined'
    ) {
      clearTwoFactorGrant();
      window.dispatchEvent(
        new CustomEvent('two-factor:required', { detail: message }),
      );
    }

    throw new ApiError(message, res.status);
  }
  if (res.status === 204) {
    return {} as T;
  }
  return res.json();
}

// --- Dashboard API ---
export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const res = await apiFetch(`${API_BASE}/api/v1/dashboard/summary`, { cache: 'no-store' });
  return handleResponse<DashboardSummary>(res);
}

export async function fetchDashboardOverview(
  sections: DashboardSection[],
): Promise<DashboardOverview> {
  const query = sections.length ? `?sections=${encodeURIComponent(sections.join(','))}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/dashboard/overview${query}`, {
    cache: 'no-store',
  });
  return handleResponse<DashboardOverview>(res);
}

// --- Properties API ---
export async function fetchProperties(): Promise<Property[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/properties`, { cache: 'no-store' });
  return handleResponse<Property[]>(res);
}

export async function fetchPropertiesSummary(): Promise<PropertiesSummary> {
  const res = await apiFetch(`${API_BASE}/api/v1/properties/summary`, { cache: 'no-store' });
  return handleResponse<PropertiesSummary>(res);
}

export async function fetchPropertiesPage(query: {
  page: number;
  limit: number;
  search?: string;
  status?: 'active' | 'inactive' | 'all';
  sortBy?: 'newest' | 'name-asc' | 'spaces-desc' | 'occupancy-desc';
}): Promise<PaginatedResult<Property>> {
  const params = new URLSearchParams();
  params.set('page', String(query.page));
  params.set('limit', String(query.limit));
  if (query.search) params.set('search', query.search);
  if (query.status) params.set('status', query.status);
  if (query.sortBy) params.set('sortBy', query.sortBy);
  const res = await apiFetch(`${API_BASE}/api/v1/properties?${params.toString()}`, {
    cache: 'no-store',
  });
  return handleResponse<PaginatedResult<Property>>(res);
}

export async function fetchProperty(id: string): Promise<Property> {
  const res = await apiFetch(`${API_BASE}/api/v1/properties/${id}`, { cache: 'no-store' });
  return handleResponse<Property>(res);
}

export async function createProperty(data: {
  name: string;
  addressLine1: string;
  city: string;
  state: string;
  pincode: string;
  status?: 'active' | 'inactive';
}): Promise<Property> {
  const res = await apiFetch(`${API_BASE}/api/v1/properties`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Property>(res);
}

export async function updateProperty(
  id: string,
  data: Partial<{
    name: string;
    addressLine1: string;
    city: string;
    state: string;
    pincode: string;
    status: 'active' | 'inactive';
  }>,
): Promise<Property> {
  const res = await apiFetch(`${API_BASE}/api/v1/properties/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Property>(res);
}

export async function deleteProperty(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/v1/properties/${id}`, { method: 'DELETE' });
  return handleResponse<void>(res);
}

// --- Buildings API ---
export async function fetchBuildings(propertyId: string): Promise<Building[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/properties/${propertyId}/buildings`, { cache: 'no-store' });
  return handleResponse<Building[]>(res);
}

export async function createBuilding(
  propertyId: string,
  data: { name: string; status?: 'active' | 'maintenance' | 'inactive' },
): Promise<Building> {
  const res = await apiFetch(`${API_BASE}/api/v1/properties/${propertyId}/buildings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Building>(res);
}

export async function updateBuilding(
  id: string,
  data: Partial<{ name: string; status: 'active' | 'maintenance' | 'inactive' }>,
): Promise<Building> {
  const res = await apiFetch(`${API_BASE}/api/v1/buildings/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Building>(res);
}

export async function deleteBuilding(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/v1/buildings/${id}`, { method: 'DELETE' });
  return handleResponse<void>(res);
}

// --- Floors API ---
export async function fetchFloors(buildingId: string): Promise<Floor[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/buildings/${buildingId}/floors`, { cache: 'no-store' });
  return handleResponse<Floor[]>(res);
}

export async function createFloor(
  buildingId: string,
  data: { floorNumber: number; name: string; sortOrder?: number },
): Promise<Floor> {
  const res = await apiFetch(`${API_BASE}/api/v1/buildings/${buildingId}/floors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Floor>(res);
}

export async function updateFloor(
  id: string,
  data: Partial<{ floorNumber: number; name: string; sortOrder: number }>,
): Promise<Floor> {
  const res = await apiFetch(`${API_BASE}/api/v1/floors/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Floor>(res);
}

export async function deleteFloor(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/v1/floors/${id}`, { method: 'DELETE' });
  return handleResponse<void>(res);
}

// --- Spaces API ---
export async function fetchSpaces(query?: {
  propertyId?: string;
  buildingId?: string;
  floorId?: string;
  spaceType?: SpaceType;
  status?: SpaceStatus;
}): Promise<Space[]> {
  const params = new URLSearchParams();
  if (query?.propertyId) params.append('propertyId', query.propertyId);
  if (query?.buildingId) params.append('buildingId', query.buildingId);
  if (query?.floorId) params.append('floorId', query.floorId);
  if (query?.spaceType) params.append('spaceType', query.spaceType);
  if (query?.status) params.append('status', query.status);

  const url = `${API_BASE}/api/v1/spaces?${params.toString()}`;
  const res = await apiFetch(url, { cache: 'no-store' });
  return handleResponse<Space[]>(res);
}

export async function fetchSpacesByFloor(floorId: string): Promise<Space[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/floors/${floorId}/spaces`, { cache: 'no-store' });
  return handleResponse<Space[]>(res);
}

export async function createSpace(
  floorId: string,
  data: {
    identifier: string;
    displayName: string;
    spaceType: SpaceType;
    status?: SpaceStatus;
    areaSqFt?: number;
    notes?: string;
  },
): Promise<Space> {
  const res = await apiFetch(`${API_BASE}/api/v1/floors/${floorId}/spaces`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Space>(res);
}

export async function updateSpace(
  id: string,
  data: Partial<{
    identifier: string;
    displayName: string;
    spaceType: SpaceType;
    status: SpaceStatus;
    areaSqFt: number;
    notes: string;
  }>,
): Promise<Space> {
  const res = await apiFetch(`${API_BASE}/api/v1/spaces/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Space>(res);
}

export async function deleteSpace(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/v1/spaces/${id}`, { method: 'DELETE' });
  return handleResponse<void>(res);
}

// --- Businesses & Space Assignments API ---
export async function fetchBusinesses(): Promise<Business[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/businesses`, { cache: 'no-store' });
  return handleResponse<Business[]>(res);
}

export async function fetchBusinessesSummary(): Promise<BusinessesSummary> {
  const res = await apiFetch(`${API_BASE}/api/v1/businesses/summary`, { cache: 'no-store' });
  return handleResponse<BusinessesSummary>(res);
}

export async function fetchBusinessesPage(query: {
  page: number;
  limit: number;
  search?: string;
  businessType?: BusinessType;
  status?: 'active' | 'inactive' | 'all';
}): Promise<PaginatedResult<Business>> {
  const params = new URLSearchParams();
  params.set('page', String(query.page));
  params.set('limit', String(query.limit));
  if (query.search) params.set('search', query.search);
  if (query.businessType) params.set('businessType', query.businessType);
  if (query.status) params.set('status', query.status);
  const res = await apiFetch(`${API_BASE}/api/v1/businesses?${params.toString()}`, {
    cache: 'no-store',
  });
  return handleResponse<PaginatedResult<Business>>(res);
}

export async function fetchBusiness(id: string): Promise<Business> {
  const res = await apiFetch(`${API_BASE}/api/v1/businesses/${id}`, { cache: 'no-store' });
  return handleResponse<Business>(res);
}

export async function createBusiness(data: {
  name: string;
  businessType: BusinessType;
  contactName?: string;
  contactPhone?: string;
  gstin?: string;
  address?: string;
  stateName?: string;
  status?: 'active' | 'inactive';
}): Promise<Business> {
  const res = await apiFetch(`${API_BASE}/api/v1/businesses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Business>(res);
}

export async function updateBusiness(
  id: string,
  data: Partial<{
    name: string;
    businessType: BusinessType;
    contactName: string;
    contactPhone: string;
    gstin: string;
    address: string;
    stateName: string;
    status: 'active' | 'inactive';
  }>,
): Promise<Business> {
  const res = await apiFetch(`${API_BASE}/api/v1/businesses/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Business>(res);
}

export async function deleteBusiness(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/v1/businesses/${id}`, { method: 'DELETE' });
  return handleResponse<void>(res);
}

export async function assignSpaceToBusiness(
  businessId: string,
  data: {
    spaceId: string;
    startDate: string;
    endDate?: string;
    assignmentType?: 'lease' | 'internal_operation';
  },
): Promise<Business> {
  const res = await apiFetch(`${API_BASE}/api/v1/businesses/${businessId}/assignments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Business>(res);
}

export async function terminateSpaceAssignment(
  businessId: string,
  assignmentId: string,
): Promise<Business> {
  const res = await apiFetch(`${API_BASE}/api/v1/businesses/${businessId}/assignments/${assignmentId}/terminate`, {
    method: 'POST',
  });
  return handleResponse<Business>(res);
}

// --- Legacy POS & Inventory API functions (retained for shop view) ---
export async function fetchProducts(
  businessId: string,
  query?: { search?: string; category?: string; barcode?: string },
  options?: { bypassCache?: boolean },
): Promise<Product[]> {
  const params = new URLSearchParams();
  if (query?.search) params.append('search', query.search);
  if (query?.category) params.append('category', query.category);
  if (query?.barcode) params.append('barcode', query.barcode);

  const cashierToken = getPosCashierToken(businessId);
  const url = `${API_BASE}/api/v1/inventory/${businessId}/products?${params.toString()}`;
  const res = await apiFetch(url, {
    cache: 'no-store',
    bypassCache: options?.bypassCache,
    ...(cashierToken ? { headers: { 'X-Pos-Cashier-Token': cashierToken } } : {}),
  });
  return handleResponse<Product[]>(res);
}

export async function fetchProductByBarcode(businessId: string, barcode: string): Promise<Product> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(`${API_BASE}/api/v1/inventory/${businessId}/barcode/${encodeURIComponent(barcode)}`, {
    cache: 'no-store',
    ...(cashierToken ? { headers: { 'X-Pos-Cashier-Token': cashierToken } } : {}),
  });
  return handleResponse<Product>(res);
}

export async function scanBarcode(
  businessId: string,
  barcode: string,
): Promise<BarcodeScanResult> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/${businessId}/scan/${encodeURIComponent(barcode)}`,
    {
      cache: 'no-store',
      ...(cashierToken ? { headers: { 'X-Pos-Cashier-Token': cashierToken } } : {}),
    },
  );
  return handleResponse<BarcodeScanResult>(res);
}

export async function fetchBarcodeReference(barcode: string): Promise<BarcodeReference> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/barcode-reference/${encodeURIComponent(barcode)}`,
    { cache: 'no-store' },
  );
  return handleResponse<BarcodeReference>(res);
}

export async function fetchBarcodeReferenceStats(): Promise<{ count: number }> {
  const res = await apiFetch(`${API_BASE}/api/v1/inventory/barcode-reference/stats`, {
    cache: 'no-store',
  });
  return handleResponse<{ count: number }>(res);
}

export async function syncBarcodeReferencePage(query?: {
  updatedAfter?: string;
  cursor?: string;
  limit?: number;
}): Promise<BarcodeReferenceSyncPage> {
  const params = new URLSearchParams();
  if (query?.updatedAfter) params.set('updatedAfter', query.updatedAfter);
  if (query?.cursor) params.set('cursor', query.cursor);
  if (query?.limit) params.set('limit', String(query.limit));
  const qs = params.toString();
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/barcode-reference/sync${qs ? `?${qs}` : ''}`,
    { cache: 'no-store' },
  );
  return handleResponse<BarcodeReferenceSyncPage>(res);
}

export async function fetchLowStockProducts(businessId: string): Promise<Product[]> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(`${API_BASE}/api/v1/inventory/${businessId}/low-stock`, {
    cache: 'no-store',
    ...(cashierToken ? { headers: { 'X-Pos-Cashier-Token': cashierToken } } : {}),
  });
  return handleResponse<Product[]>(res);
}

export async function createProduct(
  businessId: string,
  data: {
    name: string;
    sku: string;
    barcode?: string;
    barcodeKind?: BarcodeKind;
    category: string;
    costPricePaise: number;
    mrpPaise?: number;
    sellingPricePaise: number;
    gstRateBps?: number;
    taxInclusive?: boolean;
    hsnSacCode?: string;
    brand?: string;
    packSize?: string;
    currentStock: number;
    lowStockThreshold?: number;
    unit: string;
  },
): Promise<Product> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(`${API_BASE}/api/v1/inventory/${businessId}/products`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
    },
    body: JSON.stringify(data),
  });
  return handleResponse<Product>(res);
}

export async function updateProduct(
  productId: string,
  data: Partial<{
    name: string;
    sku: string;
    barcode: string;
    barcodeKind: BarcodeKind;
    category: string;
    costPricePaise: number;
    mrpPaise: number;
    sellingPricePaise: number;
    gstRateBps: number;
    taxInclusive: boolean;
    hsnSacCode: string;
    brand: string;
    packSize: string;
    lowStockThreshold: number;
    unit: string;
    isActive: boolean;
  }>,
  businessId?: string,
): Promise<Product> {
  const cashierToken = businessId ? getPosCashierToken(businessId) : null;
  const res = await apiFetch(`${API_BASE}/api/v1/inventory/product/${productId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
    },
    body: JSON.stringify(data),
  });
  return handleResponse<Product>(res);
}

export async function generateProductBarcode(
  productId: string,
  businessId?: string,
): Promise<Product> {
  const cashierToken = businessId ? getPosCashierToken(businessId) : null;
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/product/${productId}/generate-barcode`,
    {
      method: 'POST',
      ...(cashierToken ? { headers: { 'X-Pos-Cashier-Token': cashierToken } } : {}),
    },
  );
  return handleResponse<Product>(res);
}

export async function bulkImportProducts(
  businessId: string,
  data: {
    csvText: string;
    mode?: 'upsert' | 'skip_existing';
    stockMode?: 'set' | 'add';
  },
): Promise<BulkImportProductsResult> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(`${API_BASE}/api/v1/inventory/${businessId}/products/bulk-import`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
    },
    body: JSON.stringify(data),
  });
  return handleResponse<BulkImportProductsResult>(res);
}

export async function copyProductsToBusiness(
  businessId: string,
  data: {
    targetBusinessId: string;
    productIds: string[];
    onConflict?: 'skip' | 'update';
    copyStock?: boolean;
  },
): Promise<CopyProductsResult> {
  const res = await apiFetch(`${API_BASE}/api/v1/inventory/${businessId}/products/copy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<CopyProductsResult>(res);
}

export async function adjustStock(
  businessId: string,
  data: {
    productId: string;
    quantityDelta: number;
    type: InventoryTransactionType;
    referenceId?: string;
    supplierName?: string;
    unitCostPaise?: number;
    notes?: string;
  },
): Promise<{ product: Product }> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(`${API_BASE}/api/v1/inventory/${businessId}/adjust-stock`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
    },
    body: JSON.stringify(data),
  });
  return handleResponse<{ product: Product }>(res);
}

export async function fetchInventoryTransactions(
  businessId: string,
  params?: {
    type?: InventoryTransactionType;
    productId?: string;
    limit?: number;
  },
): Promise<InventoryTransaction[]> {
  const qs = new URLSearchParams();
  if (params?.type) qs.set('type', params.type);
  if (params?.productId) qs.set('productId', params.productId);
  if (params?.limit !== undefined) qs.set('limit', String(params.limit));
  const query = qs.toString() ? `?${qs.toString()}` : '';
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/${businessId}/transactions${query}`,
    {
      cache: 'no-store',
      ...(cashierToken ? { headers: { 'X-Pos-Cashier-Token': cashierToken } } : {}),
    },
  );
  return handleResponse<InventoryTransaction[]>(res);
}

export async function checkoutOrder(
  businessId: string,
  data: {
    paymentMethod?: OrderPaymentMethod;
    payments?: Array<{
      paymentMethod: SplitTenderMethod;
      amountPaise: number;
      tenderedPaise?: number;
      paymentState?: PaymentState;
      externalReference?: string;
      financeAccountId?: string;
    }>;
    documentType?: OrderDocumentType;
    terminalPrefix?: string;
    clientIdempotencyKey?: string;
    offlineCreatedAt?: string;
    customerId?: string;
    roundOffPaise?: number;
    autoRoundOff?: boolean;
    allowPartial?: boolean;
    discountReason?: string;
    priceOverrideReason?: string;
    resumedHoldId?: string;
    cashTenderedPaise?: number;
    discountPaise?: number;
    taxPaise?: number;
    customerNotes?: string;
    postToLedger?: boolean;
    financeAccountId?: string;
    managerOverrideCashierId?: string;
    managerOverridePin?: string;
    items: Array<{
      productId?: string;
      otcItemId?: string;
      itemType?: 'inventory' | 'custom_otc';
      customName?: string;
      unitPricePaise?: number;
      gstRateBps?: number;
      taxInclusive?: boolean;
      barcode?: string;
      quantity: number;
    }>;
  },
): Promise<SalesOrder> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(`${API_BASE}/api/v1/pos/${businessId}/checkout`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
    },
    body: JSON.stringify(data),
  });
  return handleResponse<SalesOrder>(res);
}

export async function fetchPosOrders(
  businessId: string,
  limit = 50,
): Promise<SalesOrder[]> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/orders?limit=${limit}`,
    { cache: 'no-store' },
  );
  return handleResponse<SalesOrder[]>(res);
}

export async function fetchPosDailySummary(
  businessId: string,
  date?: string,
): Promise<PosDailySummary> {
  const query = date ? `?date=${encodeURIComponent(date)}` : '';
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/daily-summary${query}`,
    { cache: 'no-store' },
  );
  return handleResponse<PosDailySummary>(res);
}

export async function voidPosOrder(
  orderId: string,
  reason: string,
  options?: {
    businessId?: string;
    managerOverrideCashierId?: string;
    managerOverridePin?: string;
  },
): Promise<SalesOrder> {
  const cashierToken = getPosCashierToken(options?.businessId);
  const res = await apiFetch(`${API_BASE}/api/v1/pos/order/${orderId}/void`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
    },
    body: JSON.stringify({
      reason,
      ...(options?.managerOverrideCashierId
        ? { managerOverrideCashierId: options.managerOverrideCashierId }
        : {}),
      ...(options?.managerOverridePin
        ? { managerOverridePin: options.managerOverridePin }
        : {}),
    }),
  });
  return handleResponse<SalesOrder>(res);
}

export async function fetchPosCashiers(
  businessId: string,
): Promise<PosCashierListResponse> {
  const res = await apiFetch(`${API_BASE}/api/v1/pos/${businessId}/cashiers`, {
    cache: 'no-store',
  });
  return handleResponse<PosCashierListResponse>(res);
}

export async function createPosCashier(
  businessId: string,
  input: {
    displayName: string;
    role?: PosCashierRole;
    pin: string;
    hideCostProfit?: boolean;
  },
): Promise<PosCashier> {
  const res = await apiFetch(`${API_BASE}/api/v1/pos/${businessId}/cashiers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return handleResponse<PosCashier>(res);
}

export async function updatePosCashier(
  businessId: string,
  cashierId: string,
  input: {
    displayName?: string;
    role?: PosCashierRole;
    pin?: string;
    isActive?: boolean;
    hideCostProfit?: boolean;
    unlock?: boolean;
  },
): Promise<PosCashier> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/cashiers/${cashierId}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return handleResponse<PosCashier>(res);
}

export async function updatePosCashierSettings(
  businessId: string,
  input: { requireCashierPin?: boolean; cashierDiscountLimitBps?: number },
): Promise<PosCashierSettings> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/cashiers/settings`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return handleResponse<PosCashierSettings>(res);
}

export async function verifyPosCashierPin(
  businessId: string,
  input: { cashierId: string; pin: string; terminalLabel?: string },
): Promise<PosCashierSession> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/cashiers/verify-pin`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  const session = await handleResponse<PosCashierSession>(res);
  setPosCashierSession(businessId, session);
  return session;
}

export async function lockPosCashier(businessId: string): Promise<void> {
  const cashierToken = getPosCashierToken(businessId);
  clearPosCashierSession(businessId);
  await apiFetch(`${API_BASE}/api/v1/pos/${businessId}/cashiers/lock`, {
    method: 'POST',
    headers: {
      ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
    },
  }).catch(() => {});
}

export async function fetchPosShifts(
  businessId: string,
  options?: { limit?: number; terminalLabel?: string },
): Promise<PosShiftListResponse> {
  const params = new URLSearchParams();
  if (options?.limit) params.set('limit', String(options.limit));
  if (options?.terminalLabel) params.set('terminalLabel', options.terminalLabel);
  const qs = params.toString();
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/shifts${qs ? `?${qs}` : ''}`,
    { cache: 'no-store' },
  );
  return handleResponse<PosShiftListResponse>(res);
}

export async function openPosShift(
  businessId: string,
  data: {
    terminalLabel?: string;
    openingFloatPaise: number;
    openingNotes?: string;
  },
): Promise<PosShift> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/shifts/open`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
      },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<PosShift>(res);
}

export async function closePosShift(
  businessId: string,
  shiftId: string,
  data: { countedCashPaise: number; closingNotes?: string },
): Promise<PosShift> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/shifts/${shiftId}/close`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
      },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<PosShift>(res);
}

export async function recordPosOrderPrint(
  orderId: string,
  data?: {
    transport?: 'browser' | 'web_serial' | 'escpos_bridge';
    view?: 'invoice' | 'receipt';
    attemptId?: string;
    outcome?: 'RESERVED' | 'SUCCEEDED' | 'FAILED';
  },
  businessId?: string,
): Promise<PrintReceiptAck> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(`${API_BASE}/api/v1/pos/order/${orderId}/print`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
    },
    body: JSON.stringify(data ?? {}),
  });
  return handleResponse<PrintReceiptAck>(res);
}

export async function kickPosCashDrawer(
  businessId: string,
  data?: {
    reason?: string;
    transport?: 'browser' | 'web_serial' | 'escpos_bridge';
    outcome?: 'SUCCEEDED' | 'FAILED';
  },
): Promise<CashDrawerKickAck> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/drawer/kick`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
      },
      body: JSON.stringify(data ?? {}),
    },
  );
  return handleResponse<CashDrawerKickAck>(res);
}

export async function updateOrderPaymentState(
  orderId: string,
  paymentId: string,
  data: {
    paymentState: 'CAPTURED' | 'FAILED';
    externalReference?: string;
    failedReason?: string;
    financeAccountId?: string;
  },
  businessId?: string,
): Promise<SalesOrderPayment> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/order/${orderId}/payments/${paymentId}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
      },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<SalesOrderPayment>(res);
}

export async function createPosReturn(
  orderId: string,
  data: {
    items: Array<{ salesOrderItemId: string; quantity: number; restock?: boolean }>;
    refundMethod: SalesReturnRefundMethod;
    roundOffPaise?: number;
    autoRoundOff?: boolean;
    financeAccountId?: string;
    terminalPrefix?: string;
    reason: string;
    managerOverrideCashierId?: string;
    managerOverridePin?: string;
  },
  businessId?: string,
): Promise<SalesReturn> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/order/${orderId}/returns`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
      },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<SalesReturn>(res);
}

export async function fetchHeldOrders(businessId: string): Promise<PosHeldOrder[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/pos/${businessId}/held-orders`, {
    cache: 'no-store',
  });
  return handleResponse<PosHeldOrder[]>(res);
}

export async function createHeldOrder(
  businessId: string,
  data: {
    holdLabel?: string;
    customerId?: string;
    discountPaise?: number;
    taxPaise?: number;
    customerNotes?: string;
    items: PosHeldOrderItem[];
  },
): Promise<PosHeldOrder> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(`${API_BASE}/api/v1/pos/${businessId}/held-orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
    },
    body: JSON.stringify(data),
  });
  return handleResponse<PosHeldOrder>(res);
}

export async function cancelHeldOrder(
  businessId: string,
  holdId: string,
): Promise<PosHeldOrder> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/held-orders/${holdId}`,
    { method: 'DELETE' },
  );
  return handleResponse<PosHeldOrder>(res);
}

export async function fetchPosCustomers(
  businessId: string,
  search?: string,
): Promise<PosCustomer[]> {
  const qs = search ? `?search=${encodeURIComponent(search)}` : '';
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/customers${qs}`,
    { cache: 'no-store' },
  );
  return handleResponse<PosCustomer[]>(res);
}

export async function createPosCustomer(
  businessId: string,
  data: {
    name: string;
    phone?: string;
    email?: string;
    gstin?: string;
    taxStateName?: string;
    address?: string;
    creditLimitPaise?: number;
    notes?: string;
  },
): Promise<PosCustomer> {
  const res = await apiFetch(`${API_BASE}/api/v1/pos/${businessId}/customers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<PosCustomer>(res);
}

export async function fetchPosCustomerLedger(
  businessId: string,
  customerId: string,
): Promise<PosCustomerLedgerResponse> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/customers/${customerId}/ledger`,
    { cache: 'no-store' },
  );
  return handleResponse<PosCustomerLedgerResponse>(res);
}

export async function recordPosCustomerPayment(
  businessId: string,
  customerId: string,
  data: {
    amountPaise: number;
    paymentMethod: 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';
    paymentState?: 'PENDING' | 'CAPTURED';
    paymentDate?: string;
    externalReference?: string;
    financeAccountId?: string;
    terminalPrefix?: string;
    notes?: string;
    autoAllocateOldest?: boolean;
    allocations?: Array<{ salesOrderId: string; amountPaise: number }>;
  },
): Promise<PosCustomerLedgerResponse> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/customers/${customerId}/payments`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
      },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<PosCustomerLedgerResponse>(res);
}

export async function updatePosCustomerPaymentState(
  businessId: string,
  customerId: string,
  paymentId: string,
  data: {
    paymentState: 'CAPTURED' | 'FAILED';
    externalReference?: string;
    failedReason?: string;
    financeAccountId?: string;
  },
): Promise<PosCustomerPayment> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${businessId}/customers/${customerId}/payments/${paymentId}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
      },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<PosCustomerPayment>(res);
}

export async function fetchReceipt(orderId: string): Promise<PrintableReceipt> {
  const res = await apiFetch(`${API_BASE}/api/v1/pos/order/${orderId}/receipt`, { cache: 'no-store' });
  return handleResponse<PrintableReceipt>(res);
}

export async function fetchOtcItems(
  businessId: string,
  options?: { bypassCache?: boolean },
): Promise<OtcItem[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/pos/${businessId}/otc-items`, {
    cache: 'no-store',
    bypassCache: options?.bypassCache,
  });
  return handleResponse<OtcItem[]>(res);
}

export async function createOtcItem(
  businessId: string,
  data: {
    name: string;
    category?: string;
    defaultPricePaise: number;
    gstRateBps?: number;
    taxInclusive?: boolean;
    sortOrder?: number;
  },
): Promise<OtcItem> {
  const res = await apiFetch(`${API_BASE}/api/v1/pos/${businessId}/otc-items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<OtcItem>(res);
}

export async function updateOtcItem(
  businessId: string,
  itemId: string,
  data: Partial<{
    name: string;
    category: string;
    defaultPricePaise: number;
    gstRateBps: number;
    taxInclusive: boolean;
    sortOrder: number;
    isActive: boolean;
  }>,
): Promise<OtcItem> {
  const res = await apiFetch(`${API_BASE}/api/v1/pos/${businessId}/otc-items/${itemId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<OtcItem>(res);
}

export async function setOtcItemRecipe(
  businessId: string,
  itemId: string,
  ingredients: Array<{ ingredientProductId: string; quantityPerUnit: number }>,
): Promise<OtcItem> {
  const res = await apiFetch(`${API_BASE}/api/v1/pos/${businessId}/otc-items/${itemId}/recipe`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ingredients }),
  });
  return handleResponse<OtcItem>(res);
}

export async function deleteOtcItem(
  businessId: string,
  itemId: string,
): Promise<{ deleted: true; id: string }> {
  const res = await apiFetch(`${API_BASE}/api/v1/pos/${businessId}/otc-items/${itemId}`, {
    method: 'DELETE',
  });
  return handleResponse<{ deleted: true; id: string }>(res);
}

export async function fetchExpenses(businessId: string, date?: string): Promise<ShopExpense[]> {
  const url = date
    ? `${API_BASE}/api/v1/expenses/${businessId}?date=${encodeURIComponent(date)}`
    : `${API_BASE}/api/v1/expenses/${businessId}`;
  const res = await apiFetch(url, { cache: 'no-store' });
  return handleResponse<ShopExpense[]>(res);
}

export async function createExpense(
  businessId: string,
  data: {
    expenseDate: string;
    category: ExpenseCategory;
    amountPaise: number;
    paymentMode: 'CASH' | 'UPI';
    payee: string;
    notes?: string;
  },
): Promise<ShopExpense> {
  const res = await apiFetch(`${API_BASE}/api/v1/expenses/${businessId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<ShopExpense>(res);
}

export async function fetchDayEndReconciliation(
  businessId: string,
  date?: string,
  openingCashRupees?: number,
): Promise<DayEndReconciliation> {
  const params = new URLSearchParams();
  if (date) params.append('date', date);
  if (openingCashRupees !== undefined && !isNaN(openingCashRupees)) {
    params.append('openingCash', openingCashRupees.toString());
  }

  const query = params.toString() ? `?${params.toString()}` : '';
  const url = `${API_BASE}/api/v1/expenses/${businessId}/reconciliation${query}`;
  const res = await apiFetch(url, { cache: 'no-store' });
  return handleResponse<DayEndReconciliation>(res);
}

export async function fetchVendorBills(businessId: string): Promise<VendorBill[]> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/expenses/${businessId}/vendor-bills`,
    { cache: 'no-store' },
  );
  return handleResponse<VendorBill[]>(res);
}

export async function createVendorBill(
  businessId: string,
  data: {
    billNumber: string;
    vendorName: string;
    vendorGstin?: string;
    supplierStateName?: string;
    category?: string;
    billDate: string;
    dueDate?: string;
    subtotalPaise: number;
    taxPaise?: number;
    cgstPaise?: number;
    sgstPaise?: number;
    igstPaise?: number;
    itcEligible?: boolean;
    roundOffPaise?: number;
    autoRoundOff?: boolean;
    notes?: string;
  },
): Promise<VendorBill> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/expenses/${businessId}/vendor-bills`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<VendorBill>(res);
}

export async function recordVendorBillPayment(
  billId: string,
  data: {
    amountPaise: number;
    paymentMethod: 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';
    paymentState?: 'PENDING' | 'CAPTURED';
    paymentDate?: string;
    externalReference?: string;
    financeAccountId?: string;
    postToLedger?: boolean;
    notes?: string;
  },
): Promise<VendorBill> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/expenses/vendor-bills/${billId}/payments`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<VendorBill>(res);
}

export async function updateVendorBillPaymentState(
  billId: string,
  paymentId: string,
  data: {
    paymentState: 'CAPTURED' | 'FAILED';
    externalReference?: string;
    financeAccountId?: string;
    postToLedger?: boolean;
  },
): Promise<VendorBill> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/expenses/vendor-bills/${billId}/payments/${paymentId}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<VendorBill>(res);
}

export function formatPaise(paise: number): string {
  const rupees = Math.floor(Math.abs(paise) / 100);
  const remainder = Math.abs(paise) % 100;
  const isNegative = paise < 0;

  const rupeeStr = rupees.toString();
  let result = '';
  if (rupeeStr.length > 3) {
    const lastThree = rupeeStr.substring(rupeeStr.length - 3);
    const otherNumbers = rupeeStr.substring(0, rupeeStr.length - 3);
    const formattedOther = otherNumbers.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    result = `${formattedOther},${lastThree}`;
  } else {
    result = rupeeStr;
  }

  const formatted = `₹${result}.${remainder.toString().padStart(2, '0')}`;
  return isNegative ? `-${formatted}` : formatted;
}

export function formatMoney(
  minorUnits: number,
  options?: { currency?: string; locale?: string },
): string {
  const currency = (options?.currency || 'INR').toUpperCase();
  const locale = options?.locale || (currency === 'INR' ? 'en-IN' : 'en-US');
  if (currency === 'INR' && locale === 'en-IN') {
    return formatPaise(minorUnits);
  }
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format((minorUnits || 0) / 100);
  } catch {
    return formatPaise(minorUnits);
  }
}

/**
 * Parses a decimal Rupee string (e.g. "25000.50") into exact integer paise without floating-point drift.
 */
export function rupeesToPaiseExact(raw: string): number {
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned) return 0;
  const match = /^(-?)(\d+)(?:\.(\d{1,2})\d*)?$/.exec(cleaned);
  if (!match) return Number.NaN;
  const sign = match[1] === '-' ? -1 : 1;
  const whole = Number.parseInt(match[2], 10);
  const frac = (match[3] ?? '').padEnd(2, '0');
  const paise = whole * 100 + Number.parseInt(frac || '0', 10);
  return sign * paise;
}

// --- Phase 2: Tenants API ---
export async function fetchTenants(query?: {
  status?: TenantStatus;
  search?: string;
}): Promise<Tenant[]> {
  const params = new URLSearchParams();
  if (query?.status) params.set('status', query.status);
  if (query?.search) params.set('search', query.search);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/tenants${qs}`, { cache: 'no-store' });
  return handleResponse<Tenant[]>(res);
}

export async function fetchTenantsPage(query: {
  page: number;
  limit: number;
  status?: TenantStatus | 'all';
  tenantType?: TenantType;
  search?: string;
}): Promise<PaginatedResult<Tenant>> {
  const params = new URLSearchParams();
  params.set('page', String(query.page));
  params.set('limit', String(query.limit));
  if (query.status) params.set('status', query.status);
  if (query.tenantType) params.set('tenantType', query.tenantType);
  if (query.search) params.set('search', query.search);
  const res = await apiFetch(`${API_BASE}/api/v1/tenants?${params.toString()}`, {
    cache: 'no-store',
  });
  return handleResponse<PaginatedResult<Tenant>>(res);
}

export async function fetchTenant(id: string): Promise<Tenant> {
  const res = await apiFetch(`${API_BASE}/api/v1/tenants/${id}`, { cache: 'no-store' });
  return handleResponse<Tenant>(res);
}

export async function createTenant(data: {
  tenantType: TenantType;
  name: string;
  contactPerson?: string;
  phone?: string;
  alternatePhone?: string;
  email?: string;
  idProofType?: string;
  idProofNumber?: string;
  permanentAddress?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  taxId?: string;
  taxStateName?: string;
  notes?: string;
}): Promise<Tenant> {
  const res = await apiFetch(`${API_BASE}/api/v1/tenants`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Tenant>(res);
}

export async function updateTenant(
  id: string,
  data: Partial<{
    tenantType: TenantType;
    name: string;
    contactPerson: string | null;
    phone: string | null;
    alternatePhone: string | null;
    email: string | null;
    idProofType: string | null;
    idProofNumber: string | null;
    permanentAddress: string | null;
    emergencyContactName: string | null;
    emergencyContactPhone: string | null;
    taxId: string | null;
    taxStateName: string | null;
    notes: string | null;
    status: TenantStatus;
  }>,
): Promise<Tenant> {
  const res = await apiFetch(`${API_BASE}/api/v1/tenants/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Tenant>(res);
}

export async function deleteTenant(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/v1/tenants/${id}`, { method: 'DELETE' });
  return handleResponse<void>(res);
}

// --- Phase 2: Leases API ---
export async function fetchLeases(query?: {
  status?: LeaseStatus;
  tenantId?: string;
  spaceId?: string;
  expiringWithinDays?: number;
  includeVoid?: boolean;
}): Promise<Lease[]> {
  const params = new URLSearchParams();
  if (query?.status) params.set('status', query.status);
  if (query?.tenantId) params.set('tenantId', query.tenantId);
  if (query?.spaceId) params.set('spaceId', query.spaceId);
  if (query?.expiringWithinDays !== undefined) {
    params.set('expiringWithinDays', String(query.expiringWithinDays));
  }
  if (query?.includeVoid) params.set('includeVoid', 'true');
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/leases${qs}`, { cache: 'no-store' });
  return handleResponse<Lease[]>(res);
}

export async function fetchLease(id: string): Promise<Lease> {
  const res = await apiFetch(`${API_BASE}/api/v1/leases/${id}`, { cache: 'no-store' });
  return handleResponse<Lease>(res);
}

export async function createLease(data: {
  tenantId: string;
  leaseType?: LeaseType;
  status?: 'draft' | 'active';
  spaceIds: string[];
  startDate: string;
  endDate?: string;
  monthlyRentPaise: number;
  securityDepositPaise?: number;
  depositPaidPaise?: number;
  billingFrequency?: LeaseBillingFrequency;
  dueDay?: number;
  billingTiming?: LeaseBillingTiming;
  gracePeriodDays?: number;
  sacCode?: string;
  gstRateBps?: number;
  taxInclusive?: boolean;
  tdsRateBps?: number;
  notes?: string;
}): Promise<Lease> {
  const res = await apiFetch(`${API_BASE}/api/v1/leases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Lease>(res);
}

export async function updateLease(
  id: string,
  data: Partial<{
    tenantId: string;
    leaseType: LeaseType;
    startDate: string;
    endDate: string | null;
    spaceIds: string[];
    monthlyRentPaise: number;
    securityDepositPaise: number;
    billingFrequency: LeaseBillingFrequency;
    dueDay: number;
    billingTiming: LeaseBillingTiming;
    gracePeriodDays: number;
    escalationPercentBps: number;
    sacCode: string | null;
    gstRateBps: number;
    taxInclusive: boolean;
    tdsRateBps: number;
    effectiveFrom: string;
    changeReason: string;
    notes: string | null;
  }>,
): Promise<Lease> {
  const res = await apiFetch(`${API_BASE}/api/v1/leases/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Lease>(res);
}

export async function renewLease(
  id: string,
  data: {
    startDate: string;
    endDate?: string;
    monthlyRentPaise: number;
    securityDepositPaise?: number;
    billingFrequency?: LeaseBillingFrequency;
    dueDay?: number;
    billingTiming?: LeaseBillingTiming;
    gracePeriodDays?: number;
    sacCode?: string;
    gstRateBps?: number;
    taxInclusive?: boolean;
    tdsRateBps?: number;
    notes?: string;
  },
): Promise<Lease> {
  const res = await apiFetch(`${API_BASE}/api/v1/leases/${id}/renew`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Lease>(res);
}

export async function activateLease(id: string): Promise<Lease> {
  const res = await apiFetch(`${API_BASE}/api/v1/leases/${id}/activate`, {
    method: 'POST',
  });
  return handleResponse<Lease>(res);
}

export async function expireLease(id: string): Promise<Lease> {
  const res = await apiFetch(`${API_BASE}/api/v1/leases/${id}/expire`, {
    method: 'POST',
  });
  return handleResponse<Lease>(res);
}

export async function terminateLease(
  id: string,
  data: { terminationDate?: string; terminationReason: string },
): Promise<Lease> {
  const res = await apiFetch(`${API_BASE}/api/v1/leases/${id}/terminate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Lease>(res);
}

export async function voidLease(
  id: string,
  data: { reason: string },
): Promise<Lease> {
  const res = await apiFetch(`${API_BASE}/api/v1/leases/${id}/void`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Lease>(res);
}

export async function recordLeaseDeposit(
  leaseId: string,
  data: {
    transactionType: 'received' | 'refunded' | 'deducted';
    amountPaise: number;
    transactionDate?: string;
    paymentMethod?: RentPaymentMethod;
    referenceNumber?: string;
    notes?: string;
  },
): Promise<Lease> {
  const res = await apiFetch(`${API_BASE}/api/v1/leases/${leaseId}/deposits`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Lease>(res);
}

// --- Phase 2: Rent, Receipts & Arrears API ---
export async function fetchRentSummary(upcomingDays = 7): Promise<RentSummary> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/rent/summary?upcomingDays=${upcomingDays}`,
    { cache: 'no-store' },
  );
  return handleResponse<RentSummary>(res);
}

export async function fetchRentCharges(query?: {
  leaseId?: string;
  tenantId?: string;
  status?: RentChargeStatus;
  overdueOnly?: boolean;
  upcomingOnly?: boolean;
  includeVoid?: boolean;
}): Promise<RentCharge[]> {
  const params = new URLSearchParams();
  if (query?.leaseId) params.set('leaseId', query.leaseId);
  if (query?.tenantId) params.set('tenantId', query.tenantId);
  if (query?.status) params.set('status', query.status);
  if (query?.overdueOnly) params.set('overdueOnly', 'true');
  if (query?.upcomingOnly) params.set('upcomingOnly', 'true');
  if (query?.includeVoid !== undefined) params.set('includeVoid', String(query.includeVoid));
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/rent/charges${qs}`, { cache: 'no-store' });
  return handleResponse<RentCharge[]>(res);
}

export async function fetchRentChargesPage(query: {
  page: number;
  limit: number;
  leaseId?: string;
  tenantId?: string;
  status?: RentChargeStatus;
  overdueOnly?: boolean;
  upcomingOnly?: boolean;
  includeVoid?: boolean;
}): Promise<PaginatedResult<RentCharge>> {
  const params = new URLSearchParams();
  params.set('page', String(query.page));
  params.set('limit', String(query.limit));
  if (query.leaseId) params.set('leaseId', query.leaseId);
  if (query.tenantId) params.set('tenantId', query.tenantId);
  if (query.status) params.set('status', query.status);
  if (query.overdueOnly) params.set('overdueOnly', 'true');
  if (query.upcomingOnly) params.set('upcomingOnly', 'true');
  if (query.includeVoid !== undefined) params.set('includeVoid', String(query.includeVoid));
  const res = await apiFetch(`${API_BASE}/api/v1/rent/charges?${params.toString()}`, {
    cache: 'no-store',
  });
  return handleResponse<PaginatedResult<RentCharge>>(res);
}

export async function fetchRentCharge(id: string): Promise<RentCharge> {
  const res = await apiFetch(`${API_BASE}/api/v1/rent/charges/${id}`, { cache: 'no-store' });
  return handleResponse<RentCharge>(res);
}

export async function generateRentCharges(data: {
  leaseId?: string;
  upToDate?: string;
}): Promise<{ createdCount: number; charges: RentCharge[] }> {
  const res = await apiFetch(`${API_BASE}/api/v1/rent/charges/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<{ createdCount: number; charges: RentCharge[] }>(res);
}

export async function createManualCharge(data: {
  leaseId: string;
  chargeType: RentChargeType;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  baseAmountPaise: number;
  sacCode?: string;
  gstRateBps?: number;
  taxInclusive?: boolean;
  tdsRateBps?: number;
  notes?: string;
}): Promise<RentCharge> {
  const res = await apiFetch(`${API_BASE}/api/v1/rent/charges`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<RentCharge>(res);
}

export async function addChargeAdjustment(
  chargeId: string,
  data: {
    adjustmentType: 'waiver' | 'discount' | 'late_fee' | 'correction';
    amountPaise: number;
    reason: string;
  },
): Promise<RentCharge> {
  const res = await apiFetch(`${API_BASE}/api/v1/rent/charges/${chargeId}/adjustments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<RentCharge>(res);
}

export async function voidRentCharge(
  chargeId: string,
  reason: string,
): Promise<RentCharge> {
  const res = await apiFetch(`${API_BASE}/api/v1/rent/charges/${chargeId}/void`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<RentCharge>(res);
}

export async function bulkVoidRentCharges(
  chargeIds: string[],
  reason: string,
): Promise<BulkVoidChargesResult> {
  const res = await apiFetch(`${API_BASE}/api/v1/rent/charges/bulk-void`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chargeIds, reason }),
  });
  return handleResponse<BulkVoidChargesResult>(res);
}

export async function fetchRentPayments(query?: {
  leaseId?: string;
  tenantId?: string;
  status?: 'posted' | 'reversed';
}): Promise<RentPayment[]> {
  const params = new URLSearchParams();
  if (query?.leaseId) params.set('leaseId', query.leaseId);
  if (query?.tenantId) params.set('tenantId', query.tenantId);
  if (query?.status) params.set('status', query.status);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/rent/payments${qs}`, { cache: 'no-store' });
  return handleResponse<RentPayment[]>(res);
}

export async function fetchRentPaymentsPage(query: {
  page: number;
  limit: number;
  leaseId?: string;
  tenantId?: string;
  status?: 'posted' | 'reversed';
}): Promise<PaginatedResult<RentPayment>> {
  const params = new URLSearchParams();
  params.set('page', String(query.page));
  params.set('limit', String(query.limit));
  if (query.leaseId) params.set('leaseId', query.leaseId);
  if (query.tenantId) params.set('tenantId', query.tenantId);
  if (query.status) params.set('status', query.status);
  const res = await apiFetch(`${API_BASE}/api/v1/rent/payments?${params.toString()}`, {
    cache: 'no-store',
  });
  return handleResponse<PaginatedResult<RentPayment>>(res);
}

export async function recordRentPayment(data: {
  tenantId: string;
  leaseId?: string;
  paymentDate?: string;
  amountPaise: number;
  tdsDeductedPaise?: number;
  paymentMethod: RentPaymentMethod;
  referenceNumber?: string;
  notes?: string;
  autoAllocate?: boolean;
  allocations?: Array<{ chargeId: string; amountPaise: number }>;
}): Promise<RentPayment> {
  const res = await apiFetch(`${API_BASE}/api/v1/rent/payments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<RentPayment>(res);
}

export async function allocateRentPayment(
  paymentId: string,
  data: {
    autoAllocate?: boolean;
    allocations?: Array<{ chargeId: string; amountPaise: number }>;
  },
): Promise<RentPayment> {
  const res = await apiFetch(`${API_BASE}/api/v1/rent/payments/${paymentId}/allocate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<RentPayment>(res);
}

export async function reverseRentPayment(
  paymentId: string,
  reason: string,
): Promise<RentPayment> {
  const res = await apiFetch(`${API_BASE}/api/v1/rent/payments/${paymentId}/reverse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<RentPayment>(res);
}

// --- Phase 3: Finance API ---
export async function fetchFinanceAccounts(): Promise<FinanceAccount[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/finance/accounts`, { cache: 'no-store' });
  return handleResponse<FinanceAccount[]>(res);
}

export async function createFinanceAccount(data: {
  name: string;
  accountType: FinanceAccountType;
  openingBalancePaise?: number;
  notes?: string;
}): Promise<FinanceAccount> {
  const res = await apiFetch(`${API_BASE}/api/v1/finance/accounts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<FinanceAccount>(res);
}

export async function fetchFinanceCategories(
  kind?: FinanceCategoryKind,
): Promise<FinanceCategory[]> {
  const qs = kind ? `?kind=${kind}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/finance/categories${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<FinanceCategory[]>(res);
}

export async function createFinanceCategory(data: {
  name: string;
  kind: FinanceCategoryKind;
}): Promise<FinanceCategory> {
  const res = await apiFetch(`${API_BASE}/api/v1/finance/categories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<FinanceCategory>(res);
}

export async function fetchFinanceSummary(query?: {
  fromDate?: string;
  toDate?: string;
  domain?: FinanceDomain;
  propertyId?: string;
}): Promise<FinanceSummary> {
  const params = new URLSearchParams();
  if (query?.fromDate) params.set('fromDate', query.fromDate);
  if (query?.toDate) params.set('toDate', query.toDate);
  if (query?.domain) params.set('domain', query.domain);
  if (query?.propertyId) params.set('propertyId', query.propertyId);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/finance/summary${qs}`, { cache: 'no-store' });
  return handleResponse<FinanceSummary>(res);
}

export async function fetchFinanceReconciliation(query?: {
  fromDate?: string;
  toDate?: string;
  domain?: FinanceDomain;
  propertyId?: string;
}): Promise<FinanceReconciliationReport> {
  const params = new URLSearchParams();
  if (query?.fromDate) params.set('fromDate', query.fromDate);
  if (query?.toDate) params.set('toDate', query.toDate);
  if (query?.domain) params.set('domain', query.domain);
  if (query?.propertyId) params.set('propertyId', query.propertyId);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/finance/reconciliation${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<FinanceReconciliationReport>(res);
}

export async function fetchFinanceTransactions(query?: {
  fromDate?: string;
  toDate?: string;
  transactionType?: FinanceTransactionType;
  status?: 'posted' | 'reversed';
  accountId?: string;
  categoryId?: string;
  propertyId?: string;
  businessId?: string;
  leaseId?: string;
  domain?: FinanceDomain;
}): Promise<FinanceTransaction[]> {
  const params = new URLSearchParams();
  if (query?.fromDate) params.set('fromDate', query.fromDate);
  if (query?.toDate) params.set('toDate', query.toDate);
  if (query?.transactionType) params.set('transactionType', query.transactionType);
  if (query?.status) params.set('status', query.status);
  if (query?.accountId) params.set('accountId', query.accountId);
  if (query?.categoryId) params.set('categoryId', query.categoryId);
  if (query?.propertyId) params.set('propertyId', query.propertyId);
  if (query?.businessId) params.set('businessId', query.businessId);
  if (query?.leaseId) params.set('leaseId', query.leaseId);
  if (query?.domain) params.set('domain', query.domain);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/finance/transactions${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<FinanceTransaction[]>(res);
}

export async function createFinanceTransaction(data: {
  transactionDate?: string;
  transactionType: Exclude<FinanceTransactionType, 'refund'>;
  accountId: string;
  transferAccountId?: string;
  categoryId?: string;
  amountPaise: number;
  paymentMethod?: RentPaymentMethod;
  counterparty?: string;
  referenceNumber?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  propertyId?: string;
  businessId?: string;
  leaseId?: string;
  notes?: string;
}): Promise<FinanceTransaction> {
  const res = await apiFetch(`${API_BASE}/api/v1/finance/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<FinanceTransaction>(res);
}

export async function reverseFinanceTransaction(
  id: string,
  reason: string,
): Promise<FinanceTransaction> {
  const res = await apiFetch(`${API_BASE}/api/v1/finance/transactions/${id}/reverse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<FinanceTransaction>(res);
}

export async function correctFinanceTransaction(
  id: string,
  data: Partial<{
    reason: string;
    transactionDate: string;
    accountId: string;
    transferAccountId: string;
    categoryId: string;
    amountPaise: number;
    paymentMethod: RentPaymentMethod;
    counterparty: string | null;
    referenceNumber: string | null;
    attachmentUrl: string | null;
    attachmentName: string | null;
    propertyId: string | null;
    businessId: string | null;
    leaseId: string | null;
    notes: string | null;
  }> & { reason: string },
): Promise<FinanceTransaction> {
  const res = await apiFetch(`${API_BASE}/api/v1/finance/transactions/${id}/correct`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<FinanceTransaction>(res);
}

export async function refundFinanceTransaction(
  id: string,
  data: {
    amountPaise: number;
    reason: string;
    transactionDate?: string;
    accountId?: string;
    paymentMethod?: RentPaymentMethod;
    referenceNumber?: string;
  },
): Promise<FinanceTransaction> {
  const res = await apiFetch(`${API_BASE}/api/v1/finance/transactions/${id}/refund`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<FinanceTransaction>(res);
}

export async function reconcileRentPaymentToFinance(
  paymentId: string,
  data: { accountId: string; categoryId?: string; notes?: string },
): Promise<FinanceTransaction> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/finance/reconcile/rent-payment/${paymentId}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<FinanceTransaction>(res);
}

export async function reconcilePosOrderToFinance(
  orderId: string,
  data: { accountId: string; categoryId?: string; notes?: string },
): Promise<FinanceTransaction> {
  const res = await apiFetch(`${API_BASE}/api/v1/finance/reconcile/pos-order/${orderId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<FinanceTransaction>(res);
}

export async function reconcileShopExpenseToFinance(
  expenseId: string,
  data: { accountId: string; categoryId?: string; notes?: string },
): Promise<FinanceTransaction> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/finance/reconcile/shop-expense/${expenseId}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<FinanceTransaction>(res);
}

export async function reconcileLodgePaymentToFinance(
  paymentId: string,
  data: { accountId: string; categoryId?: string; notes?: string },
): Promise<FinanceTransaction> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/finance/reconcile/lodge-payment/${paymentId}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<FinanceTransaction>(res);
}

export async function reconcileDormPaymentToFinance(
  paymentId: string,
  data: { accountId: string; categoryId?: string; notes?: string },
): Promise<FinanceTransaction> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/finance/reconcile/dorm-payment/${paymentId}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<FinanceTransaction>(res);
}

// --- Phase 4: Lodge / Guesthouse API ---

export async function fetchLodgeSummary(): Promise<LodgeSummary> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/summary`, { cache: 'no-store' });
  return handleResponse<LodgeSummary>(res);
}

export async function fetchUnconfiguredLodgeSpaces(): Promise<Space[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/rooms/unconfigured`, {
    cache: 'no-store',
  });
  return handleResponse<Space[]>(res);
}

export async function fetchLodgeRooms(query?: {
  propertyId?: string;
  businessId?: string;
  buildingId?: string;
  floorId?: string;
  roomCategory?: LodgeRoomCategory;
  operationalStatus?: LodgeOperationalStatus;
  housekeepingStatus?: LodgeHousekeepingStatus;
  search?: string;
  updatedSince?: string;
}): Promise<LodgeRoom[]> {
  const params = new URLSearchParams();
  if (query?.propertyId) params.set('propertyId', query.propertyId);
  if (query?.businessId) params.set('businessId', query.businessId);
  if (query?.buildingId) params.set('buildingId', query.buildingId);
  if (query?.floorId) params.set('floorId', query.floorId);
  if (query?.roomCategory) params.set('roomCategory', query.roomCategory);
  if (query?.operationalStatus) params.set('operationalStatus', query.operationalStatus);
  if (query?.housekeepingStatus) params.set('housekeepingStatus', query.housekeepingStatus);
  if (query?.search) params.set('search', query.search);
  if (query?.updatedSince) params.set('updatedSince', query.updatedSince);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/rooms${qs}`, { cache: 'no-store' });
  return handleResponse<LodgeRoom[]>(res);
}

export async function fetchAvailableLodgeRooms(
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
  const params = new URLSearchParams({ checkInDate, checkOutDate });
  if (filters?.propertyId) params.set('propertyId', filters.propertyId);
  if (filters?.buildingId) params.set('buildingId', filters.buildingId);
  if (filters?.floorId) params.set('floorId', filters.floorId);
  if (filters?.roomCategory) params.set('roomCategory', filters.roomCategory);
  if (filters?.minOccupancy) params.set('minOccupancy', String(filters.minOccupancy));
  if (filters?.housekeepingStatus)
    params.set('housekeepingStatus', filters.housekeepingStatus);
  if (filters?.search) params.set('search', filters.search);
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/rooms/available?${params.toString()}`, {
    cache: 'no-store',
  });
  return handleResponse<LodgeRoom[]>(res);
}

export interface RevealedIdProof {
  idProofType: string | null;
  idProofNumber: string | null;
  idProofMasked: string | null;
  revealedAt: string;
}

export interface HospitalityFloorAvailability {
  businessId: string | null;
  propertyId: string | null;
  propertyName: string;
  buildingId: string | null;
  buildingName: string;
  floorId: string | null;
  floorName: string;
  total: number;
  available: number;
  cleanAvailable: number;
  occupied: number;
  dirty: number;
  maintenance: number;
}

export async function fetchLodgeFloorAvailability(query?: {
  checkInDate?: string;
  checkOutDate?: string;
  propertyId?: string;
  buildingId?: string;
}): Promise<HospitalityFloorAvailability[]> {
  const params = new URLSearchParams();
  if (query?.checkInDate) params.set('checkInDate', query.checkInDate);
  if (query?.checkOutDate) params.set('checkOutDate', query.checkOutDate);
  if (query?.propertyId) params.set('propertyId', query.propertyId);
  if (query?.buildingId) params.set('buildingId', query.buildingId);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/availability/floors${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<HospitalityFloorAvailability[]>(res);
}

export async function revealLodgeGuestId(
  guestId: string,
  reason: string,
): Promise<RevealedIdProof> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/guests/${guestId}/reveal-id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<RevealedIdProof>(res);
}

export async function revealDormResidentId(
  residentId: string,
  reason: string,
): Promise<RevealedIdProof> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/residents/${residentId}/reveal-id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<RevealedIdProof>(res);
}

export async function revealTenantId(
  tenantId: string,
  reason: string,
): Promise<RevealedIdProof> {
  const res = await apiFetch(`${API_BASE}/api/v1/tenants/${tenantId}/reveal-id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<RevealedIdProof>(res);
}

export async function configureLodgeRoom(data: {
  spaceId?: string;
  businessId?: string;
  roomNumber?: string;
  roomName?: string;
  roomCategory?: LodgeRoomCategory;
  bedCount?: number;
  maxOccupancy?: number;
  baseNightlyRatePaise: number;
  isSellable?: boolean;
  operationalStatus?: LodgeOperationalStatus;
  housekeepingStatus?: LodgeHousekeepingStatus;
  amenities?: string;
  notes?: string;
}): Promise<LodgeRoom> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<LodgeRoom>(res);
}

export async function updateLodgeRoom(
  id: string,
  data: {
    spaceId?: string | null;
    businessId?: string | null;
    roomNumber?: string | null;
    roomName?: string | null;
    roomCategory?: LodgeRoomCategory;
    bedCount?: number;
    maxOccupancy?: number;
    baseNightlyRatePaise?: number;
    isSellable?: boolean;
    operationalStatus?: LodgeOperationalStatus;
    housekeepingStatus?: LodgeHousekeepingStatus;
    amenities?: string | null;
    notes?: string | null;
  },
): Promise<LodgeRoom> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/rooms/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<LodgeRoom>(res);
}

export async function deleteLodgeRoom(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/rooms/${id}`, {
    method: 'DELETE',
  });
  return handleResponse<void>(res);
}

export async function fetchLodgeGuests(
  search?: string,
  updatedSince?: string,
): Promise<LodgeGuest[]> {
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  if (updatedSince) params.set('updatedSince', updatedSince);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/guests${qs}`, { cache: 'no-store' });
  return handleResponse<LodgeGuest[]>(res);
}

export async function createLodgeGuest(data: {
  name: string;
  phone?: string;
  email?: string;
  idProofType?: string;
  idProofNumber?: string;
  address?: string;
  nationality?: string;
  taxId?: string;
  taxStateName?: string;
  notes?: string;
  clientIdempotencyKey?: string;
}): Promise<LodgeGuest> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/guests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<LodgeGuest>(res);
}

export async function fetchLodgeReservations(query?: {
  status?: LodgeReservationStatus;
  roomId?: string;
  guestId?: string;
  fromDate?: string;
  toDate?: string;
  view?: 'arrivals' | 'departures' | 'in_house';
  updatedSince?: string;
}): Promise<LodgeReservation[]> {
  const params = new URLSearchParams();
  if (query?.status) params.set('status', query.status);
  if (query?.roomId) params.set('roomId', query.roomId);
  if (query?.guestId) params.set('guestId', query.guestId);
  if (query?.fromDate) params.set('fromDate', query.fromDate);
  if (query?.toDate) params.set('toDate', query.toDate);
  if (query?.view) params.set('view', query.view);
  if (query?.updatedSince) params.set('updatedSince', query.updatedSince);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/reservations${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<LodgeReservation[]>(res);
}

export async function fetchLodgeReservation(id: string): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/reservations/${id}`, {
    cache: 'no-store',
  });
  return handleResponse<LodgeReservation>(res);
}

export async function createLodgeReservation(data: {
  roomId: string;
  guestId: string;
  additionalGuestIds?: string[];
  checkInDate: string;
  checkOutDate: string;
  adultsCount?: number;
  childrenCount?: number;
  nightlyRatePaise?: number;
  postRoomCharge?: boolean;
  sacCode?: string;
  gstRateBps?: number;
  taxInclusive?: boolean;
  notes?: string;
  checkInImmediately?: boolean;
  clientIdempotencyKey?: string;
}): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/reservations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<LodgeReservation>(res);
}

export async function updateLodgeReservation(
  id: string,
  data: {
    roomId?: string;
    checkInDate?: string;
    checkOutDate?: string;
    adultsCount?: number;
    childrenCount?: number;
    nightlyRatePaise?: number;
    sacCode?: string | null;
    gstRateBps?: number;
    taxInclusive?: boolean;
    notes?: string | null;
    reason?: string;
  },
): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/reservations/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<LodgeReservation>(res);
}

export async function revertCheckInLodgeReservation(
  id: string,
  reason: string,
): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/reservations/${id}/revert-check-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<LodgeReservation>(res);
}

export async function addLodgeReservationGuest(
  reservationId: string,
  data: {
    guestId: string;
    guestRole?: 'co_guest' | 'child';
    notes?: string;
  },
): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/reservations/${reservationId}/guests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<LodgeReservation>(res);
}

export async function removeLodgeReservationGuest(
  reservationId: string,
  guestId: string,
  reason?: string,
): Promise<LodgeReservation> {
  const qs = reason ? `?reason=${encodeURIComponent(reason)}` : '';
  const res = await apiFetch(
    `${API_BASE}/api/v1/lodge/reservations/${reservationId}/guests/${guestId}${qs}`,
    {
      method: 'DELETE',
    },
  );
  return handleResponse<LodgeReservation>(res);
}

export async function checkInLodgeReservation(
  id: string,
  data?: { postRoomCharge?: boolean; notes?: string },
): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/reservations/${id}/check-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data ?? {}),
  });
  return handleResponse<LodgeReservation>(res);
}

export async function getLodgeSettlementPreview(
  id: string,
  asOfDate?: string,
): Promise<LodgeSettlementPreview> {
  const qs = asOfDate ? `?asOfDate=${encodeURIComponent(asOfDate)}` : '';
  const res = await apiFetch(
    `${API_BASE}/api/v1/lodge/reservations/${id}/settlement${qs}`,
    { cache: 'no-store' },
  );
  return handleResponse<LodgeSettlementPreview>(res);
}

export async function extendLodgeReservation(
  id: string,
  data: { checkOutDate: string; nightlyRatePaise?: number; notes?: string },
): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/reservations/${id}/extend`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<LodgeReservation>(res);
}

export async function checkOutLodgeReservation(
  id: string,
  data?: {
    asOfDate?: string;
    allowOutstandingBalance?: boolean;
    markDirty?: boolean;
    notes?: string;
  },
): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/reservations/${id}/check-out`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data ?? {}),
  });
  return handleResponse<LodgeReservation>(res);
}

export async function cancelLodgeReservation(
  id: string,
  reason?: string,
): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/reservations/${id}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<LodgeReservation>(res);
}

export async function markNoShowLodgeReservation(
  id: string,
  reason?: string,
): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/reservations/${id}/no-show`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<LodgeReservation>(res);
}

export async function addLodgeFolioCharge(
  reservationId: string,
  data: {
    chargeDate?: string;
    chargeType: LodgeChargeType;
    description: string;
    quantity?: number;
    unitAmountPaise: number;
    sacCode?: string;
    gstRateBps?: number;
    taxInclusive?: boolean;
    replacesChargeId?: string;
  },
): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/reservations/${reservationId}/charges`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<LodgeReservation>(res);
}

export async function voidLodgeFolioCharge(
  chargeId: string,
  reason: string,
): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/charges/${chargeId}/void`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<LodgeReservation>(res);
}

export async function recordLodgePayment(
  reservationId: string,
  data: {
    paymentDate?: string;
    amountPaise: number;
    paymentMethod: RentPaymentMethod;
    referenceNumber?: string;
    financeAccountId?: string;
    notes?: string;
  },
): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/reservations/${reservationId}/payments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<LodgeReservation>(res);
}

export async function reverseLodgePayment(
  paymentId: string,
  reason: string,
): Promise<LodgeReservation> {
  const res = await apiFetch(`${API_BASE}/api/v1/lodge/payments/${paymentId}/reverse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<LodgeReservation>(res);
}

// --- Phase 5: Dormitory API ---

export async function fetchDormitorySummary(): Promise<DormitorySummary> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/summary`, { cache: 'no-store' });
  return handleResponse<DormitorySummary>(res);
}

export async function fetchUnconfiguredDormRooms(): Promise<Space[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/rooms/unconfigured`, {
    cache: 'no-store',
  });
  return handleResponse<Space[]>(res);
}

export async function fetchDormRooms(query?: {
  propertyId?: string;
  businessId?: string;
  buildingId?: string;
  floorId?: string;
  operationalStatus?: DormOperationalStatus;
  housekeepingStatus?: DormHousekeepingStatus;
  genderPolicy?: DormGenderPolicy;
  updatedSince?: string;
}): Promise<DormRoom[]> {
  const params = new URLSearchParams();
  if (query?.propertyId) params.set('propertyId', query.propertyId);
  if (query?.businessId) params.set('businessId', query.businessId);
  if (query?.buildingId) params.set('buildingId', query.buildingId);
  if (query?.floorId) params.set('floorId', query.floorId);
  if (query?.operationalStatus) params.set('operationalStatus', query.operationalStatus);
  if (query?.housekeepingStatus) params.set('housekeepingStatus', query.housekeepingStatus);
  if (query?.genderPolicy) params.set('genderPolicy', query.genderPolicy);
  if (query?.updatedSince) params.set('updatedSince', query.updatedSince);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/rooms${qs}`, { cache: 'no-store' });
  return handleResponse<DormRoom[]>(res);
}

export async function configureDormRoom(data: {
  spaceId?: string | null;
  businessId?: string | null;
  roomNumber?: string | null;
  roomName?: string | null;
  genderPolicy?: DormGenderPolicy;
  operationalStatus?: DormOperationalStatus;
  housekeepingStatus?: DormHousekeepingStatus;
  notes?: string | null;
}): Promise<DormRoom> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<DormRoom>(res);
}

export async function updateDormRoom(
  id: string,
  data: {
    spaceId?: string | null;
    businessId?: string | null;
    roomNumber?: string | null;
    roomName?: string | null;
    genderPolicy?: DormGenderPolicy;
    operationalStatus?: DormOperationalStatus;
    housekeepingStatus?: DormHousekeepingStatus;
    notes?: string | null;
  },
): Promise<DormRoom> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/rooms/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<DormRoom>(res);
}

export async function deleteDormRoom(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/rooms/${id}`, {
    method: 'DELETE',
  });
  return handleResponse<void>(res);
}

export async function fetchDormBeds(query?: {
  propertyId?: string;
  businessId?: string;
  buildingId?: string;
  floorId?: string;
  dormRoomId?: string;
  operationalStatus?: DormOperationalStatus;
  housekeepingStatus?: DormHousekeepingStatus;
  genderPolicy?: DormGenderPolicy;
  search?: string;
  updatedSince?: string;
}): Promise<DormBed[]> {
  const params = new URLSearchParams();
  if (query?.propertyId) params.set('propertyId', query.propertyId);
  if (query?.businessId) params.set('businessId', query.businessId);
  if (query?.buildingId) params.set('buildingId', query.buildingId);
  if (query?.floorId) params.set('floorId', query.floorId);
  if (query?.dormRoomId) params.set('dormRoomId', query.dormRoomId);
  if (query?.operationalStatus) params.set('operationalStatus', query.operationalStatus);
  if (query?.housekeepingStatus) params.set('housekeepingStatus', query.housekeepingStatus);
  if (query?.genderPolicy) params.set('genderPolicy', query.genderPolicy);
  if (query?.search) params.set('search', query.search);
  if (query?.updatedSince) params.set('updatedSince', query.updatedSince);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/beds${qs}`, { cache: 'no-store' });
  return handleResponse<DormBed[]>(res);
}

export async function fetchAvailableDormBeds(
  startDate: string,
  endDate?: string,
  filters?: {
    propertyId?: string;
    buildingId?: string;
    floorId?: string;
    dormRoomId?: string;
    genderPolicy?: DormGenderPolicy;
    housekeepingStatus?: DormHousekeepingStatus;
    search?: string;
  },
): Promise<DormBed[]> {
  const params = new URLSearchParams({ startDate });
  if (endDate) params.set('endDate', endDate);
  if (filters?.propertyId) params.set('propertyId', filters.propertyId);
  if (filters?.buildingId) params.set('buildingId', filters.buildingId);
  if (filters?.floorId) params.set('floorId', filters.floorId);
  if (filters?.dormRoomId) params.set('dormRoomId', filters.dormRoomId);
  if (filters?.genderPolicy) params.set('genderPolicy', filters.genderPolicy);
  if (filters?.housekeepingStatus)
    params.set('housekeepingStatus', filters.housekeepingStatus);
  if (filters?.search) params.set('search', filters.search);
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/beds/available?${params.toString()}`, {
    cache: 'no-store',
  });
  return handleResponse<DormBed[]>(res);
}

export async function fetchDormFloorAvailability(query?: {
  startDate?: string;
  endDate?: string;
  propertyId?: string;
  buildingId?: string;
}): Promise<HospitalityFloorAvailability[]> {
  const params = new URLSearchParams();
  if (query?.startDate) params.set('startDate', query.startDate);
  if (query?.endDate) params.set('endDate', query.endDate);
  if (query?.propertyId) params.set('propertyId', query.propertyId);
  if (query?.buildingId) params.set('buildingId', query.buildingId);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/availability/floors${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<HospitalityFloorAvailability[]>(res);
}

export async function configureDormBed(data: {
  dormRoomId: string;
  bedIdentifier: string;
  bedName?: string;
  bedType?: DormBedType;
  genderPolicy?: DormGenderPolicy;
  monthlyFeePaise?: number;
  weeklyFeePaise?: number;
  dailyFeePaise?: number;
  securityDepositPaise?: number;
  isSellable?: boolean;
  operationalStatus?: DormOperationalStatus;
  housekeepingStatus?: DormHousekeepingStatus;
  notes?: string;
}): Promise<DormBed> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/beds`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<DormBed>(res);
}

export async function updateDormBed(
  id: string,
  data: {
    dormRoomId?: string;
    bedIdentifier?: string | null;
    bedName?: string | null;
    bedType?: DormBedType;
    genderPolicy?: DormGenderPolicy;
    monthlyFeePaise?: number;
    weeklyFeePaise?: number;
    dailyFeePaise?: number;
    securityDepositPaise?: number;
    isSellable?: boolean;
    operationalStatus?: DormOperationalStatus;
    housekeepingStatus?: DormHousekeepingStatus;
    notes?: string | null;
  },
): Promise<DormBed> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/beds/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<DormBed>(res);
}

export async function deleteDormBed(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/beds/${id}`, {
    method: 'DELETE',
  });
  return handleResponse<void>(res);
}

export async function fetchDormResidents(
  search?: string,
  updatedSince?: string,
): Promise<DormResident[]> {
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  if (updatedSince) params.set('updatedSince', updatedSince);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/residents${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<DormResident[]>(res);
}

export async function createDormResident(data: {
  name: string;
  phone?: string;
  email?: string;
  idProofType?: string;
  idProofNumber?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  guardianOrOrg?: string;
  permanentAddress?: string;
  notes?: string;
  clientIdempotencyKey?: string;
}): Promise<DormResident> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/residents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<DormResident>(res);
}

export async function fetchDormAllocations(query?: {
  status?: DormAllocationStatus;
  bedId?: string;
  residentId?: string;
  updatedSince?: string;
}): Promise<DormAllocation[]> {
  const params = new URLSearchParams();
  if (query?.status) params.set('status', query.status);
  if (query?.bedId) params.set('bedId', query.bedId);
  if (query?.residentId) params.set('residentId', query.residentId);
  if (query?.updatedSince) params.set('updatedSince', query.updatedSince);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/allocations${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<DormAllocation[]>(res);
}

export async function fetchDormAllocation(id: string): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/allocations/${id}`, {
    cache: 'no-store',
  });
  return handleResponse<DormAllocation>(res);
}

export async function createDormAllocation(data: {
  bedId: string;
  residentId: string;
  startDate: string;
  endDate?: string;
  billingCycle?: DormBillingCycle;
  feeAmountPaise?: number;
  securityDepositPaise?: number;
  depositPaidPaise?: number;
  depositPaymentMethod?: RentPaymentMethod;
  dueDay?: number;
  status?: 'reserved' | 'active';
  generateInitialCharge?: boolean;
  sacCode?: string;
  gstRateBps?: number;
  taxInclusive?: boolean;
  notes?: string;
  clientIdempotencyKey?: string;
}): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/allocations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<DormAllocation>(res);
}

export async function moveInDormAllocation(id: string): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/allocations/${id}/move-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  return handleResponse<DormAllocation>(res);
}

export async function updateDormAllocation(
  id: string,
  data: {
    bedId?: string;
    startDate?: string;
    endDate?: string | null;
    billingCycle?: DormBillingCycle;
    feeAmountPaise?: number;
    securityDepositPaise?: number;
    dueDay?: number;
    sacCode?: string | null;
    gstRateBps?: number;
    taxInclusive?: boolean;
    notes?: string | null;
    reason?: string;
  },
): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/allocations/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<DormAllocation>(res);
}

export async function revertMoveInDormAllocation(
  id: string,
  reason: string,
): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/allocations/${id}/revert-move-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<DormAllocation>(res);
}

export async function voidDormFeeCharge(
  chargeId: string,
  reason: string,
): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/charges/${chargeId}/void`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<DormAllocation>(res);
}

export async function getDormSettlementPreview(
  id: string,
  moveOutDate?: string,
): Promise<DormSettlementPreview> {
  const qs = moveOutDate
    ? `?moveOutDate=${encodeURIComponent(moveOutDate)}`
    : '';
  const res = await apiFetch(
    `${API_BASE}/api/v1/dormitory/allocations/${id}/settlement${qs}`,
    { cache: 'no-store' },
  );
  return handleResponse<DormSettlementPreview>(res);
}

export async function extendDormAllocation(
  id: string,
  data: {
    endDate?: string;
    openEnded?: boolean;
    feeAmountPaise?: number;
    notes?: string;
  },
): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/allocations/${id}/extend`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<DormAllocation>(res);
}

export async function moveOutDormAllocation(
  id: string,
  data?: {
    moveOutDate?: string;
    allowOutstandingBalance?: boolean;
    markDirty?: boolean;
    notes?: string;
  },
): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/allocations/${id}/move-out`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data ?? {}),
  });
  return handleResponse<DormAllocation>(res);
}

export async function transferDormBed(
  id: string,
  data: { targetBedId: string; transferDate?: string; feeAmountPaise?: number; reason: string },
): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/allocations/${id}/transfer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<DormAllocation>(res);
}

export async function cancelDormAllocation(
  id: string,
  reason?: string,
): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/allocations/${id}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<DormAllocation>(res);
}

export async function addDormFeeCharge(
  allocationId: string,
  data: {
    chargeType: DormFeeChargeType;
    periodStart: string;
    periodEnd: string;
    dueDate: string;
    baseAmountPaise: number;
    sacCode?: string;
    gstRateBps?: number;
    taxInclusive?: boolean;
    notes?: string;
    replacesChargeId?: string;
  },
): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/allocations/${allocationId}/charges`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<DormAllocation>(res);
}

export async function recordDormPayment(
  allocationId: string,
  data: {
    paymentDate?: string;
    amountPaise: number;
    paymentMethod: RentPaymentMethod;
    referenceNumber?: string;
    financeAccountId?: string;
    notes?: string;
  },
): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/allocations/${allocationId}/payments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<DormAllocation>(res);
}

export async function reverseDormPayment(
  paymentId: string,
  reason: string,
): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/payments/${paymentId}/reverse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return handleResponse<DormAllocation>(res);
}

export async function recordDormDeposit(
  allocationId: string,
  data: {
    transactionType: 'received' | 'refunded' | 'deducted';
    amountPaise: number;
    transactionDate?: string;
    paymentMethod?: RentPaymentMethod;
    referenceNumber?: string;
    notes?: string;
  },
): Promise<DormAllocation> {
  const res = await apiFetch(`${API_BASE}/api/v1/dormitory/allocations/${allocationId}/deposits`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<DormAllocation>(res);
}

export async function downloadFinanceCsv(query?: {
  fromDate?: string;
  toDate?: string;
  transactionType?: FinanceTransactionType;
  status?: 'posted' | 'reversed';
  propertyId?: string;
  businessId?: string;
  domain?: FinanceDomain;
}): Promise<string> {
  const params = new URLSearchParams();
  if (query?.fromDate) params.set('fromDate', query.fromDate);
  if (query?.toDate) params.set('toDate', query.toDate);
  if (query?.transactionType) params.set('transactionType', query.transactionType);
  if (query?.status) params.set('status', query.status);
  if (query?.propertyId) params.set('propertyId', query.propertyId);
  if (query?.businessId) params.set('businessId', query.businessId);
  if (query?.domain) params.set('domain', query.domain);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/finance/export.csv${qs}`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new ApiError(`CSV export failed (${res.status})`, res.status);
  }
  return res.text();
}

// --- Workspaces, Members & Invitations ---

export async function fetchOrganizationSettings(): Promise<OrganizationSettings> {
  const res = await apiFetch(`${API_BASE}/api/v1/organizations/current`, {
    cache: 'no-store',
  });
  return handleResponse<OrganizationSettings>(res);
}

export async function updateOrganizationModules(data: {
  name?: string;
  enabledModules?: AppModuleKey[];
  onboardingPreset?: OnboardingPreset;
  onboardingCompleted?: boolean;
}): Promise<OrganizationSettings> {
  const res = await apiFetch(`${API_BASE}/api/v1/organizations/current/modules`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<OrganizationSettings>(res);
}

export async function completeOnboarding(data: {
  preset: OnboardingPreset;
  organizationName?: string;
  businessName?: string;
  businessType?: BusinessType;
  extraModules?: AppModuleKey[];
}): Promise<OrganizationSettings> {
  const res = await apiFetch(`${API_BASE}/api/v1/organizations/current/onboarding`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<OrganizationSettings>(res);
}

export async function fetchOrganizationUsage(): Promise<OrgUsage> {
  const res = await apiFetch(`${API_BASE}/api/v1/organizations/current/usage`, {
    cache: 'no-store',
  });
  return handleResponse<OrgUsage>(res);
}

export async function fetchMembers(): Promise<OrganizationMember[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/members`, {
    cache: 'no-store',
  });
  return handleResponse<OrganizationMember[]>(res);
}

export async function updateMember(
  memberId: string,
  data: {
    role?: MemberRole;
    status?: 'active' | 'disabled';
    hideCostProfit?: boolean;
    scopes?: Array<{
      module: AppModuleKey;
      scopeType: ScopeType;
      scopeId?: string | null;
      accessLevel: AccessLevel;
    }>;
  },
): Promise<OrganizationMember> {
  const res = await apiFetch(`${API_BASE}/api/v1/members/${memberId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<OrganizationMember>(res);
}

export async function removeMember(memberId: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/v1/members/${memberId}`, {
    method: 'DELETE',
  });
  await handleResponse<Record<string, never>>(res);
}

export async function fetchInvitations(): Promise<OrganizationInvitation[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/invitations`, {
    cache: 'no-store',
  });
  return handleResponse<OrganizationInvitation[]>(res);
}

export async function createInvitation(data: {
  email: string;
  roleTemplate?: InviteRoleTemplate;
  invitedRole?: MemberRole;
  businessIds?: string[];
  propertyIds?: string[];
  scopes?: Array<{
    module: AppModuleKey;
    scopeType: ScopeType;
    scopeId?: string | null;
    accessLevel: AccessLevel;
  }>;
  sendEmail?: boolean;
  expiresInDays?: number;
}): Promise<CreateInvitationResponse> {
  const res = await apiFetch(`${API_BASE}/api/v1/invitations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<CreateInvitationResponse>(res);
}

export async function revokeInvitation(invitationId: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/v1/invitations/${invitationId}`, {
    method: 'DELETE',
  });
  await handleResponse<Record<string, never>>(res);
}

export async function previewInvitation(token: string): Promise<InvitationPreview> {
  const qs = new URLSearchParams({ token });
  const res = await fetchWithCorrelation(`${API_BASE}/api/v1/invitations/preview?${qs.toString()}`, {
    cache: 'no-store',
  });
  return handleResponse<InvitationPreview>(res);
}

export async function fetchPendingInvitationsForMe(): Promise<OrganizationInvitation[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/invitations/pending-for-me`, {
    cache: 'no-store',
  });
  return handleResponse<OrganizationInvitation[]>(res);
}

export async function acceptInvitation(data: {
  token?: string;
  invitationId?: string;
}): Promise<{ organizationId: string; memberId: string; role: MemberRole }> {
  const res = await apiFetch(`${API_BASE}/api/v1/invitations/accept`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<{ organizationId: string; memberId: string; role: MemberRole }>(res);
}

export interface ActiveImpersonation {
  id: string;
  subjectUserId: string;
  subjectEmail: string | null;
  supportTicketId?: string | null;
  expiresAt: string;
  reason: string;
}

export async function startImpersonation(
  subjectUserId: string,
  reason: string,
  supportTicketId?: string,
): Promise<ActiveImpersonation> {
  const res = await apiFetch(`${API_BASE}/api/v1/admin/impersonations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      subjectUserId,
      reason,
      ...(supportTicketId ? { supportTicketId } : {}),
    }),
  });
  return handleResponse<ActiveImpersonation>(res);
}

export async function endImpersonation(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/api/v1/admin/impersonations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await handleResponse<{ revoked: boolean }>(res);
}

export async function fetchActiveImpersonation(): Promise<ActiveImpersonation | null> {
  const res = await apiFetch(`${API_BASE}/api/v1/user/impersonation`, {
    cache: 'no-store',
  });
  return handleResponse<ActiveImpersonation | null>(res);
}

export async function fetchSupportTickets(): Promise<SupportTicket[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/support`, {
    cache: 'no-store',
  });
  return handleResponse<SupportTicket[]>(res);
}

export async function createSupportTicket(
  data: CreateSupportTicketInput,
): Promise<SupportTicket> {
  const res = await apiFetch(`${API_BASE}/api/v1/support`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<SupportTicket>(res);
}

export async function fetchAdminSupportTickets(
  status?: SupportTicketStatus,
): Promise<SupportTicket[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/support/admin${query}`, {
    cache: 'no-store',
  });
  return handleResponse<SupportTicket[]>(res);
}

export async function updateSupportTicketStatus(
  id: string,
  status: SupportTicketStatus,
): Promise<SupportTicket> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/support/${encodeURIComponent(id)}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    },
  );
  return handleResponse<SupportTicket>(res);
}

export async function fetchActiveSessions(): Promise<ActiveSessionsResponse> {
  const res = await apiFetch(`${API_BASE}/api/v1/auth/sessions`, {
    cache: 'no-store',
  });
  return handleResponse<ActiveSessionsResponse>(res);
}

export async function revokeOtherSessions(): Promise<RevokeOtherSessionsResponse> {
  const res = await apiFetch(`${API_BASE}/api/v1/auth/sessions/revoke-others`, {
    method: 'POST',
  });
  return handleResponse<RevokeOtherSessionsResponse>(res);
}

export async function revokeSessionById(
  id: string,
): Promise<RevokeSessionResponse> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/auth/sessions/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
  return handleResponse<RevokeSessionResponse>(res);
}

export async function requestOrganizationExport(options?: {
  force?: boolean;
  mode?: 'async' | 'sync';
}): Promise<OrganizationExport> {
  const res = await apiFetch(`${API_BASE}/api/v1/organizations/current/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options ?? {}),
  });
  return handleResponse<OrganizationExport>(res);
}

export async function processOrganizationExport(
  id: string,
): Promise<OrganizationExport> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/organizations/current/export/${encodeURIComponent(id)}/process`,
    { method: 'POST' },
  );
  return handleResponse<OrganizationExport>(res);
}

export async function fetchOrganizationExports(): Promise<OrganizationExport[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/organizations/current/export`, {
    cache: 'no-store',
  });
  return handleResponse<OrganizationExport[]>(res);
}

export async function fetchOrganizationExport(
  id: string,
  options?: { download?: boolean },
): Promise<OrganizationExport> {
  const qs = options?.download ? '?download=true' : '';
  const res = await apiFetch(
    `${API_BASE}/api/v1/organizations/current/export/${encodeURIComponent(id)}${qs}`,
    { cache: 'no-store' },
  );
  return handleResponse<OrganizationExport>(res);
}

export async function selfPurgeCurrentOrganization(
  payload: SelfPurgeOrganizationPayload,
): Promise<SelfPurgeOrganizationResult> {
  const res = await apiFetch(`${API_BASE}/api/v1/organizations/current/purge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const result = await handleResponse<SelfPurgeOrganizationResult>(res);
  clearApiCache();
  return result;
}

export async function fetchDemoStatus(): Promise<DemoStatus> {
  const res = await apiFetch(`${API_BASE}/api/v1/organizations/current/demo`, {
    cache: 'no-store',
  });
  return handleResponse<DemoStatus>(res);
}

export async function seedDemoWorkspace(
  mode?: DemoMode,
): Promise<DemoSeedResult> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/organizations/current/demo/seed`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(mode ? { mode } : {}),
    },
  );
  const data = await handleResponse<DemoSeedResult>(res);
  clearApiCache();
  return data;
}

export async function resetDemoWorkspace(): Promise<DemoResetResult> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/organizations/current/demo/reset`,
    { method: 'POST' },
  );
  const data = await handleResponse<DemoResetResult>(res);
  clearApiCache();
  return data;
}

export async function fetchImportTemplates(): Promise<ImportTemplateMetadata[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/imports/templates`, {
    cache: 'no-store',
  });
  return handleResponse<ImportTemplateMetadata[]>(res);
}

export async function downloadImportTemplate(
  entityType: ImportEntityType,
  format: ImportFileFormat = 'csv',
): Promise<Blob> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/imports/templates/${encodeURIComponent(entityType)}?format=${encodeURIComponent(format)}`,
    { cache: 'no-store' },
  );
  if (!res.ok) {
    throw new ApiError(
      `Template download failed (${res.status})`,
      res.status,
    );
  }
  return res.blob();
}

export async function executeBulkImport(input: {
  entityType: ImportEntityType;
  format?: ImportFileFormat;
  csvText?: string;
  xlsxBase64?: string;
  dryRun?: boolean;
  mode?: ImportDuplicateMode;
  stockMode?: ImportStockMode;
  businessId?: string;
}): Promise<ImportExecutionResult> {
  const res = await apiFetch(`${API_BASE}/api/v1/imports/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await handleResponse<ImportExecutionResult>(res);
  if (!data.dryRun && (data.createdCount > 0 || data.updatedCount > 0)) {
    clearApiCache();
  }
  return data;
}

// --- P2.4 Private Document Vault API ---

export async function fetchDocuments(query?: {
  entityType?: DocumentEntityType;
  entityId?: string;
  category?: DocumentCategory;
  limit?: number;
}): Promise<VaultDocument[]> {
  const params = new URLSearchParams();
  if (query?.entityType) params.set('entityType', query.entityType);
  if (query?.entityId) params.set('entityId', query.entityId);
  if (query?.category) params.set('category', query.category);
  if (query?.limit) params.set('limit', String(query.limit));
  const qs = params.toString();
  const res = await apiFetch(
    `${API_BASE}/api/v1/documents${qs ? `?${qs}` : ''}`,
    { cache: 'no-store' },
  );
  return handleResponse<VaultDocument[]>(res);
}

export async function createDocumentUploadUrl(input: {
  entityType: DocumentEntityType;
  entityId?: string;
  category: DocumentCategory;
  title: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  notes?: string;
}): Promise<DocumentUploadIntent> {
  const res = await apiFetch(`${API_BASE}/api/v1/documents/upload-url`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return handleResponse<DocumentUploadIntent>(res);
}

export async function confirmDocumentUpload(
  documentId: string,
  sha256?: string,
): Promise<VaultDocument> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/documents/${encodeURIComponent(documentId)}/confirm`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sha256 ? { sha256 } : {}),
    },
  );
  return handleResponse<VaultDocument>(res);
}

export async function computeFileSha256Hex(file: Blob): Promise<string | undefined> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return undefined;
  try {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return undefined;
  }
}

export const VAULT_MAX_FILE_BYTES = 15 * 1024 * 1024;

export const VAULT_ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/heic',
  'text/csv',
  'text/plain',
] as const;

/**
 * Client-side mirror of the server vault limits so oversized or
 * unsupported files fail at pick time with a clear message instead of
 * after a doomed upload round-trip. Returns an error message or null.
 */
export function validateVaultFile(file: {
  size: number;
  type: string;
}): string | null {
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return 'Selected file is empty.';
  }
  if (file.size > VAULT_MAX_FILE_BYTES) {
    return `File is ${(file.size / (1024 * 1024)).toFixed(1)} MB — the vault limit is 15 MB.`;
  }
  if (
    !(VAULT_ALLOWED_MIME_TYPES as readonly string[]).includes(file.type)
  ) {
    return 'This file type is not permitted in the vault. Allowed: PDF, PNG, JPEG, WebP, HEIC, CSV, and plain text.';
  }
  return null;
}

export async function uploadVaultFile(input: {
  file: File;
  entityType: DocumentEntityType;
  entityId?: string;
  category: DocumentCategory;
  title: string;
  notes?: string;
}): Promise<VaultDocument> {
  const validationError = validateVaultFile(input.file);
  if (validationError) {
    throw new ApiError(validationError, 400);
  }
  const mimeType = input.file.type || 'application/octet-stream';
  const intent = await createDocumentUploadUrl({
    entityType: input.entityType,
    entityId: input.entityId,
    category: input.category,
    title: input.title,
    fileName: input.file.name,
    mimeType,
    byteSize: input.file.size,
    notes: input.notes,
  });

  const putRes = await fetch(intent.uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': mimeType,
    },
    body: input.file,
  });
  if (!putRes.ok) {
    const detail = await putRes.text().catch(() => '');
    throw new ApiError(
      `Direct upload to vault storage failed (HTTP ${putRes.status})${detail ? `: ${detail.slice(0, 120)}` : ''}`,
      putRes.status,
    );
  }

  // The server computes the SHA-256 from the stored bytes at confirm
  // time; a client-supplied digest is never trusted.
  return confirmDocumentUpload(intent.document.id);
}

export async function getDocumentDownloadUrl(
  documentId: string,
): Promise<DocumentDownloadLink> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/documents/${encodeURIComponent(documentId)}/download-url`,
    { cache: 'no-store' },
  );
  return handleResponse<DocumentDownloadLink>(res);
}

export async function deleteVaultDocument(
  documentId: string,
): Promise<{ deleted: true; id: string }> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/documents/${encodeURIComponent(documentId)}`,
    { method: 'DELETE' },
  );
  return handleResponse<{ deleted: true; id: string }>(res);
}

export async function fetchSupportTicketScreenshotsAdmin(
  ticketId: string,
): Promise<VaultDocument[]> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/documents/admin/support/${encodeURIComponent(ticketId)}`,
    { cache: 'no-store' },
  );
  return handleResponse<VaultDocument[]>(res);
}

// --- Audit Logs & Retention (P2.1) ---

export interface AuditLogFilterParams {
  category?: AuditCategory | '';
  action?: string;
  actor?: string;
  resourceType?: string;
  resourceId?: string;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

function buildAuditQueryString(filters?: AuditLogFilterParams): string {
  const params = new URLSearchParams();
  if (filters?.category) params.set('category', filters.category);
  if (filters?.action) params.set('action', filters.action);
  if (filters?.actor) params.set('actor', filters.actor);
  if (filters?.resourceType) params.set('resourceType', filters.resourceType);
  if (filters?.resourceId) params.set('resourceId', filters.resourceId);
  if (filters?.search) params.set('search', filters.search);
  if (filters?.from) params.set('from', filters.from);
  if (filters?.to) params.set('to', filters.to);
  if (filters?.page) params.set('page', String(filters.page));
  if (filters?.limit) params.set('limit', String(filters.limit));
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export async function fetchAuditLogs(
  filters?: AuditLogFilterParams,
): Promise<AuditLogListResponse> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/audit-logs${buildAuditQueryString(filters)}`,
    { cache: 'no-store' },
  );
  return handleResponse<AuditLogListResponse>(res);
}

export async function fetchAuditRetention(): Promise<AuditRetentionSummary> {
  const res = await apiFetch(`${API_BASE}/api/v1/audit-logs/retention`, {
    cache: 'no-store',
  });
  return handleResponse<AuditRetentionSummary>(res);
}

export async function updateAuditRetention(
  retentionDays: number | null,
): Promise<AuditRetentionSummary> {
  const res = await apiFetch(`${API_BASE}/api/v1/audit-logs/retention`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ retentionDays }),
  });
  return handleResponse<AuditRetentionSummary>(res);
}

export async function downloadAuditLogsCsv(
  filters?: Omit<AuditLogFilterParams, 'page' | 'limit'>,
): Promise<void> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/audit-logs/export${buildAuditQueryString(filters)}`,
    { cache: 'no-store' },
  );
  if (!res.ok) {
    throw new ApiError(`Audit export failed (${res.status})`, res.status);
  }
  const blob = await res.blob();
  if (typeof window === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

// --- Tax Profile & Accountant Pack (P2.5) ---

export async function fetchOrganizationTaxProfile(): Promise<OrganizationTaxProfile> {
  const res = await apiFetch(`${API_BASE}/api/v1/organizations/current/tax-profile`, {
    cache: 'no-store',
  });
  return handleResponse<OrganizationTaxProfile>(res);
}

export async function updateOrganizationTaxProfile(data: {
  taxRegistrationNumber?: string | null;
  taxLegalName?: string | null;
  taxAddress?: string | null;
  taxStateName?: string | null;
}): Promise<OrganizationTaxProfile> {
  const res = await apiFetch(`${API_BASE}/api/v1/organizations/current/tax-profile`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const updated = await handleResponse<OrganizationTaxProfile>(res);
  clearApiCache();
  return updated;
}

export interface AccountingQueryFilters {
  fromDate?: string;
  toDate?: string;
  businessId?: string;
}

function buildAccountingQueryString(
  filters?: AccountingQueryFilters & {
    format?: 'xlsx' | 'csv' | 'ndjson' | 'summary' | 'portal';
  },
): string {
  const params = new URLSearchParams();
  if (filters?.fromDate) params.set('fromDate', filters.fromDate);
  if (filters?.toDate) params.set('toDate', filters.toDate);
  if (filters?.businessId) params.set('businessId', filters.businessId);
  if (filters?.format) params.set('format', filters.format);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export async function fetchAccountingTaxSummary(
  filters?: AccountingQueryFilters,
): Promise<AccountingTaxSummary> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/accounting/tax-summary${buildAccountingQueryString(filters)}`,
    { cache: 'no-store' },
  );
  return handleResponse<AccountingTaxSummary>(res);
}

export async function fetchAccountingGstr1Json(
  filters?: AccountingQueryFilters & { format?: 'summary' | 'portal' },
): Promise<Record<string, unknown>> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/accounting/export/gstr1.json${buildAccountingQueryString(filters)}`,
    { cache: 'no-store' },
  );
  return handleResponse<Record<string, unknown>>(res);
}

export async function downloadAccountingStreamExport(
  filters?: AccountingQueryFilters & { format?: 'csv' | 'ndjson' },
): Promise<void> {
  const format = filters?.format ?? 'csv';
  const res = await apiFetch(
    `${API_BASE}/api/v1/accounting/export/stream${buildAccountingQueryString({
      ...filters,
      format,
    })}`,
    { cache: 'no-store' },
  );
  if (!res.ok) {
    throw new ApiError(
      `Streaming accounting export failed (${res.status})`,
      res.status,
    );
  }
  const blob = await res.blob();
  if (typeof window === 'undefined') return;
  const from = filters?.fromDate ?? 'start';
  const to = filters?.toDate ?? new Date().toISOString().slice(0, 10);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `nexestate-tax-register-${from}-to-${to}.${format}`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function downloadAccountingPack(
  filters?: AccountingQueryFilters & { format?: 'xlsx' | 'csv' },
): Promise<void> {
  const format = filters?.format ?? 'xlsx';
  const res = await apiFetch(
    `${API_BASE}/api/v1/accounting/export/accountant-pack${buildAccountingQueryString({
      ...filters,
      format,
    })}`,
    { cache: 'no-store' },
  );
  if (!res.ok) {
    throw new ApiError(`Accountant pack download failed (${res.status})`, res.status);
  }
  const blob = await res.blob();
  if (typeof window === 'undefined') return;
  const from = filters?.fromDate ?? 'start';
  const to = filters?.toDate ?? new Date().toISOString().slice(0, 10);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `nexestate-accountant-pack-${from}-to-${to}.${format}`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

// --- Extended POS APIs ---
export async function fetchSuppliers(businessId?: string): Promise<Supplier[]> {
  const qs = businessId ? `?businessId=${encodeURIComponent(businessId)}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/inventory/suppliers${qs}`, { cache: 'no-store' });
  return handleResponse<Supplier[]>(res);
}

export async function createSupplier(data: {
  businessId?: string;
  name: string;
  supplierType?: SupplierType;
  phone?: string;
  email?: string;
  gstin?: string;
  taxStateName?: string;
  address?: string;
  notes?: string;
}): Promise<Supplier> {
  const res = await apiFetch(`${API_BASE}/api/v1/inventory/suppliers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Supplier>(res);
}

export async function fetchStockReceivings(businessId: string): Promise<StockReceiving[]> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/${encodeURIComponent(businessId)}/receivings`,
    {
      cache: 'no-store',
      ...(cashierToken ? { headers: { 'X-Pos-Cashier-Token': cashierToken } } : {}),
    },
  );
  return handleResponse<StockReceiving[]>(res);
}

export async function createStockReceiving(
  businessId: string,
  data: {
    supplierId?: string;
    referenceNumber?: string;
    receivedDate?: string;
    paymentMethod?: 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'CARD' | 'CREDIT' | 'OTHER';
    financeAccountId?: string;
    updateProductCost?: boolean;
    notes?: string;
    items: Array<{
      productId: string;
      quantityPacks: number;
      packMultiplier?: number;
      unitCostPaise: number;
    }>;
  },
): Promise<StockReceiving> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/${encodeURIComponent(businessId)}/receivings`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
      },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<StockReceiving>(res);
}

export async function transferInventoryStock(data: {
  sourceBusinessId: string;
  targetBusinessId: string;
  sourceProductId: string;
  targetProductId?: string;
  quantity: number;
  notes?: string;
}): Promise<{
  transferRef: string;
  sourceBalanceAfter: number;
  targetProductId: string;
  targetBalanceAfter: number;
}> {
  const res = await apiFetch(`${API_BASE}/api/v1/inventory/transfers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse(res);
}

export async function fetchProductBarcodes(
  businessId: string,
  productId: string,
): Promise<ProductBarcodeAlias[]> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/${encodeURIComponent(businessId)}/products/${encodeURIComponent(productId)}/barcodes`,
    { cache: 'no-store' },
  );
  return handleResponse<ProductBarcodeAlias[]>(res);
}

export async function addProductBarcode(
  businessId: string,
  productId: string,
  data: { barcode: string; packMultiplier?: number; label?: string },
): Promise<ProductBarcodeAlias> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/${encodeURIComponent(businessId)}/products/${encodeURIComponent(productId)}/barcodes`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<ProductBarcodeAlias>(res);
}

export async function fetchProductBom(
  businessId: string,
  productId: string,
): Promise<ProductBomItem[]> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/${encodeURIComponent(businessId)}/products/${encodeURIComponent(productId)}/bom`,
    {
      cache: 'no-store',
      ...(cashierToken ? { headers: { 'X-Pos-Cashier-Token': cashierToken } } : {}),
    },
  );
  return handleResponse<ProductBomItem[]>(res);
}

export async function fetchInventoryAudits(
  businessId: string,
): Promise<InventoryAuditSession[]> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/${encodeURIComponent(businessId)}/audits`,
    {
      cache: 'no-store',
      ...(cashierToken ? { headers: { 'X-Pos-Cashier-Token': cashierToken } } : {}),
    },
  );
  return handleResponse<InventoryAuditSession[]>(res);
}

export async function createInventoryAudit(
  businessId: string,
  data?: { notes?: string; productIds?: string[] },
): Promise<InventoryAuditSession> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/${encodeURIComponent(businessId)}/audits`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
      },
      body: JSON.stringify(data ?? {}),
    },
  );
  return handleResponse<InventoryAuditSession>(res);
}

export async function updateInventoryAuditCounts(
  businessId: string,
  sessionId: string,
  lines: Array<{ productId: string; countedStock: number }>,
): Promise<InventoryAuditSession> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/${encodeURIComponent(businessId)}/audits/${encodeURIComponent(sessionId)}/counts`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(cashierToken ? { 'X-Pos-Cashier-Token': cashierToken } : {}),
      },
      body: JSON.stringify({ lines }),
    },
  );
  return handleResponse<InventoryAuditSession>(res);
}

export async function confirmInventoryAudit(
  businessId: string,
  sessionId: string,
): Promise<InventoryAuditSession> {
  const cashierToken = getPosCashierToken(businessId);
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/${encodeURIComponent(businessId)}/audits/${encodeURIComponent(sessionId)}/confirm`,
    {
      method: 'POST',
      ...(cashierToken ? { headers: { 'X-Pos-Cashier-Token': cashierToken } } : {}),
    },
  );
  return handleResponse<InventoryAuditSession>(res);
}

export async function fetchWeightedBarcodeRule(
  businessId: string,
): Promise<WeightedBarcodeRule> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/inventory/${encodeURIComponent(businessId)}/weighted-barcode-rule`,
    { cache: 'no-store' },
  );
  return handleResponse<WeightedBarcodeRule>(res);
}

export async function fetchShiftCashMovements(
  businessId: string,
  shiftId: string,
): Promise<PosCashMovement[]> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${encodeURIComponent(businessId)}/shifts/${encodeURIComponent(shiftId)}/cash-movements`,
    { cache: 'no-store' },
  );
  return handleResponse<PosCashMovement[]>(res);
}

export async function recordShiftCashMovement(
  businessId: string,
  shiftId: string,
  data: { direction: 'in' | 'out'; amountPaise: number; reason: string },
): Promise<PosCashMovement> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${encodeURIComponent(businessId)}/shifts/${encodeURIComponent(shiftId)}/cash-movements`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<PosCashMovement>(res);
}

export async function fetchKitchenTickets(
  businessId: string,
  statuses?: KotStatus[],
): Promise<KitchenTicket[]> {
  const qs = statuses?.length ? `?status=${statuses.join(',')}` : '';
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${encodeURIComponent(businessId)}/kitchen-tickets${qs}`,
    { cache: 'no-store' },
  );
  return handleResponse<KitchenTicket[]>(res);
}

export async function fireKitchenTicket(
  businessId: string,
  data: {
    salesOrderId?: string;
    heldOrderId?: string;
    slotId?: string;
    slotLabel?: string;
    serviceType?: PosSlotType;
    notes?: string;
    items: Array<{
      productId?: string;
      otcItemId?: string;
      itemName: string;
      quantity: number;
      prepNote?: string;
      prepMinutes?: number;
      spiceLevel?: string;
      customerNote?: string;
    }>;
  },
): Promise<KitchenTicket> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${encodeURIComponent(businessId)}/kitchen-tickets`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<KitchenTicket>(res);
}

export async function updateKitchenTicketStatus(
  businessId: string,
  ticketId: string,
  status: KotStatus,
): Promise<KitchenTicket> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${encodeURIComponent(businessId)}/kitchen-tickets/${encodeURIComponent(ticketId)}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    },
  );
  return handleResponse<KitchenTicket>(res);
}

export async function fetchPosServiceSlots(
  businessId: string,
): Promise<PosServiceSlot[]> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${encodeURIComponent(businessId)}/service-slots`,
    { cache: 'no-store' },
  );
  return handleResponse<PosServiceSlot[]>(res);
}

export async function fetchBusinessDayparts(
  businessId: string,
): Promise<BusinessDaypart[]> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${encodeURIComponent(businessId)}/dayparts`,
    { cache: 'no-store' },
  );
  return handleResponse<BusinessDaypart[]>(res);
}

export async function updateMenuItemMetadata(
  businessId: string,
  itemType: 'product' | 'otc_item',
  itemId: string,
  data: {
    diet?: DietType;
    prepNote?: string | null;
    prepMinutes?: number | null;
    showOnMenu?: boolean;
    spiceChoiceEnabled?: boolean;
    daypartIds?: string[];
    foodTags?: string[];
  },
) {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${encodeURIComponent(businessId)}/menu-metadata/${itemType}/${encodeURIComponent(itemId)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse(res);
}

export async function fetchPublicCafeMenu(
  businessId: string,
): Promise<PublicCafeMenuResponse> {
  const res = await fetchWithCorrelation(
    `${API_BASE}/api/v1/pos/public-menu/${encodeURIComponent(businessId)}`,
    { cache: 'no-store' },
  );
  return handleResponse<PublicCafeMenuResponse>(res);
}

export async function fetchMoneyInvariants(
  businessId: string,
): Promise<MoneyInvariantReport> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${encodeURIComponent(businessId)}/audit/invariants`,
    { cache: 'no-store' },
  );
  return handleResponse<MoneyInvariantReport>(res);
}

// --- P3.4 Generalized Currency / Locale / Timezone Formatting ---
export function formatTimestamp(
  value: string | Date | null | undefined,
  options?: { timeZone?: string; locale?: string; includeTime?: boolean },
): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const timeZone = options?.timeZone || 'Asia/Kolkata';
  const locale = options?.locale || 'en-IN';
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      ...(options?.includeTime
        ? { hour: '2-digit', minute: '2-digit' }
        : {}),
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export async function fetchOrganizationLocale(): Promise<OrganizationLocaleSettings> {
  const res = await apiFetch(`${API_BASE}/api/v1/organizations/current/locale`, {
    cache: 'no-store',
  });
  return handleResponse<OrganizationLocaleSettings>(res);
}

export async function updateOrganizationLocale(data: {
  defaultCurrency?: string;
  timezone?: string;
  locale?: string;
}): Promise<OrganizationLocaleSettings> {
  const res = await apiFetch(`${API_BASE}/api/v1/organizations/current/locale`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<OrganizationLocaleSettings>(res);
}

// --- P2.8 Feature Flags ---
export async function fetchCurrentFeatureFlags(): Promise<ResolvedFeatureFlags> {
  const res = await apiFetch(`${API_BASE}/api/v1/feature-flags/current`, {
    cache: 'no-store',
  });
  return handleResponse<ResolvedFeatureFlags>(res);
}

export async function fetchAdminFeatureFlags(): Promise<FeatureFlagAdminView[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/admin/feature-flags`, {
    cache: 'no-store',
  });
  return handleResponse<FeatureFlagAdminView[]>(res);
}

export async function updateAdminFeatureFlag(
  key: string,
  data: {
    name?: string;
    description?: string | null;
    defaultEnabled?: boolean;
    killSwitch?: boolean;
    rolloutPercent?: number;
  },
): Promise<FeatureFlagDefinition> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/admin/feature-flags/${encodeURIComponent(key)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<FeatureFlagDefinition>(res);
}

export async function setAdminFeatureFlagOverride(
  key: string,
  orgId: string,
  data: { enabled: boolean; reason?: string | null },
): Promise<OrganizationFeatureFlagOverride> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/admin/feature-flags/${encodeURIComponent(key)}/organizations/${encodeURIComponent(orgId)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<OrganizationFeatureFlagOverride>(res);
}

export async function deleteAdminFeatureFlagOverride(
  key: string,
  orgId: string,
): Promise<{ deleted: boolean }> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/admin/feature-flags/${encodeURIComponent(key)}/organizations/${encodeURIComponent(orgId)}`,
    { method: 'DELETE' },
  );
  return handleResponse<{ deleted: boolean }>(res);
}

// --- P3.1 Maintenance Tickets ---
export async function fetchMaintenanceTickets(query?: {
  status?: MaintenanceStatus;
  priority?: MaintenancePriority;
  category?: MaintenanceCategory;
  search?: string;
}): Promise<MaintenanceTicket[]> {
  const params = new URLSearchParams();
  if (query?.status) params.set('status', query.status);
  if (query?.priority) params.set('priority', query.priority);
  if (query?.category) params.set('category', query.category);
  if (query?.search) params.set('search', query.search);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/maintenance-tickets${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<MaintenanceTicket[]>(res);
}

export async function createMaintenanceTicket(data: {
  title: string;
  description?: string;
  category?: MaintenanceCategory;
  priority?: MaintenancePriority;
  propertyId?: string;
  spaceId?: string;
  lodgeRoomId?: string;
  dormBedId?: string;
  businessId?: string;
  vendorName?: string;
  vendorPhone?: string;
  estimatedCostPaise?: number;
  markCleanOnResolve?: boolean;
}): Promise<MaintenanceTicket> {
  const res = await apiFetch(`${API_BASE}/api/v1/maintenance-tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<MaintenanceTicket>(res);
}

export async function updateMaintenanceTicket(
  id: string,
  data: {
    status?: MaintenanceStatus;
    priority?: MaintenancePriority;
    vendorName?: string | null;
    vendorPhone?: string | null;
    actualCostPaise?: number;
    markCleanOnResolve?: boolean;
    resolutionNotes?: string | null;
  },
): Promise<MaintenanceTicket> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/maintenance-tickets/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<MaintenanceTicket>(res);
}

export async function postMaintenanceExpense(
  id: string,
  data: {
    financeAccountId: string;
    amountPaise?: number;
    paymentMethod?: 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'CARD' | 'OTHER';
    transactionDate?: string;
    referenceNumber?: string;
    notes?: string;
  },
): Promise<MaintenanceTicket> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/maintenance-tickets/${encodeURIComponent(id)}/post-expense`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<MaintenanceTicket>(res);
}

// --- P3.2 Utility Sub-Metering ---
export async function fetchUtilityMeters(query?: {
  meterType?: UtilityMeterType;
  targetType?: UtilityTargetType;
}): Promise<UtilityMeter[]> {
  const params = new URLSearchParams();
  if (query?.meterType) params.set('meterType', query.meterType);
  if (query?.targetType) params.set('targetType', query.targetType);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/utilities/meters${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<UtilityMeter[]>(res);
}

export async function createUtilityMeter(data: {
  meterCode: string;
  meterType: UtilityMeterType;
  unitLabel?: string;
  targetType: UtilityTargetType;
  spaceId?: string;
  lodgeRoomId?: string;
  dormBedId?: string;
  ratePerUnitPaise: number;
  fixedChargePaise?: number;
  initialReadingMilli?: number;
  notes?: string;
}): Promise<UtilityMeter> {
  const res = await apiFetch(`${API_BASE}/api/v1/utilities/meters`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<UtilityMeter>(res);
}

export async function updateUtilityMeter(
  id: string,
  data: {
    ratePerUnitPaise?: number;
    fixedChargePaise?: number;
    isActive?: boolean;
    notes?: string | null;
  },
): Promise<UtilityMeter> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/utilities/meters/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<UtilityMeter>(res);
}

export async function fetchUtilityReadings(query?: {
  meterId?: string;
  status?: UtilityReadingStatus;
}): Promise<UtilityReading[]> {
  const params = new URLSearchParams();
  if (query?.meterId) params.set('meterId', query.meterId);
  if (query?.status) params.set('status', query.status);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/utilities/readings${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<UtilityReading[]>(res);
}

export async function recordUtilityReading(data: {
  meterId: string;
  periodStart: string;
  periodEnd: string;
  readingDate?: string;
  currentReadingMilli: number;
  notes?: string;
}): Promise<UtilityReading> {
  const res = await apiFetch(`${API_BASE}/api/v1/utilities/readings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<UtilityReading>(res);
}

export async function billUtilityReading(
  id: string,
  data?: {
    leaseId?: string;
    reservationId?: string;
    allocationId?: string;
    dueDate?: string;
  },
): Promise<UtilityReading> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/utilities/readings/${encodeURIComponent(id)}/bill`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data ?? {}),
    },
  );
  return handleResponse<UtilityReading>(res);
}

export async function voidUtilityReading(id: string): Promise<UtilityReading> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/utilities/readings/${encodeURIComponent(id)}/void`,
    { method: 'POST' },
  );
  return handleResponse<UtilityReading>(res);
}

// --- P2.6 Payment Links ---
export async function fetchPaymentSettings(): Promise<OrganizationPaymentSettings> {
  const res = await apiFetch(`${API_BASE}/api/v1/payment-links/settings`, {
    cache: 'no-store',
  });
  return handleResponse<OrganizationPaymentSettings>(res);
}

export async function updatePaymentSettings(data: {
  upiId?: string | null;
  upiPayeeName?: string | null;
  defaultProvider?: PaymentLinkProvider;
  defaultExpiryHours?: number;
}): Promise<OrganizationPaymentSettings> {
  const res = await apiFetch(`${API_BASE}/api/v1/payment-links/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<OrganizationPaymentSettings>(res);
}

export async function fetchPaymentLinks(query?: {
  status?: PaymentLinkStatus;
  targetType?: PaymentLinkTargetType;
}): Promise<PaymentLink[]> {
  const params = new URLSearchParams();
  if (query?.status) params.set('status', query.status);
  if (query?.targetType) params.set('targetType', query.targetType);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/payment-links${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<PaymentLink[]>(res);
}

export async function createPaymentLink(data: {
  targetType: PaymentLinkTargetType;
  targetId: string;
  provider?: PaymentLinkProvider;
  amountPaise?: number;
  title?: string;
  description?: string;
  expiryHours?: number;
}): Promise<CreatePaymentLinkResponse> {
  const res = await apiFetch(`${API_BASE}/api/v1/payment-links`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<CreatePaymentLinkResponse>(res);
}

export async function reconcilePaymentLink(
  id: string,
  data: {
    paymentMethod?: 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'CARD' | 'OTHER';
    referenceNumber?: string;
    financeAccountId?: string;
    paymentDate?: string;
    notes?: string;
  },
): Promise<PaymentLink> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/payment-links/${encodeURIComponent(id)}/reconcile`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<PaymentLink>(res);
}

export async function cancelPaymentLink(id: string): Promise<PaymentLink> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/payment-links/${encodeURIComponent(id)}/cancel`,
    { method: 'POST' },
  );
  return handleResponse<PaymentLink>(res);
}

export async function fetchPublicPaymentLink(
  token: string,
): Promise<PublicPaymentLinkView> {
  const res = await fetchWithCorrelation(
    `${API_BASE}/api/v1/payment-links/public/${encodeURIComponent(token)}`,
    { cache: 'no-store' },
  );
  return handleResponse<PublicPaymentLinkView>(res);
}

// --- P2.7 Self-Service Portal ---
export async function fetchPortalTokens(query?: {
  subjectType?: PortalSubjectType;
  subjectId?: string;
}): Promise<PortalAccessToken[]> {
  const params = new URLSearchParams();
  if (query?.subjectType) params.set('subjectType', query.subjectType);
  if (query?.subjectId) params.set('subjectId', query.subjectId);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/portal/tokens${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<PortalAccessToken[]>(res);
}

export async function issuePortalToken(data: {
  subjectType: PortalSubjectType;
  subjectId: string;
  expiryDays?: number;
  sendEmail?: boolean;
}): Promise<IssuePortalTokenResponse> {
  const res = await apiFetch(`${API_BASE}/api/v1/portal/tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<IssuePortalTokenResponse>(res);
}

export async function revokePortalToken(
  id: string,
): Promise<{ revoked: boolean }> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/portal/tokens/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
  return handleResponse<{ revoked: boolean }>(res);
}

export async function fetchPublicPortal(
  token: string,
): Promise<PublicPortalSummary> {
  const res = await fetchWithCorrelation(
    `${API_BASE}/api/v1/portal/public/${encodeURIComponent(token)}`,
    { cache: 'no-store' },
  );
  return handleResponse<PublicPortalSummary>(res);
}

export async function submitPublicPortalTicket(
  token: string,
  data: {
    title: string;
    description?: string;
    category?: MaintenanceCategory;
    priority?: MaintenancePriority;
  },
): Promise<MaintenanceTicket> {
  const res = await fetchWithCorrelation(
    `${API_BASE}/api/v1/portal/public/${encodeURIComponent(token)}/tickets`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<MaintenanceTicket>(res);
}

// --- P3.3 Owner Digests ---
export async function fetchDigestSettings(): Promise<OwnerDigestSettings> {
  const res = await apiFetch(`${API_BASE}/api/v1/digests/settings`, {
    cache: 'no-store',
  });
  return handleResponse<OwnerDigestSettings>(res);
}

export async function updateDigestSettings(data: {
  enabled?: boolean;
  frequency?: OwnerDigestFrequency;
  dayOfWeek?: number;
  dayOfMonth?: number;
  sendHourLocal?: number;
  recipientEmails?: string[];
  includePosRevenue?: boolean;
  includeMaintenance?: boolean;
  includeExpenses?: boolean;
}): Promise<OwnerDigestSettings> {
  const res = await apiFetch(`${API_BASE}/api/v1/digests/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<OwnerDigestSettings>(res);
}

export async function fetchDigestPreview(query?: {
  periodStart?: string;
  periodEnd?: string;
}): Promise<OwnerDigestSummary> {
  const params = new URLSearchParams();
  if (query?.periodStart) params.set('periodStart', query.periodStart);
  if (query?.periodEnd) params.set('periodEnd', query.periodEnd);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`${API_BASE}/api/v1/digests/preview${qs}`, {
    cache: 'no-store',
  });
  return handleResponse<OwnerDigestSummary>(res);
}

export async function fetchDigestLogs(): Promise<OwnerDigestLog[]> {
  const res = await apiFetch(`${API_BASE}/api/v1/digests/logs`, {
    cache: 'no-store',
  });
  return handleResponse<OwnerDigestLog[]>(res);
}

export async function sendDigestNow(data?: {
  periodStart?: string;
  periodEnd?: string;
}): Promise<OwnerDigestLog> {
  const res = await apiFetch(`${API_BASE}/api/v1/digests/send-now`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data ?? {}),
  });
  return handleResponse<OwnerDigestLog>(res);
}

// --- Configurable POS Counter Settings ---
export async function fetchPosCounterSettings(
  businessId: string,
): Promise<PosCounterSettings> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${encodeURIComponent(businessId)}/settings/counter`,
    { cache: 'no-store' },
  );
  return handleResponse<PosCounterSettings>(res);
}

export async function updatePosCounterSettings(
  businessId: string,
  data: {
    invoicePrefix?: string | null;
    invoiceFormat?: string | null;
    invoicePadding?: number;
    hotkeys?: Partial<PosCounterHotkeys>;
  },
): Promise<PosCounterSettings> {
  const res = await apiFetch(
    `${API_BASE}/api/v1/pos/${encodeURIComponent(businessId)}/settings/counter`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<PosCounterSettings>(res);
}

// --- Universal Command Palette Search ---
export async function fetchUniversalSearch(
  query: string,
  limit = 5,
): Promise<UniversalSearchResponse> {
  const params = new URLSearchParams({
    q: query,
    limit: String(limit),
  });
  const res = await apiFetch(`${API_BASE}/api/v1/search?${params.toString()}`, {
    cache: 'no-store',
  });
  return handleResponse<UniversalSearchResponse>(res);
}
