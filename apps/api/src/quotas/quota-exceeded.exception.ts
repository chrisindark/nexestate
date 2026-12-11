import { ForbiddenException } from '@nestjs/common';
import {
  RESOURCE_LABELS,
  type OrgPlan,
  type QuotaResource,
} from './quota.constants.js';

export interface QuotaExceededDetails {
  /** Stable machine-readable error code clients can branch on. */
  code: 'QUOTA_EXCEEDED';
  message: string;
  resource: QuotaResource;
  limit: number;
  used: number;
  plan: OrgPlan;
}

/**
 * Thrown when a create would exceed the organization's plan quota.
 * HttpExceptionFilter spreads this object response into the error body,
 * so clients receive { code, resource, limit, used, plan } verbatim.
 */
export class QuotaExceededException extends ForbiddenException {
  readonly details: QuotaExceededDetails;

  constructor(details: {
    resource: QuotaResource;
    limit: number;
    used: number;
    plan: OrgPlan;
  }) {
    const message =
      `Quota exceeded for ${RESOURCE_LABELS[details.resource]}: ` +
      `${details.used}/${details.limit} already used on the ${details.plan} plan.`;
    super({ code: 'QUOTA_EXCEEDED', message, ...details });
    this.details = { code: 'QUOTA_EXCEEDED', message, ...details };
  }
}
