import type { AuthRoleSummary, Permission } from '@zenith/shared';

export interface AuthUser {
  nama: string;
  npm?: string;
  nip?: string;
  role?: string;
  kd_org?: string;
  email?: string;
  /** Transitional optional flag until Task 36 removes legacy isAdmin references. */
  isAdmin?: boolean;
  isWhitelisted: boolean;
  isSuperAdmin: boolean;
  roles: AuthRoleSummary[];
  permissions: Permission[];
  org?: { faculty: string; studyProgram: string; programType: string };
}
