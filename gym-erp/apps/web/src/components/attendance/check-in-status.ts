import type { BadgeProps } from '@/components/ui/badge';
import type { ApiSchemas } from '@/lib/api/types';
import {
  diffIsoDateDays,
  formatDate,
  getTodayIstDateInput,
  toDateInputValue,
} from '@/lib/format';

type MemberRecord = ApiSchemas['MemberViewDto'];

export interface CheckInMemberStatus {
  label: string;
  variant: NonNullable<BadgeProps['variant']>;
  gate: 'ok' | 'warning' | 'blocked';
  reason: string | null;
}

export function resolveCheckInMemberStatus(member: MemberRecord): CheckInMemberStatus {
  if (member.status === 'INACTIVE') {
    return {
      label: 'Inactive',
      variant: 'danger',
      gate: 'blocked',
      reason: 'This member is inactive and cannot be checked in.',
    };
  }

  if (member.status === 'SUSPENDED') {
    return {
      label: 'Suspended',
      variant: 'danger',
      gate: 'blocked',
      reason: 'This member is suspended and cannot be checked in.',
    };
  }

  if (member.isSubscriptionFrozen || member.activeSubscriptionStatus === 'PAUSED') {
    return {
      label: 'Frozen',
      variant: 'warning',
      gate: 'warning',
      reason: 'Membership is currently frozen.',
    };
  }

  if (!member.activeSubscriptionStatus) {
    return {
      label: 'No plan',
      variant: 'warning',
      gate: 'warning',
      reason: 'Member has no active membership plan.',
    };
  }

  const todayIst = getTodayIstDateInput();
  const endDatePart = toDateInputValue(member.activeEndDate);
  const daysLeft = endDatePart ? diffIsoDateDays(todayIst, endDatePart) : null;

  if (member.activeSubscriptionStatus === 'EXPIRED' || (daysLeft !== null && daysLeft < 0)) {
    return {
      label: 'Expired',
      variant: 'danger',
      gate: 'warning',
      reason: member.activeEndDate
        ? `Membership expired on ${formatDate(member.activeEndDate)}.`
        : 'Membership has expired.',
    };
  }

  if (member.activeSubscriptionStatus === 'PENDING') {
    return {
      label: 'Pending plan',
      variant: 'warning',
      gate: 'warning',
      reason: 'Membership start date has not begun yet.',
    };
  }

  if (daysLeft !== null && daysLeft <= 7) {
    const label =
      daysLeft === 0
        ? 'Expires today'
        : daysLeft === 1
          ? 'Expires in 1 day'
          : `Expires in ${daysLeft} days`;
    return {
      label,
      variant: 'warning',
      gate: 'ok',
      reason: null,
    };
  }

  return {
    label: 'Active',
    variant: 'success',
    gate: 'ok',
    reason: null,
  };
}

