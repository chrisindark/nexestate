import { publicEnv } from './env';

const rawPosUrl =
  publicEnv.NEXT_PUBLIC_POS_URL?.trim() ||
  (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3001');

const rawPmsUrl =
  process.env.NEXT_PUBLIC_PMS_URL?.trim() ||
  (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3002');

export const POS_APP_URL = rawPosUrl.replace(/\/+$/, '');
export const PMS_APP_URL = rawPmsUrl.replace(/\/+$/, '');

export function getPosUrl(path = '/pos'): string | null {
  if (!POS_APP_URL) return null;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${POS_APP_URL}${normalized}`;
}

export function getPmsUrl(path = '/stays'): string | null {
  if (!PMS_APP_URL) return null;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${PMS_APP_URL}${normalized}`;
}
