export const CACHE_TTL_SECONDS = {
  THIRTY_SECONDS: 30,
  ONE_MINUTE: 60,
  FIVE_MINUTES: 300,
  ONE_HOUR: 3600,
} as const;

export const CACHE_NAMESPACES = {
  DASHBOARD: 'dashboard',
  PROPERTIES: 'properties',
  FEATURE_FLAGS: 'feature-flags',
  BUSINESSES: 'businesses',
  SPACES: 'spaces',
  TENANTS: 'tenants',
  LEASES: 'leases',
  MEMBERS: 'members',
  BUILDINGS: 'buildings',
  FLOORS: 'floors',
  INVENTORY: 'inventory',
  POS: 'pos',
  RENT: 'rent',
  FINANCE: 'finance',
  LODGE: 'lodge',
  DORMITORY: 'dormitory',
} as const;

export type CacheNamespace =
  (typeof CACHE_NAMESPACES)[keyof typeof CACHE_NAMESPACES];
