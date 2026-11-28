import { GymRole } from '@gym-erp/shared';

export type NavIconKey =
  | 'dashboard'
  | 'members'
  | 'plans'
  | 'subscriptions'
  | 'check-in'
  | 'attendance'
  | 'trainers'
  | 'assignments'
  | 'exercises'
  | 'workout-plans'
  | 'announcements'
  | 'billing'
  | 'branches'
  | 'staff'
  | 'settings'
  | 'gyms'
  | 'organizations'
  | 'providers'
  | 'audit-logs';

export interface DashboardNavItem {
  slug: string;
  href: string;
  label: string;
  description: string;
  icon: NavIconKey;
  allowedRoles: readonly GymRole[];
}

export interface AdminNavItem {
  slug: string;
  href: string;
  label: string;
  description: string;
  icon: NavIconKey;
}

const ALL_GYM_ROLES: readonly GymRole[] = [
  GymRole.OWNER,
  GymRole.MANAGER,
  GymRole.FRONT_DESK,
  GymRole.TRAINER,
  GymRole.MEMBER,
];

const STAFF_ROLES: readonly GymRole[] = [
  GymRole.OWNER,
  GymRole.MANAGER,
  GymRole.FRONT_DESK,
  GymRole.TRAINER,
];

const DESK_AND_ADMIN_ROLES: readonly GymRole[] = [
  GymRole.OWNER,
  GymRole.MANAGER,
  GymRole.FRONT_DESK,
];

const LEADERSHIP_ROLES: readonly GymRole[] = [GymRole.OWNER, GymRole.MANAGER];

export const DASHBOARD_NAV_ITEMS: readonly DashboardNavItem[] = [
  {
    slug: 'dashboard',
    href: '/dashboard',
    label: 'Dashboard',
    description: 'Daily gym summary and quick shortcuts for your active location.',
    icon: 'dashboard',
    allowedRoles: ALL_GYM_ROLES,
  },
  {
    slug: 'members',
    href: '/dashboard/members',
    label: 'Members',
    description: 'View member profiles, active statuses, and home branch assignments.',
    icon: 'members',
    allowedRoles: STAFF_ROLES,
  },
  {
    slug: 'plans',
    href: '/dashboard/plans',
    label: 'Plans',
    description: 'Browse and manage membership tiers, durations, and pricing versions.',
    icon: 'plans',
    allowedRoles: STAFF_ROLES,
  },
  {
    slug: 'subscriptions',
    href: '/dashboard/subscriptions',
    label: 'Subscriptions',
    description: 'Track active memberships, renewals, and scheduled freezes.',
    icon: 'subscriptions',
    allowedRoles: STAFF_ROLES,
  },
  {
    slug: 'check-in',
    href: '/dashboard/check-in',
    label: 'Check-in',
    description: 'Fast front-desk member check-in and check-out station.',
    icon: 'check-in',
    allowedRoles: STAFF_ROLES,
  },
  {
    slug: 'attendance',
    href: '/dashboard/attendance',
    label: 'Attendance',
    description: 'Daily visit history and active floor check-ins.',
    icon: 'attendance',
    allowedRoles: STAFF_ROLES,
  },
  {
    slug: 'trainers',
    href: '/dashboard/trainers',
    label: 'Trainers',
    description: 'Coach profiles, specialties, certifications, and member assignments.',
    icon: 'trainers',
    allowedRoles: STAFF_ROLES,
  },
  {
    slug: 'assignments',
    href: '/dashboard/assignments',
    label: 'Assignments',
    description: 'Active and past trainer-to-member coaching assignments.',
    icon: 'assignments',
    allowedRoles: STAFF_ROLES,
  },
  {
    slug: 'exercises',
    href: '/dashboard/exercises',
    label: 'Exercises',
    description: 'Exercise library, muscle groups, difficulty levels, and instructions.',
    icon: 'exercises',
    allowedRoles: STAFF_ROLES,
  },
  {
    slug: 'workout-plans',
    href: '/dashboard/workout-plans',
    label: 'Workout plans',
    description: 'Structured multi-day workout programs built from your exercise library.',
    icon: 'workout-plans',
    allowedRoles: STAFF_ROLES,
  },
  {
    slug: 'announcements',
    href: '/dashboard/announcements',
    label: 'Announcements',
    description: 'Gym notices, offers, and events across all locations or specific branches.',
    icon: 'announcements',
    allowedRoles: STAFF_ROLES,
  },
  {
    slug: 'billing',
    href: '/dashboard/billing',
    label: 'Billing',
    description: 'Member invoices, payments, receipts, and balance tracking.',
    icon: 'billing',
    allowedRoles: DESK_AND_ADMIN_ROLES,
  },
  {
    slug: 'branches',
    href: '/dashboard/branches',
    label: 'Branches',
    description: 'Branch locations, contacts, status, and member/staff counts.',
    icon: 'branches',
    allowedRoles: STAFF_ROLES,
  },
  {
    slug: 'staff',
    href: '/dashboard/staff',
    label: 'Staff',
    description: 'Manage team members and branch-level staff permissions.',
    icon: 'staff',
    allowedRoles: LEADERSHIP_ROLES,
  },
  {
    slug: 'settings',
    href: '/dashboard/settings',
    label: 'Settings',
    description: 'Gym profile, tax details, branch locations, and door hardware.',
    icon: 'settings',
    allowedRoles: LEADERSHIP_ROLES,
  },
];

export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  {
    slug: 'overview',
    href: '/admin',
    label: 'Overview',
    description: 'Platform-wide operational overview across all organizations and gyms.',
    icon: 'dashboard',
  },
  {
    slug: 'gyms',
    href: '/admin/gyms',
    label: 'Gyms',
    description: 'Provision gyms and manage active, trial, or suspended statuses.',
    icon: 'gyms',
  },
  {
    slug: 'organizations',
    href: '/admin/organizations',
    label: 'Organizations',
    description: 'Create and oversee franchise or business owner organizations.',
    icon: 'organizations',
  },
  {
    slug: 'saas-billing',
    href: '/admin/saas-billing',
    label: 'SaaS Billing',
    description: 'Issue platform invoices and record subscription settlements.',
    icon: 'billing',
  },
  {
    slug: 'providers',
    href: '/admin/providers',
    label: 'Providers',
    description: 'Inspect and verify database and content provider connections.',
    icon: 'providers',
  },
  {
    slug: 'audit-logs',
    href: '/admin/audit-logs',
    label: 'Audit Logs',
    description: 'Inspect immutable platform and security activity logs.',
    icon: 'audit-logs',
  },
];

export function getDashboardNavForRole(role?: GymRole | null): readonly DashboardNavItem[] {
  if (!role) return [DASHBOARD_NAV_ITEMS[0]];
  return DASHBOARD_NAV_ITEMS.filter((item) => item.allowedRoles.includes(role));
}

export function findDashboardItemBySlug(slug?: string): DashboardNavItem | undefined {
  if (!slug) return DASHBOARD_NAV_ITEMS[0];
  return DASHBOARD_NAV_ITEMS.find((item) => item.slug === slug);
}

export function findAdminItemBySlug(slug?: string): AdminNavItem | undefined {
  if (!slug) return ADMIN_NAV_ITEMS[0];
  return ADMIN_NAV_ITEMS.find((item) => item.slug === slug);
}

