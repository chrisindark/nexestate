/** Cross-app URLs for linking between PMS (:3002), Property (:3000), and POS (:3001). */

const isProduction = process.env.NODE_ENV === 'production';
const trimSlash = (value: string) => value.replace(/\/+$/, '');
const local = (value: string | undefined, fallback: string) =>
  value?.trim() || (isProduction ? '' : fallback);

export const PROPERTY_APP_URL = trimSlash(local(process.env.NEXT_PUBLIC_PROPERTY_URL, 'http://localhost:3000'));
export const POS_APP_URL = trimSlash(local(process.env.NEXT_PUBLIC_POS_URL, 'http://localhost:3001'));
export const PMS_APP_URL = trimSlash(local(process.env.NEXT_PUBLIC_PMS_URL, 'http://localhost:3002'));

const appUrl = (base: string, path: string) =>
  base ? `${base}${path.startsWith('/') ? path : `/${path}`}` : null;

export const getPropertyUrl = (path = '/dashboard') => appUrl(PROPERTY_APP_URL, path);
export const getPosUrl = (path = '/pos') => appUrl(POS_APP_URL, path);
export const getPmsUrl = (path = '/stays') => appUrl(PMS_APP_URL, path);
