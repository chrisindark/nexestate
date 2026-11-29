export interface AuthenticatedUser {
  userId: string;
  organizationId: string;
  email: string | null;
  fullName: string | null;
  role: string | null;
}
