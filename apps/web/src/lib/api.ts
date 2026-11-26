import {
  Business,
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
  return res.json();
}

export async function fetchBusinesses(): Promise<Business[]> {
  const res = await fetch(`${API_BASE}/businesses`, { cache: 'no-store' });
  return handleResponse<Business[]>(res);
}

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
