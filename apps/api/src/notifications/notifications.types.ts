// Runtime consts come from the API-local mirror in common/types.ts:
// @nexestate/types exports raw TS source, which cannot be resolved from
// the Vercel function bundle (dist/** only). Type-only re-exports below
// are erased at compile time and stay safe.
export {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_RECIPIENT_TYPES,
  NOTIFICATION_STATUSES,
  NOTIFICATION_TRIGGER_TYPES,
} from '../common/types.js';
export type {
  NotificationChannel,
  NotificationLogEntry,
  NotificationRecipientType,
  NotificationSettings,
  NotificationSweepResult,
  NotificationStatus,
  NotificationTriggerType,
  SendNotificationInput,
  SendNotificationResult,
} from '@nexestate/types';
