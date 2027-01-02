import type {
  AccessLevel,
  AppModuleKey,
  InviteRoleTemplate,
  MemberRole,
  MemberScope,
  OnboardingPreset,
} from '@nexestate/types';
import type { UserProfile } from '@nexestate/api-client';

const ACCESS_RANK: Record<AccessLevel, number> = {
  read: 1,
  operate: 2,
  manage: 3,
};

export interface AccessTarget {
  businessId?: string | null;
  propertyId?: string | null;
}

export function isOwnerProfile(profile: UserProfile | null | undefined): boolean {
  return !profile?.role || profile.role === 'owner';
}

export function isModuleEnabled(
  profile: UserProfile | null | undefined,
  module: AppModuleKey,
): boolean {
  if (!profile) return true;
  if (!Array.isArray(profile.enabledModules) || profile.enabledModules.length === 0) {
    return true;
  }
  return profile.enabledModules.includes(module);
}

export function hasModuleAccess(
  profile: UserProfile | null | undefined,
  module: AppModuleKey,
  requiredLevel: AccessLevel = 'read',
  target?: AccessTarget,
): boolean {
  if (!profile) return true;
  if (!isModuleEnabled(profile, module)) return false;
  if (!profile.role || profile.role === 'owner') return true;

  const scopes: MemberScope[] = profile.scopes ?? [];
  const needed = ACCESS_RANK[requiredLevel];

  return scopes.some((s) => {
    if (s.module !== module) return false;
    if (ACCESS_RANK[s.accessLevel] < needed) return false;
    if (s.scopeType === 'organization') return true;

    if (!target || (!target.businessId && !target.propertyId)) {
      return true;
    }
    if (s.scopeType === 'business' && target.businessId) {
      return s.scopeId === target.businessId;
    }
    if (s.scopeType === 'property' && target.propertyId) {
      return s.scopeId === target.propertyId;
    }
    return false;
  });
}

export function canViewBusinessesNav(profile: UserProfile | null | undefined): boolean {
  if (!profile) return true;
  const consumerModules: AppModuleKey[] = [
    'businesses',
    'pos',
    'lodge',
    'dormitory',
    'hotel',
    'finance',
  ];
  return consumerModules.some((m) => isModuleEnabled(profile, m));
}

export function hasBusinessManageAccess(
  profile: UserProfile | null | undefined,
  businessId?: string,
): boolean {
  if (!profile) return true;
  // Manage list is deliberately narrower than canViewBusinessesNav's read
  // list: `finance` is read-only for the business registry. Mirrors the
  // API's BUSINESS_MANAGE_MODULES in access-control.util.ts.
  const manageModules: AppModuleKey[] = [
    'businesses',
    'pos',
    'lodge',
    'dormitory',
    'hotel',
  ];
  const enabled = manageModules.filter((m) => isModuleEnabled(profile, m));
  if (enabled.length === 0) return false;
  if (!profile.role || profile.role === 'owner') return true;
  if (businessId) {
    return enabled.some((m) => hasModuleAccess(profile, m, 'manage', { businessId }));
  }
  return enabled.some((m) =>
    (profile.scopes ?? []).some(
      (s) => s.module === m && s.scopeType === 'organization' && s.accessLevel === 'manage',
    ),
  );
}

export function getAllowedScopeIds(
  profile: UserProfile | null | undefined,
  module: AppModuleKey,
  scopeType: 'business' | 'property',
  minLevel: AccessLevel = 'read',
): 'all' | string[] {
  if (!profile?.role || profile.role === 'owner') {
    return 'all';
  }
  const needed = ACCESS_RANK[minLevel];
  const matching = (profile.scopes ?? []).filter(
    (s) => s.module === module && ACCESS_RANK[s.accessLevel] >= needed,
  );
  if (matching.some((s) => s.scopeType === 'organization')) {
    return 'all';
  }
  return Array.from(
    new Set(
      matching
        .filter((s) => s.scopeType === scopeType && typeof s.scopeId === 'string')
        .map((s) => s.scopeId as string),
    ),
  );
}

export function canInviteTeamMembers(profile: UserProfile | null | undefined): boolean {
  if (!profile?.role) return true;
  return profile.role === 'owner' || profile.role === 'partner';
}

/** Modules whose home is the cross-module dashboard rather than a standalone app. */
const DASHBOARD_MODULES: AppModuleKey[] = [
  'properties',
  'tenancy',
  'finance',
  'businesses',
  'lodge',
  'dormitory',
  'hotel',
];

const SINGLE_MODULE_ROUTES: Partial<Record<AppModuleKey, string>> = {
  properties: '/properties',
  tenancy: '/tenants',
  businesses: '/businesses',
  finance: '/finance',
  pos: '/pos',
  lodge: '/lodge',
  dormitory: '/dormitory',
  hotel: '/hotel',
};

const MODULE_ROUTES: Array<{ prefix: string; module: AppModuleKey }> = [
  { prefix: '/pos', module: 'pos' },
  { prefix: '/properties', module: 'properties' },
  { prefix: '/tenants', module: 'tenancy' },
  { prefix: '/leases', module: 'tenancy' },
  { prefix: '/rent', module: 'tenancy' },
  { prefix: '/finance', module: 'finance' },
  { prefix: '/lodge', module: 'lodge' },
  { prefix: '/dormitory', module: 'dormitory' },
  { prefix: '/hotel', module: 'hotel' },
];

/**
 * UX-only module check for navigation and route redirects. The API's
 * ModuleAccessGuard remains the authoritative enforcement boundary.
 */
export function isRouteEnabled(
  profile: UserProfile | null | undefined,
  pathname: string,
): boolean {
  if (!profile) return true;
  if (pathname.startsWith('/admin')) return true;
  if (pathname === '/help' || pathname.startsWith('/settings')) return true;

  if (pathname === '/import' || pathname.startsWith('/import/')) {
    return (
      hasModuleAccess(profile, 'properties', 'manage') ||
      hasModuleAccess(profile, 'tenancy', 'manage') ||
      hasModuleAccess(profile, 'pos', 'manage')
    );
  }

  if (pathname === '/vault' || pathname.startsWith('/vault/')) {
    // Document Vault spans modules and lists are filtered server-side by
    // entity type; the API (per-type permissions in DocumentsService) is
    // the enforcement boundary. Any authenticated member may open it.
    return true;
  }

  if (pathname === '/dashboard') {
    // Keep the wizard reachable until onboarding is finished.
    if (!profile.onboardingCompleted) return true;
    return DASHBOARD_MODULES.some((module) => isModuleEnabled(profile, module));
  }

  if (pathname === '/businesses' || pathname.startsWith('/businesses/')) {
    return canViewBusinessesNav(profile);
  }

  const match = MODULE_ROUTES.find(
    ({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (!match) return true;
  return hasModuleAccess(profile, match.module, 'read');
}

export function getDefaultLandingRoute(profile: UserProfile | null | undefined): string {
  if (!profile || !profile.onboardingCompleted) return '/dashboard';

  const modules = profile.enabledModules ?? [];
  if (modules.length === 1 && SINGLE_MODULE_ROUTES[modules[0]]) {
    return SINGLE_MODULE_ROUTES[modules[0]] as string;
  }

  if (DASHBOARD_MODULES.some((module) => isModuleEnabled(profile, module))) {
    return '/dashboard';
  }

  // A custom workspace with no dashboard modules still needs a valid home.
  const fallback = [...DASHBOARD_MODULES, 'pos' as AppModuleKey].find((module) =>
    isModuleEnabled(profile, module),
  );
  return fallback ? (SINGLE_MODULE_ROUTES[fallback] as string) : '/dashboard';
}

export const MODULE_CATALOG: Array<{
  key: AppModuleKey;
  label: string;
  description: string;
  dependsOn?: AppModuleKey[];
}> = [
  {
    key: 'pos',
    label: 'Retail & Cafe POS',
    description: 'Standalone billing counter, inventory, barcode lookup, and shop expenses.',
  },
  {
    key: 'lodge',
    label: 'Lodge & Guesthouse',
    description: 'Rooms, reservations, check-in/out, guest folios, and receipts (standalone or space-linked).',
  },
  {
    key: 'dormitory',
    label: 'Dormitory & Hostel',
    description: 'Beds, resident allocations, bed transfers, monthly/daily fees, and deposits.',
  },
  {
    key: 'hotel',
    label: 'Hotel PMS',
    description: 'Hotel rooms, room types, reservations, front desk, folios, and housekeeping (standalone or space-linked).',
  },
  {
    key: 'properties',
    label: 'Properties & Spaces',
    description: 'Buildings, floors, physical units/shops, and space assignments.',
  },
  {
    key: 'tenancy',
    label: 'Tenants, Leases & Rent',
    description: 'Rental agreements, rent schedules, arrears, and tenant payments (uses Properties).',
    dependsOn: ['properties'],
  },
  {
    key: 'businesses',
    label: 'Businesses Registry',
    description: 'Manage multiple shops, cafes, or business entities in one portfolio.',
  },
  {
    key: 'finance',
    label: 'Finance & Cashflow',
    description: 'Unified accounts, categories, income/expense ledger, CSV export, and reconciliation.',
  },
];

export const ONBOARDING_PRESETS: Array<{
  preset: OnboardingPreset;
  title: string;
  subtitle: string;
  modules: AppModuleKey[];
  needsBusinessName: boolean;
}> = [
  {
    preset: 'pos_only',
    title: 'Shop / Cafe POS Only',
    subtitle: 'Just billing, stock, and daily expenses — zero property setup.',
    modules: ['pos'],
    needsBusinessName: true,
  },
  {
    preset: 'rentals',
    title: 'Properties & Rentals',
    subtitle: 'Buildings, units, tenants, leases, rent tracking, and finance.',
    modules: ['properties', 'tenancy', 'finance'],
    needsBusinessName: false,
  },
  {
    preset: 'lodge',
    title: 'Lodge / Guesthouse',
    subtitle: 'Standalone rooms, reservations, check-ins, and guest folios.',
    modules: ['lodge', 'finance'],
    needsBusinessName: true,
  },
  {
    preset: 'dormitory',
    title: 'Dormitory / Hostel',
    subtitle: 'Standalone beds, resident allocations, fee dues, and deposits.',
    modules: ['dormitory', 'finance'],
    needsBusinessName: true,
  },
  {
    preset: 'hotel',
    title: 'Hotel / Guesthouse PMS',
    subtitle: 'Standalone hotel rooms, reservations, front desk, folios, and night audit.',
    modules: ['hotel', 'finance'],
    needsBusinessName: true,
  },
  {
    preset: 'full',
    title: 'Full Multi-Entity Portfolio',
    subtitle: 'Everything enabled: properties, shops, POS, lodge, dorms, and finance.',
    modules: ['properties', 'businesses', 'tenancy', 'pos', 'lodge', 'dormitory', 'hotel', 'finance'],
    needsBusinessName: false,
  },
];

export const ROLE_LABELS: Record<MemberRole, string> = {
  owner: 'Owner',
  partner: 'Partner (Co-owner)',
  manager: 'Manager',
  accountant: 'Accountant',
  staff: 'Staff',
};

export const INVITE_TEMPLATE_META: Array<{
  template: InviteRoleTemplate;
  label: string;
  description: string;
  defaultRole: MemberRole;
  scopeKind: 'none' | 'business' | 'property' | 'either_or_org' | 'custom';
}> = [
  {
    template: 'co_owner',
    label: 'Workspace Co-Owner',
    description: 'Full control across the whole organization (can manage modules, members, and finance).',
    defaultRole: 'owner',
    scopeKind: 'none',
  },
  {
    template: 'business_partner',
    label: 'Entity Partner (Co-Owner)',
    description: 'Co-owns selected business(es) or property(ies), sees their Finance, and can invite staff for them.',
    defaultRole: 'partner',
    scopeKind: 'either_or_org',
  },
  {
    template: 'pos_cashier',
    label: 'POS Cashier / Counter Staff',
    description: 'Operate checkout, stock adjustments, and daily expenses only in selected shop(s).',
    defaultRole: 'staff',
    scopeKind: 'business',
  },
  {
    template: 'lodge_desk',
    label: 'Lodge Front Desk',
    description: 'Manage reservations, check-ins, check-outs, and guest payments for selected lodge(s).',
    defaultRole: 'staff',
    scopeKind: 'either_or_org',
  },
  {
    template: 'dorm_desk',
    label: 'Dormitory Warden / Desk',
    description: 'Manage resident allocations, check-ins, and fee receipts for selected dorm(s).',
    defaultRole: 'staff',
    scopeKind: 'either_or_org',
  },
  {
    template: 'hotel_front_desk',
    label: 'Hotel Front Desk',
    description: 'Manage reservations, check-ins, check-outs and guest folio payments for selected hotel(s).',
    defaultRole: 'staff',
    scopeKind: 'either_or_org',
  },
  {
    template: 'hotel_housekeeping',
    label: 'Hotel Housekeeping',
    description: 'Update room housekeeping status and view arrivals/departures for selected hotel(s).',
    defaultRole: 'staff',
    scopeKind: 'either_or_org',
  },
  {
    template: 'hotel_night_auditor',
    label: 'Hotel Night Auditor',
    description: 'Run night audit and view finance summaries for selected hotel(s).',
    defaultRole: 'staff',
    scopeKind: 'either_or_org',
  },
  {
    template: 'rental_manager',
    label: 'Rental Property Manager',
    description: 'Manage properties, tenants, leases, and rent ledger for selected property(ies).',
    defaultRole: 'manager',
    scopeKind: 'property',
  },
  {
    template: 'accountant',
    label: 'Accountant (Read/Export Finance)',
    description: 'Organization-wide Finance summary, ledger export, and reconciliation view.',
    defaultRole: 'accountant',
    scopeKind: 'none',
  },
  {
    template: 'custom',
    label: 'Custom Role & Permissions',
    description: 'Pick exact modules, entity scopes, and read / operate / manage permissions.',
    defaultRole: 'staff',
    scopeKind: 'custom',
  },
];

/** Route gating for the standalone POS app (`apps/pos-web`). */
export function isPosRouteEnabled(
  profile: UserProfile | null | undefined,
  pathname: string,
): boolean {
  if (!profile) return true;
  if (pathname === '/settings' || pathname.startsWith('/settings/')) return true;
  if (pathname === '/import' || pathname.startsWith('/import/')) {
    return hasModuleAccess(profile, 'pos', 'manage');
  }
  if (pathname === '/shops' || pathname.startsWith('/shops/')) {
    return ['pos', 'businesses', 'lodge', 'dormitory', 'hotel', 'finance'].some(
      (m) => isModuleEnabled(profile, m as AppModuleKey),
    );
  }
  return hasModuleAccess(profile, 'pos', 'read');
}

const PMS_MODULES: AppModuleKey[] = ['hotel', 'lodge', 'dormitory'];

/** Route gating for the standalone Hospitality PMS app (`apps/pms-web`). */
export function isPmsRouteEnabled(
  profile: UserProfile | null | undefined,
  pathname: string,
): boolean {
  if (!profile) return true;
  if (pathname === '/settings' || pathname.startsWith('/settings/')) return true;
  if (pathname === '/import' || pathname.startsWith('/import/')) {
    return PMS_MODULES.some((m) => hasModuleAccess(profile, m, 'manage'));
  }
  if (pathname === '/stays' || pathname.startsWith('/stays/')) {
    return ['hotel', 'lodge', 'dormitory', 'businesses', 'finance'].some((m) =>
      isModuleEnabled(profile, m as AppModuleKey),
    );
  }
  const match = MODULE_ROUTES.find(
    ({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (match && PMS_MODULES.includes(match.module)) {
    return hasModuleAccess(profile, match.module, 'read');
  }
  return PMS_MODULES.some((m) => hasModuleAccess(profile, m, 'read'));
}
