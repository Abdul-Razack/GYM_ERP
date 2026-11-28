export const AUDIT_ACTION_LABELS: Record<string, string> = {
  GYM_CREATED: 'Gym created',
  GYM_PROFILE_UPDATED: 'Gym profile updated',
  GYM_STATUS_UPDATED: 'Gym status updated',
  ORGANIZATION_CREATED: 'Organization created',
  ORGANIZATION_UPDATED: 'Organization updated',
  ORGANIZATION_STATUS_UPDATED: 'Organization status updated',
  BRANCH_CREATED: 'Branch added',
  BRANCH_UPDATED: 'Branch updated',
  BRANCH_DELETED: 'Branch deleted',
  USER_CREATED: 'Staff member added',
  PLATFORM_USER_CREATED: 'User created',
  USER_PROFILE_UPDATED: 'Profile updated',
  USER_STATUS_UPDATED: 'User status updated',
  GYM_ACCESS_GRANTED: 'Staff access granted',
  GYM_ACCESS_UPDATED: 'Staff access updated',
  GYM_ACCESS_REVOKED: 'Staff access revoked',
  MEMBER_REGISTERED: 'Member added',
  MEMBER_UPDATED: 'Member updated',
  MEMBER_DELETED: 'Member deleted',
  PLAN_CREATED: 'Plan created',
  PLAN_UPDATED: 'Plan updated',
  PLAN_DELETED: 'Plan deleted',
  PLAN_VERSION_CREATED: 'Plan version added',
  PLAN_VERSION_UPDATED: 'Plan version updated',
  SUBSCRIPTION_CREATED: 'Subscription created',
  SUBSCRIPTION_UPDATED: 'Subscription updated',
  SUBSCRIPTION_FROZEN: 'Subscription frozen',
  SUBSCRIPTION_RESUMED: 'Subscription resumed',
  SUBSCRIPTION_CANCELLED: 'Subscription cancelled',
  FREEZE_UPDATED: 'Freeze updated',
  FREEZE_DELETED: 'Freeze removed',
  ATTENDANCE_CHECK_IN: 'Member checked in',
  ATTENDANCE_CHECK_OUT: 'Member checked out',
  ATTENDANCE_UPDATED: 'Attendance updated',
  TRAINER_CREATED: 'Trainer added',
  TRAINER_UPDATED: 'Trainer updated',
  TRAINER_DELETED: 'Trainer deleted',
  TRAINER_CERTIFICATION_ADDED: 'Trainer certification added',
  TRAINER_CERTIFICATION_UPDATED: 'Trainer certification updated',
  TRAINER_CERTIFICATION_DELETED: 'Trainer certification deleted',
  TRAINER_ASSIGNED: 'Trainer assigned',
  TRAINER_ASSIGNMENT_ENDED: 'Trainer assignment ended',
  MEMBER_INVOICE_CREATED: 'Invoice created',
  MEMBER_INVOICE_UPDATED: 'Invoice updated',
  MEMBER_INVOICE_CANCELLED: 'Invoice cancelled',
  MEMBER_PAYMENT_RECORDED: 'Payment recorded',
  MEMBER_PAYMENT_UPDATED: 'Payment updated',
  MEMBER_PAYMENT_REFUNDED: 'Payment refunded',
  SAAS_INVOICE_CREATED: 'SaaS invoice created',
  SAAS_INVOICE_ISSUED: 'SaaS invoice issued',
  SAAS_INVOICE_MARKED_OVERDUE: 'SaaS invoice marked overdue',
  SAAS_INVOICE_CANCELLED: 'SaaS invoice cancelled',
  SAAS_PAYMENT_RECORDED: 'SaaS payment recorded',
  SAAS_PAYMENT_STATUS_UPDATED: 'SaaS payment updated',
  PROVIDER_CONNECTED: 'Provider connected',
  PROVIDER_UPDATED: 'Provider updated',
  PROVIDER_CONNECTION_TESTED: 'Provider connection tested',
  PROVIDER_DISCONNECTED: 'Provider disconnected',
  EXERCISE_CREATED: 'Exercise added',
  EXERCISE_UPDATED: 'Exercise updated',
  EXERCISE_DELETED: 'Exercise deleted',
  WORKOUT_PLAN_CREATED: 'Workout plan created',
  WORKOUT_PLAN_UPDATED: 'Workout plan updated',
  WORKOUT_PLAN_DELETED: 'Workout plan deleted',
  ANNOUNCEMENT_CREATED: 'Announcement created',
  ANNOUNCEMENT_UPDATED: 'Announcement updated',
  ANNOUNCEMENT_DELETED: 'Announcement deleted',
};

export const GYM_ACTION_FILTER_KEYS = [
  'GYM_PROFILE_UPDATED',
  'BRANCH_CREATED',
  'BRANCH_UPDATED',
  'BRANCH_DELETED',
  'USER_CREATED',
  'GYM_ACCESS_GRANTED',
  'GYM_ACCESS_UPDATED',
  'GYM_ACCESS_REVOKED',
  'MEMBER_REGISTERED',
  'MEMBER_UPDATED',
  'MEMBER_DELETED',
  'PLAN_CREATED',
  'PLAN_UPDATED',
  'SUBSCRIPTION_CREATED',
  'SUBSCRIPTION_FROZEN',
  'ATTENDANCE_CHECK_IN',
  'ATTENDANCE_CHECK_OUT',
  'TRAINER_CREATED',
  'TRAINER_ASSIGNED',
  'MEMBER_INVOICE_CREATED',
  'MEMBER_PAYMENT_RECORDED',
  'EXERCISE_CREATED',
  'WORKOUT_PLAN_CREATED',
  'ANNOUNCEMENT_CREATED',
] as const;

export const PLATFORM_ACTION_FILTER_KEYS = [
  'ORGANIZATION_CREATED',
  'ORGANIZATION_UPDATED',
  'ORGANIZATION_STATUS_UPDATED',
  'GYM_CREATED',
  'GYM_STATUS_UPDATED',
  'PLATFORM_USER_CREATED',
  'USER_STATUS_UPDATED',
  'SAAS_INVOICE_CREATED',
  'SAAS_INVOICE_ISSUED',
  'SAAS_INVOICE_MARKED_OVERDUE',
  'SAAS_INVOICE_CANCELLED',
  'SAAS_PAYMENT_RECORDED',
  'SAAS_PAYMENT_STATUS_UPDATED',
  'PROVIDER_CONNECTED',
  'PROVIDER_CONNECTION_TESTED',
  'GYM_PROFILE_UPDATED',
  'BRANCH_CREATED',
  'MEMBER_REGISTERED',
] as const;

export const AUDIT_RESOURCE_LABELS: Record<string, string> = {
  Organization: 'Organization',
  Gym: 'Gym',
  Branch: 'Branch',
  User: 'User account',
  UserGymAccess: 'Staff access',
  Member: 'Member',
  MembershipPlan: 'Membership plan',
  PlanVersion: 'Plan version',
  MemberSubscription: 'Subscription',
  SubscriptionFreeze: 'Subscription freeze',
  AttendanceRecord: 'Attendance',
  Trainer: 'Trainer',
  TrainerCertification: 'Trainer certification',
  TrainerAssignment: 'Trainer assignment',
  MemberInvoice: 'Member invoice',
  MemberPayment: 'Member payment',
  Invoice: 'SaaS invoice',
  PaymentTransaction: 'SaaS payment',
  ProviderConnection: 'Provider connection',
  Exercise: 'Exercise',
  WorkoutPlan: 'Workout plan',
  Announcement: 'Announcement',
};

export function formatHumanAction(action: string, details?: unknown): string {
  const base =
    AUDIT_ACTION_LABELS[action] ??
    action
      .toLowerCase()
      .split('_')
      .map((part, idx) => (idx === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part))
      .join(' ');

  if (details && typeof details === 'object' && !Array.isArray(details)) {
    const rec = details as { status?: unknown; reason?: unknown };
    const statusLabel = typeof rec.status === 'string' && rec.status ? ` → ${rec.status}` : '';
    const reasonLabel = typeof rec.reason === 'string' && rec.reason ? ` (${rec.reason})` : '';
    if (statusLabel || reasonLabel) {
      return `${base}${statusLabel}${reasonLabel}`;
    }
  }
  return base;
}

export function formatHumanResource(resourceType: string): string {
  return AUDIT_RESOURCE_LABELS[resourceType] ?? resourceType;
}

