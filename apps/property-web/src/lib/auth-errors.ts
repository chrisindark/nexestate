export function formatAuthError(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const raw =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : '';

  const normalized = raw.trim().toLowerCase();
  if (!normalized) {
    return fallback;
  }

  if (
    normalized.includes('invalid login credentials') ||
    normalized.includes('invalid credentials') ||
    normalized.includes('email or password')
  ) {
    return 'Incorrect email or password. Please check your credentials and try again.';
  }

  if (normalized.includes('email not confirmed')) {
    return 'Your email address is not confirmed yet. Check your inbox or spam folder for the confirmation link.';
  }

  if (
    normalized.includes('already registered') ||
    normalized.includes('user already exists') ||
    normalized.includes('already been registered')
  ) {
    return 'An account with this email already exists. Try signing in instead.';
  }

  if (
    normalized.includes('rate limit') ||
    normalized.includes('too many requests') ||
    normalized.includes('over_email_send_rate_limit') ||
    normalized.includes('for security purposes, you can only request this after')
  ) {
    return 'Too many attempts in a short time. Please wait a minute and try again.';
  }

  if (
    normalized.includes('password should be at least') ||
    normalized.includes('weak password')
  ) {
    return 'Please choose a stronger password with at least 8 characters.';
  }

  if (
    normalized.includes('expired') ||
    normalized.includes('otp_expired') ||
    normalized.includes('invalid token')
  ) {
    return 'This link has expired or is no longer valid. Please request a new one.';
  }

  if (normalized.includes('same password') || normalized.includes('different from the old password')) {
    return 'Your new password must be different from your current password.';
  }

  if (normalized.includes('network') || normalized.includes('failed to fetch')) {
    return 'Unable to reach the authentication service. Check your connection and try again.';
  }

  return raw;
}
