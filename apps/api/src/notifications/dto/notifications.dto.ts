import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  PaginationQueryDto,
  TrimOptionalString,
} from '../../common/dto/query.dto.js';
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_STATUSES,
  NOTIFICATION_TRIGGER_TYPES,
  type NotificationChannel,
  type NotificationStatus,
  type NotificationTriggerType,
} from '../notifications.types.js';

export class UpdateNotificationSettingsDto {
  @IsOptional()
  @IsBoolean()
  emailEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  whatsappLinksEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  rentDueReminderEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  rentDueDaysBefore?: number;

  @IsOptional()
  @IsBoolean()
  rentOverdueReminderEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  rentReceiptEmailEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  leaseExpiryAlertEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(90)
  leaseExpiryDaysBefore?: number;

  @IsOptional()
  @IsBoolean()
  lodgeConfirmationEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  lodgeCheckoutReminderEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  lodgeCheckoutDaysBefore?: number;

  @IsOptional()
  @IsBoolean()
  dormFeeReminderEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  dormStayEndReminderEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  dormStayEndDaysBefore?: number;

  @IsOptional()
  @IsBoolean()
  creditReminderEnabled?: boolean;
}

export class ListNotificationLogsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsIn(NOTIFICATION_TRIGGER_TYPES)
  triggerType?: NotificationTriggerType;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(NOTIFICATION_CHANNELS)
  channel?: NotificationChannel;

  @IsOptional()
  @TrimOptionalString()
  @IsIn(NOTIFICATION_STATUSES)
  status?: NotificationStatus;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class SendNotificationDto {
  @IsIn(NOTIFICATION_TRIGGER_TYPES)
  triggerType!: NotificationTriggerType;

  @IsIn(NOTIFICATION_CHANNELS)
  channel!: NotificationChannel;

  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  entityId!: string;
}
