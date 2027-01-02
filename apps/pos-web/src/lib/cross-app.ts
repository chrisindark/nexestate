import { publicEnv } from './env';

const rawPropertyUrl =
  publicEnv.NEXT_PUBLIC_PROPERTY_URL?.trim() ||
  (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3000');

const rawPmsUrl =
  process.env.NEXT_PUBLIC_PMS_URL?.trim() ||
  (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3002');

export const PROPERTY_APP_URL = rawPropertyUrl.replace(/\/+$/, '');
export const PMS_APP_URL = rawPmsUrl.replace(/\/+$/, '');

export function getPropertyUrl(path = '/dashboard'): string | null {
  if (!PROPERTY_APP_URL) return null;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${PROPERTY_APP_URL}${normalized}`;
}

export function getPmsUrl(path = '/stays'): string | null {
  if (!PMS_APP_URL) return null;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${PMS_APP_URL}${normalized}`;
}
