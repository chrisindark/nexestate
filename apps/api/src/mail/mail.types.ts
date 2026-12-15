export interface TransactionalMailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  tags?: string[];
}

export interface TransactionalMailResult {
  delivered: boolean;
  /** True when mail is not configured and the send was intentionally skipped. */
  skipped?: boolean;
  messageId?: string;
  error?: string;
}
