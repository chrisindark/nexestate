export const DEMO_MODES = ['full', 'property', 'pos'] as const;
export type DemoMode = (typeof DEMO_MODES)[number];

export interface DemoCounts {
  properties: number;
  spaces: number;
  businesses: number;
  products: number;
  otcItems: number;
  tenants: number;
  leases: number;
  rentCharges: number;
  lodgeRooms: number;
  dormBeds: number;
}

export interface OnboardingChecklistStatus {
  hasProperty: boolean;
  hasSpace: boolean;
  hasBusiness: boolean;
  hasTenantOrLease: boolean;
  hasRentPayment: boolean;
  hasPosProduct: boolean;
  hasPosCheckout: boolean;
}

export interface DemoStatus {
  demoSeeded: boolean;
  demoSeededAt: string | null;
  demoMode: DemoMode | null;
  counts: DemoCounts;
  checklist: OnboardingChecklistStatus;
}

export interface DemoSeedResult extends DemoStatus {
  seededNow: boolean;
}

export interface DemoResetResult extends DemoStatus {
  removedCount: number;
  archivedCount: number;
  /** Tracked sample records that could neither be removed nor archived. */
  residualCount: number;
}
