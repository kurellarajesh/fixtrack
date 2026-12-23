export const ROLES = ["ADMIN", "MANAGER", "TECHNICIAN", "REQUESTER"] as const;
export type Role = (typeof ROLES)[number];

export const CATEGORIES = ["ELECTRICAL", "PLUMBING", "HVAC", "CARPENTRY", "GENERAL"] as const;
export type Category = (typeof CATEGORIES)[number];

/** A row of the `users` table, exactly as stored. */
export interface UserRow {
  id: number;
  email: string;
  password_hash: string;
  first_name: string;
  last_name: string;
  phone: string;
  role: Role;
  specialty: Category | null;
  is_active: number; // MySQL booleans are 0 / 1
  created_at: Date;
  updated_at: Date;
}

/** What the API shows about a user. The password hash never leaves the server. */
export interface UserDto {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  role: Role;
  specialty: Category | null;
  isActive: boolean;
  createdAt: string;
}

export const toUserDto = (u: UserRow): UserDto => ({
  id: u.id,
  email: u.email,
  firstName: u.first_name,
  lastName: u.last_name,
  phone: u.phone,
  role: u.role,
  specialty: u.specialty,
  isActive: Boolean(u.is_active),
  createdAt: u.created_at.toISOString(),
});

/** The identity attached to a request once the access token has been verified. */
export interface AuthUser {
  id: number;
  email: string;
  role: Role;
  firstName: string;
  lastName: string;
}
