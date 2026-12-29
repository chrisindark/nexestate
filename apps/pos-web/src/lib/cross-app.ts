import { publicEnv } from './env';

const rawPropertyUrl =
  publicEnv.NEXT_PUBLIC_PROPERTY_URL?.trim() ||
  (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3000');

export const PROPERTY_APP_URL = rawPropertyUrl.replace(/\/+$/, '');

export function getPropertyUrl(path = '/dashboard'): string | null {
  if (!PROPERTY_APP_URL) return null;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${PROPERTY_APP_URL}${normalized}`;
}
