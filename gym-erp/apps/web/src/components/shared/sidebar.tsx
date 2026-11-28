'use client';

import React from 'react';
import Link from 'next/link';
import {
  Activity,
  BookOpen,
  Building2,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Dumbbell,
  FileText,
  LayoutDashboard,
  MapPin,
  Megaphone,
  Plug,
  ScanLine,
  Settings,
  ShieldCheck,
  Tags,
  Users,
  UserCog,
} from 'lucide-react';
import type { NavIconKey } from '@/lib/navigation/nav-config';
import { cn } from '@/lib/utils';

export interface SidebarLinkItem {
  href: string;
  label: string;
  icon: NavIconKey;
}

export interface SidebarProps {
  items: readonly SidebarLinkItem[];
  currentPath: string;
  pendingPath?: string | null;
  ariaLabel: string;
  onNavigate?: (href: string) => void;
}

function renderNavIcon(icon: NavIconKey) {
  const cls = 'h-4 w-4 shrink-0';
  switch (icon) {
    case 'dashboard':
      return <LayoutDashboard aria-hidden="true" className={cls} />;
    case 'members':
      return <Users aria-hidden="true" className={cls} />;
    case 'plans':
      return <Tags aria-hidden="true" className={cls} />;
    case 'subscriptions':
      return <CalendarCheck aria-hidden="true" className={cls} />;
    case 'check-in':
      return <ScanLine aria-hidden="true" className={cls} />;
    case 'attendance':
      return <Activity aria-hidden="true" className={cls} />;
    case 'trainers':
      return <Dumbbell aria-hidden="true" className={cls} />;
    case 'assignments':
      return <ClipboardCheck aria-hidden="true" className={cls} />;
    case 'exercises':
      return <BookOpen aria-hidden="true" className={cls} />;
    case 'workout-plans':
      return <ClipboardList aria-hidden="true" className={cls} />;
    case 'announcements':
      return <Megaphone aria-hidden="true" className={cls} />;
    case 'billing':
      return <CreditCard aria-hidden="true" className={cls} />;
    case 'branches':
      return <MapPin aria-hidden="true" className={cls} />;
    case 'staff':
      return <UserCog aria-hidden="true" className={cls} />;
    case 'settings':
      return <Settings aria-hidden="true" className={cls} />;
    case 'gyms':
      return <Building2 aria-hidden="true" className={cls} />;
    case 'organizations':
      return <ShieldCheck aria-hidden="true" className={cls} />;
    case 'providers':
      return <Plug aria-hidden="true" className={cls} />;
    case 'audit-logs':
      return <FileText aria-hidden="true" className={cls} />;
  }
}

export function Sidebar({ items, currentPath, pendingPath, ariaLabel, onNavigate }: SidebarProps) {
  return (
    <nav aria-label={ariaLabel} className="px-3 py-4">
      <ul role="list" className="space-y-1">
        {items.map((item) => {
          const isActive = currentPath === item.href;
          const isPending = pendingPath === item.href && !isActive;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={() => onNavigate?.(item.href)}
                aria-current={isActive ? 'page' : undefined}
                aria-busy={isPending || undefined}
                className={cn(
                  'flex min-h-10 items-center gap-3 rounded-lg border-l-4 px-3 py-2 text-sm font-medium transition-colors',
                  isActive
                    ? 'border-teal-700 bg-teal-50 font-semibold text-teal-900'
                    : isPending
                      ? 'border-teal-500 bg-teal-50/60 text-teal-900'
                      : 'border-transparent text-slate-700 hover:bg-slate-100 hover:text-slate-900',
                )}
              >
                {renderNavIcon(item.icon)}
                <span className="flex-1 truncate">{item.label}</span>
                {isPending ? (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-teal-600 motion-reduce:animate-none"
                  />
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

