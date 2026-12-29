import { publicEnv } from './env';

const rawPosUrl =
  publicEnv.NEXT_PUBLIC_POS_URL?.trim() ||
  (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3001');

export const POS_APP_URL = rawPosUrl.replace(/\/+$/, '');

export function getPosUrl(path = '/pos'): string | null {
  if (!POS_APP_URL) return null;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${POS_APP_URL}${normalized}`;
}
