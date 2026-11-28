import { GymRole } from '@gym-erp/shared';

const STAFF_ROLES = new Set<GymRole>([
  GymRole.OWNER,
  GymRole.MANAGER,
  GymRole.FRONT_DESK,
  GymRole.TRAINER,
]);

const DESK_AND_ADMIN_ROLES = new Set<GymRole>([
  GymRole.OWNER,
  GymRole.MANAGER,
  GymRole.FRONT_DESK,
]);

const ADMIN_GYM_ROLES = new Set<GymRole>([GymRole.OWNER, GymRole.MANAGER]);

export function canAccessMembersScreen(role?: GymRole | null): boolean {
  return Boolean(role && STAFF_ROLES.has(role));
}

export function canManageMembers(role?: GymRole | null): boolean {
  return Boolean(role && DESK_AND_ADMIN_ROLES.has(role));
}

export function canDeleteMembers(role?: GymRole | null): boolean {
  return role === GymRole.OWNER;
}

export function canViewMemberInvoices(role?: GymRole | null): boolean {
  return Boolean(role && DESK_AND_ADMIN_ROLES.has(role));
}

export function canAccessPlansScreen(role?: GymRole | null): boolean {
  return Boolean(role && STAFF_ROLES.has(role));
}

export function canManagePlans(role?: GymRole | null, isBranchScoped = false): boolean {
  return Boolean(!isBranchScoped && role && ADMIN_GYM_ROLES.has(role));
}

export function canDeletePlans(role?: GymRole | null, isBranchScoped = false): boolean {
  return Boolean(!isBranchScoped && role === GymRole.OWNER);
}

export function canAccessSubscriptionsScreen(role?: GymRole | null): boolean {
  return Boolean(role && STAFF_ROLES.has(role));
}

export function canCreateOrFreezeSubscriptions(role?: GymRole | null): boolean {
  return Boolean(role && DESK_AND_ADMIN_ROLES.has(role));
}

export function canEditSubscriptionsAndFreezes(role?: GymRole | null): boolean {
  return Boolean(role && ADMIN_GYM_ROLES.has(role));
}

export function canAccessCheckInScreen(role?: GymRole | null): boolean {
  return Boolean(role && STAFF_ROLES.has(role));
}

export function canOverrideCheckInPlanWarning(role?: GymRole | null): boolean {
  return Boolean(role && DESK_AND_ADMIN_ROLES.has(role));
}

export function canAccessAttendanceScreen(role?: GymRole | null): boolean {
  return Boolean(role && STAFF_ROLES.has(role));
}

export function canEditAttendanceNotes(role?: GymRole | null): boolean {
  return Boolean(role && ADMIN_GYM_ROLES.has(role));
}

export function canAccessTrainersScreen(role?: GymRole | null): boolean {
  return Boolean(role && STAFF_ROLES.has(role));
}

export function canManageTrainers(role?: GymRole | null, isBranchScoped = false): boolean {
  return Boolean(!isBranchScoped && role && ADMIN_GYM_ROLES.has(role));
}

export function canDeleteTrainers(role?: GymRole | null, isBranchScoped = false): boolean {
  return Boolean(!isBranchScoped && role === GymRole.OWNER);
}

export function canAccessAssignmentsScreen(role?: GymRole | null): boolean {
  return Boolean(role && STAFF_ROLES.has(role));
}

export function canManageAssignments(role?: GymRole | null): boolean {
  return Boolean(role && DESK_AND_ADMIN_ROLES.has(role));
}

// --- Billing ---

export function canAccessBillingScreen(role?: GymRole | null): boolean {
  return Boolean(role && DESK_AND_ADMIN_ROLES.has(role));
}

/** OWNER/MANAGER/FRONT_DESK can create invoices and record payments. */
export function canCreateInvoiceOrPayment(role?: GymRole | null): boolean {
  return Boolean(role && DESK_AND_ADMIN_ROLES.has(role));
}

/** OWNER/MANAGER only: edit invoice, cancel, mark overdue, refund. */
export function canManageInvoices(role?: GymRole | null): boolean {
  return Boolean(role && ADMIN_GYM_ROLES.has(role));
}

// --- Branches, Staff & Gym Settings ---

export function canAccessBranchesScreen(role?: GymRole | null): boolean {
  return Boolean(role && STAFF_ROLES.has(role));
}

export function canManageBranches(role?: GymRole | null, isBranchScoped = false): boolean {
  return Boolean(!isBranchScoped && role && ADMIN_GYM_ROLES.has(role));
}

export function canDeleteBranches(role?: GymRole | null, isBranchScoped = false): boolean {
  return Boolean(!isBranchScoped && role === GymRole.OWNER);
}

export function canAccessStaffScreen(role?: GymRole | null): boolean {
  return Boolean(role && ADMIN_GYM_ROLES.has(role));
}

export function canManageStaff(role?: GymRole | null, isBranchScoped = false): boolean {
  return Boolean(!isBranchScoped && role === GymRole.OWNER);
}

export function canAccessSettingsScreen(role?: GymRole | null): boolean {
  return Boolean(role && STAFF_ROLES.has(role));
}

export function canEditGymSettings(role?: GymRole | null, isBranchScoped = false): boolean {
  return Boolean(!isBranchScoped && role && ADMIN_GYM_ROLES.has(role));
}

export function canViewAuditLogs(role?: GymRole | null, isBranchScoped = false): boolean {
  return Boolean(!isBranchScoped && role && ADMIN_GYM_ROLES.has(role));
}

// --- Content (Exercises, Workout Plans, Announcements) ---

export function canAccessContentScreen(role?: GymRole | null): boolean {
  return Boolean(role && STAFF_ROLES.has(role));
}

export function canManageExercisesAndPlans(role?: GymRole | null): boolean {
  return Boolean(
    role && (role === GymRole.OWNER || role === GymRole.MANAGER || role === GymRole.TRAINER),
  );
}

export function canDeleteExercisesAndPlans(role?: GymRole | null): boolean {
  return Boolean(role && ADMIN_GYM_ROLES.has(role));
}

export function canManageAnnouncements(role?: GymRole | null): boolean {
  return Boolean(role && ADMIN_GYM_ROLES.has(role));
}

export function canEditAnnouncement(
  role: GymRole | null | undefined,
  isBranchScoped: boolean,
  userBranchId: string | null | undefined,
  branchScope: string,
): boolean {
  if (!role || !ADMIN_GYM_ROLES.has(role)) return false;
  if (!isBranchScoped) return true;
  return Boolean(userBranchId && branchScope !== 'ALL' && branchScope === userBranchId);
}


