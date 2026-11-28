import React from 'react';
import { Badge, type BadgeProps } from '@/components/ui/badge';

const MEMBER_STATUS_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  INACTIVE: { label: 'Inactive', variant: 'neutral' },
  SUSPENDED: { label: 'Suspended', variant: 'danger' },
};

const SUBSCRIPTION_STATUS_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  PENDING: { label: 'Pending', variant: 'warning' },
  PAUSED: { label: 'Paused', variant: 'warning' },
  EXPIRED: { label: 'Expired', variant: 'neutral' },
  CANCELLED: { label: 'Cancelled', variant: 'danger' },
};

const INVOICE_STATUS_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  PAID: { label: 'Paid', variant: 'success' },
  PENDING: { label: 'Pending', variant: 'warning' },
  PARTIALLY_PAID: { label: 'Partially paid', variant: 'warning' },
  OVERDUE: { label: 'Overdue', variant: 'danger' },
  CANCELLED: { label: 'Cancelled', variant: 'neutral' },
};

const PAYMENT_STATUS_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  SUCCESS: { label: 'Paid', variant: 'success' },
  PENDING: { label: 'Pending', variant: 'warning' },
  FAILED: { label: 'Failed', variant: 'danger' },
  REFUNDED: { label: 'Refunded', variant: 'neutral' },
};

const TRAINER_STATUS_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  INACTIVE: { label: 'Inactive', variant: 'neutral' },
  SUSPENDED: { label: 'Suspended', variant: 'danger' },
};

const ASSIGNMENT_STATUS_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  COMPLETED: { label: 'Completed', variant: 'neutral' },
  CANCELLED: { label: 'Cancelled', variant: 'danger' },
};

const BRANCH_STATUS_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  INACTIVE: { label: 'Inactive', variant: 'neutral' },
  SUSPENDED: { label: 'Suspended', variant: 'danger' },
};

const ROLE_STATUS_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  OWNER: { label: 'Owner', variant: 'success' },
  MANAGER: { label: 'Manager', variant: 'neutral' },
  FRONT_DESK: { label: 'Front desk', variant: 'neutral' },
  TRAINER: { label: 'Trainer', variant: 'neutral' },
  NONE: { label: 'No access', variant: 'warning' },
};

const USER_STATUS_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  INACTIVE: { label: 'Inactive', variant: 'neutral' },
  SUSPENDED: { label: 'Suspended', variant: 'danger' },
};

const GYM_STATUS_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  TRIAL: { label: 'Trial', variant: 'warning' },
  ACTIVE: { label: 'Active', variant: 'success' },
  SUSPENDED: { label: 'Suspended', variant: 'danger' },
  CANCELLED: { label: 'Cancelled', variant: 'neutral' },
};

const ORGANIZATION_STATUS_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  SUSPENDED: { label: 'Suspended', variant: 'danger' },
  CANCELLED: { label: 'Cancelled', variant: 'neutral' },
};

const PROVIDER_STATUS_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  CONNECTED: { label: 'Connected', variant: 'success' },
  PENDING: { label: 'Pending', variant: 'warning' },
  ERROR: { label: 'Error', variant: 'danger' },
  DISCONNECTED: { label: 'Disconnected', variant: 'neutral' },
};

const SAAS_INVOICE_STATUS_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  DRAFT: { label: 'Draft', variant: 'neutral' },
  PENDING: { label: 'Pending', variant: 'warning' },
  PARTIALLY_PAID: { label: 'Partially paid', variant: 'warning' },
  OVERDUE: { label: 'Overdue', variant: 'danger' },
  PAID: { label: 'Paid', variant: 'success' },
  CANCELLED: { label: 'Cancelled', variant: 'neutral' },
};

const DIFFICULTY_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  BEGINNER: { label: 'Beginner', variant: 'success' },
  INTERMEDIATE: { label: 'Intermediate', variant: 'warning' },
  ADVANCED: { label: 'Advanced', variant: 'danger' },
};

const ANNOUNCEMENT_TYPE_META: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  NOTICE: { label: 'Notice', variant: 'neutral' },
  OFFER: { label: 'Offer', variant: 'success' },
  EVENT: { label: 'Event', variant: 'warning' },
};

const STATUS_META_BY_KIND: Record<
  | 'member'
  | 'subscription'
  | 'invoice'
  | 'payment'
  | 'trainer'
  | 'assignment'
  | 'branch'
  | 'role'
  | 'userStatus'
  | 'gym'
  | 'organization'
  | 'provider'
  | 'saasInvoice'
  | 'difficulty'
  | 'announcementType',
  Record<string, { label: string; variant: BadgeProps['variant'] }>
> = {
  member: MEMBER_STATUS_META,
  subscription: SUBSCRIPTION_STATUS_META,
  invoice: INVOICE_STATUS_META,
  payment: PAYMENT_STATUS_META,
  trainer: TRAINER_STATUS_META,
  assignment: ASSIGNMENT_STATUS_META,
  branch: BRANCH_STATUS_META,
  role: ROLE_STATUS_META,
  userStatus: USER_STATUS_META,
  gym: GYM_STATUS_META,
  organization: ORGANIZATION_STATUS_META,
  provider: PROVIDER_STATUS_META,
  saasInvoice: SAAS_INVOICE_STATUS_META,
  difficulty: DIFFICULTY_META,
  announcementType: ANNOUNCEMENT_TYPE_META,
};

function formatFallbackLabel(value: string): string {
  return value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function StatusBadge({
  kind,
  status,
}: {
  kind:
    | 'member'
    | 'subscription'
    | 'invoice'
    | 'payment'
    | 'trainer'
    | 'assignment'
    | 'branch'
    | 'role'
    | 'userStatus'
    | 'gym'
    | 'organization'
    | 'provider'
    | 'saasInvoice'
    | 'difficulty'
    | 'announcementType';
  status: string;
}) {
  const lookup = STATUS_META_BY_KIND[kind];
  const meta = lookup[status] ?? { label: formatFallbackLabel(status), variant: 'neutral' as const };
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

const GENDER_LABELS: Record<string, string> = {
  MALE: 'Male',
  FEMALE: 'Female',
  OTHER: 'Other',
  PREFER_NOT_TO_SAY: 'Prefer not to say',
};

export function formatGenderLabel(gender: string | null | undefined): string {
  if (!gender) return '—';
  return GENDER_LABELS[gender] ?? formatFallbackLabel(gender);
}

