import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { getRequestContext } from '../common/request-context.js';
import { DatabaseService } from '../database/database.service.js';
import type {
  FunnelEventName,
  RecordFunnelMilestoneOptions,
} from './funnel.types.js';

const INSERT_FUNNEL_SQL = `
  INSERT INTO public.activation_funnel_events (
    id, organization_id, event_name, actor_user_id, metadata
  )
  VALUES ($1, $2, $3, $4, $5::jsonb)
  ON CONFLICT (organization_id, event_name) DO NOTHING;`;

/**
 * Privacy-light, idempotent activation milestone recorder (P1.8).
 *
 * Each (organization_id, event_name) is recorded at most once via
 * ON CONFLICT DO NOTHING. Never throws so milestone logging cannot
 * disrupt customer operations.
 */
@Injectable()
export class FunnelService {
  private readonly logger = new Logger(FunnelService.name);

  constructor(private readonly db: DatabaseService) {}

  async recordMilestone(
    organizationId: string | null | undefined,
    eventName: FunnelEventName,
    options: RecordFunnelMilestoneOptions = {},
  ): Promise<void> {
    const orgId = organizationId?.trim().slice(0, 36);
    if (!orgId) return;

    const ctx = getRequestContext();
    const actorUserId =
      (options.actorUserId !== undefined
        ? options.actorUserId
        : ctx?.userId
      )?.slice(0, 255) ?? null;
    const metadataJson = JSON.stringify(options.metadata ?? {});
    const params = [randomUUID(), orgId, eventName, actorUserId, metadataJson];

    try {
      if (options.platformAdmin) {
        await this.db.userContextQuery(
          { platformAdmin: true, organizationId: orgId },
          INSERT_FUNNEL_SQL,
          params,
        );
        return;
      }
      await this.db.tenantQuery(orgId, INSERT_FUNNEL_SQL, params);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to record funnel milestone ${eventName} (org=${orgId}): ${message}`,
      );
    }
  }
}
