import {
  Property,
  Building,
  Floor,
  Space,
  SpaceType,
  SpaceStatus,
  Business,
  BusinessType,
  DashboardSummary,
  Product,
  SalesOrder,
  PrintableReceipt,
  ShopExpense,
  DayEndReconciliation,
  PaymentMethod,
  ExpenseCategory,
} from '../types';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    const message = errorBody.message || `Request failed with status ${res.status}`;
    throw new Error(Array.isArray(message) ? message.join(', ') : message);
  }
  if (res.status === 204) {
    return {} as T;
  }
  return res.json();
}

// --- Dashboard API ---
export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const res = await fetch(`${API_BASE}/dashboard/summary`, { cache: 'no-store' });
  return handleResponse<DashboardSummary>(res);
}

// --- Properties API ---
export async function fetchProperties(): Promise<Property[]> {
  const res = await fetch(`${API_BASE}/properties`, { cache: 'no-store' });
  return handleResponse<Property[]>(res);
}

export async function fetchProperty(id: string): Promise<Property> {
  const res = await fetch(`${API_BASE}/properties/${id}`, { cache: 'no-store' });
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
  const res = await fetch(`${API_BASE}/properties`, {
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
  const res = await fetch(`${API_BASE}/properties/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Property>(res);
}

export async function deleteProperty(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/properties/${id}`, { method: 'DELETE' });
  return handleResponse<void>(res);
}

// --- Buildings API ---
export async function fetchBuildings(propertyId: string): Promise<Building[]> {
  const res = await fetch(`${API_BASE}/properties/${propertyId}/buildings`, { cache: 'no-store' });
  return handleResponse<Building[]>(res);
}

export async function createBuilding(
  propertyId: string,
  data: { name: string; status?: 'active' | 'maintenance' | 'inactive' },
): Promise<Building> {
  const res = await fetch(`${API_BASE}/properties/${propertyId}/buildings`, {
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
  const res = await fetch(`${API_BASE}/buildings/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Building>(res);
}

export async function deleteBuilding(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/buildings/${id}`, { method: 'DELETE' });
  return handleResponse<void>(res);
}

// --- Floors API ---
export async function fetchFloors(buildingId: string): Promise<Floor[]> {
  const res = await fetch(`${API_BASE}/buildings/${buildingId}/floors`, { cache: 'no-store' });
  return handleResponse<Floor[]>(res);
}

export async function createFloor(
  buildingId: string,
  data: { floorNumber: number; name: string; sortOrder?: number },
): Promise<Floor> {
  const res = await fetch(`${API_BASE}/buildings/${buildingId}/floors`, {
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
  const res = await fetch(`${API_BASE}/floors/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Floor>(res);
}

export async function deleteFloor(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/floors/${id}`, { method: 'DELETE' });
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

  const url = `${API_BASE}/spaces?${params.toString()}`;
  const res = await fetch(url, { cache: 'no-store' });
  return handleResponse<Space[]>(res);
}

export async function fetchSpacesByFloor(floorId: string): Promise<Space[]> {
  const res = await fetch(`${API_BASE}/floors/${floorId}/spaces`, { cache: 'no-store' });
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
  const res = await fetch(`${API_BASE}/floors/${floorId}/spaces`, {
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
  const res = await fetch(`${API_BASE}/spaces/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Space>(res);
}

export async function deleteSpace(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/spaces/${id}`, { method: 'DELETE' });
  return handleResponse<void>(res);
}

// --- Businesses & Space Assignments API ---
export async function fetchBusinesses(): Promise<Business[]> {
  const res = await fetch(`${API_BASE}/businesses`, { cache: 'no-store' });
  return handleResponse<Business[]>(res);
}

export async function fetchBusiness(id: string): Promise<Business> {
  const res = await fetch(`${API_BASE}/businesses/${id}`, { cache: 'no-store' });
  return handleResponse<Business>(res);
}

export async function createBusiness(data: {
  name: string;
  businessType: BusinessType;
  contactName?: string;
  contactPhone?: string;
  status?: 'active' | 'inactive';
}): Promise<Business> {
  const res = await fetch(`${API_BASE}/businesses`, {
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
    status: 'active' | 'inactive';
  }>,
): Promise<Business> {
  const res = await fetch(`${API_BASE}/businesses/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Business>(res);
}

export async function deleteBusiness(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/businesses/${id}`, { method: 'DELETE' });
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
  const res = await fetch(`${API_BASE}/businesses/${businessId}/assignments`, {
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
  const res = await fetch(`${API_BASE}/businesses/${businessId}/assignments/${assignmentId}/terminate`, {
    method: 'POST',
  });
  return handleResponse<Business>(res);
}

// --- Legacy POS & Inventory API functions (retained for shop view) ---
export async function fetchProducts(
  businessId: string,
  query?: { search?: string; category?: string; barcode?: string },
): Promise<Product[]> {
  const params = new URLSearchParams();
  if (query?.search) params.append('search', query.search);
  if (query?.category) params.append('category', query.category);
  if (query?.barcode) params.append('barcode', query.barcode);

  const url = `${API_BASE}/inventory/${businessId}/products?${params.toString()}`;
  const res = await fetch(url, { cache: 'no-store' });
  return handleResponse<Product[]>(res);
}

export async function fetchProductByBarcode(businessId: string, barcode: string): Promise<Product> {
  const res = await fetch(`${API_BASE}/inventory/${businessId}/barcode/${encodeURIComponent(barcode)}`, {
    cache: 'no-store',
  });
  return handleResponse<Product>(res);
}

export async function fetchLowStockProducts(businessId: string): Promise<Product[]> {
  const res = await fetch(`${API_BASE}/inventory/${businessId}/low-stock`, { cache: 'no-store' });
  return handleResponse<Product[]>(res);
}

export async function createProduct(
  businessId: string,
  data: {
    name: string;
    sku: string;
    barcode?: string;
    category: string;
    costPricePaise: number;
    sellingPricePaise: number;
    currentStock: number;
    lowStockThreshold?: number;
    unit: string;
  },
): Promise<Product> {
  const res = await fetch(`${API_BASE}/inventory/${businessId}/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<Product>(res);
}

export async function adjustStock(
  businessId: string,
  data: {
    productId: string;
    quantityDelta: number;
    type: 'STOCK_IN' | 'STOCK_OUT' | 'DAMAGE' | 'ADJUSTMENT';
    notes?: string;
  },
): Promise<{ product: Product }> {
  const res = await fetch(`${API_BASE}/inventory/${businessId}/adjust-stock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<{ product: Product }>(res);
}

export async function checkoutOrder(
  businessId: string,
  data: {
    paymentMethod: PaymentMethod;
    cashTenderedPaise?: number;
    customerNotes?: string;
    items: Array<{ productId: string; quantity: number }>;
  },
): Promise<SalesOrder> {
  const res = await fetch(`${API_BASE}/pos/${businessId}/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<SalesOrder>(res);
}

export async function fetchReceipt(orderId: string): Promise<PrintableReceipt> {
  const res = await fetch(`${API_BASE}/pos/order/${orderId}/receipt`, { cache: 'no-store' });
  return handleResponse<PrintableReceipt>(res);
}

export async function fetchExpenses(businessId: string, date?: string): Promise<ShopExpense[]> {
  const url = date
    ? `${API_BASE}/expenses/${businessId}?date=${encodeURIComponent(date)}`
    : `${API_BASE}/expenses/${businessId}`;
  const res = await fetch(url, { cache: 'no-store' });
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
  const res = await fetch(`${API_BASE}/expenses/${businessId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return handleResponse<ShopExpense>(res);
}

export async function fetchDayEndReconciliation(
  businessId: string,
  date?: string,
): Promise<DayEndReconciliation> {
  const url = date
    ? `${API_BASE}/expenses/${businessId}/reconciliation?date=${encodeURIComponent(date)}`
    : `${API_BASE}/expenses/${businessId}/reconciliation`;
  const res = await fetch(url, { cache: 'no-store' });
  return handleResponse<DayEndReconciliation>(res);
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
