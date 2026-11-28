'use client';

import React from 'react';
import Link from 'next/link';
import { Activity, ArrowRight, ClipboardCheck, CreditCard, Receipt, Users } from 'lucide-react';
import { ErrorState } from '@/components/shared/error-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useList } from '@/lib/api/hooks';
import { formatStayDuration } from '@/lib/format';

export interface FrontDeskHomeProps {
  branchId: string | null;
}

const DESK_SHORTCUTS = [
  {
    title: 'Check-in desk',
    description: 'Search members by name, phone, or code to check in and out.',
    href: '/dashboard/check-in',
    icon: ClipboardCheck,
  },
  {
    title: 'Attendance log',
    description: 'Review today’s visits and check-out history.',
    href: '/dashboard/attendance',
    icon: Activity,
  },
  {
    title: 'Members',
    description: 'Register walk-in members or look up profiles.',
    href: '/dashboard/members',
    icon: Users,
  },
  {
    title: 'Subscriptions',
    description: 'Assign plans, check expiry dates, or record a freeze.',
    href: '/dashboard/subscriptions',
    icon: CreditCard,
  },
  {
    title: 'Billing',
    description: 'Create invoices and record counter payments.',
    href: '/dashboard/billing',
    icon: Receipt,
  },
] as const;

export function FrontDeskHome({ branchId }: FrontDeskHomeProps) {
  const attendanceSummaryQuery = useList('/api/v1/attendance/today-summary', {
    query: branchId ? { branchId } : undefined,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  return (
    <div className="space-y-6">
      {attendanceSummaryQuery.error ? (
        <ErrorState
          title="Could not load today's attendance summary"
          message={attendanceSummaryQuery.error.message}
          onRetry={() => void attendanceSummaryQuery.refetch()}
        />
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-teal-200 bg-teal-50/40">
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">
              Inside now
            </p>
            {attendanceSummaryQuery.isLoading ? (
              <Skeleton className="mt-2 h-9 w-16" />
            ) : (
              <p className="mt-2 text-3xl font-bold text-slate-900">
                {String(attendanceSummaryQuery.data?.currentlyInside ?? 0)}
              </p>
            )}
            <p className="mt-1 text-xs text-slate-600">Members currently checked in</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Checked in today
            </p>
            {attendanceSummaryQuery.isLoading ? (
              <Skeleton className="mt-2 h-9 w-16" />
            ) : (
              <p className="mt-2 text-3xl font-bold text-slate-900">
                {String(attendanceSummaryQuery.data?.totalCheckInsToday ?? 0)}
              </p>
            )}
            <p className="mt-1 text-xs text-slate-600">Total visits recorded today</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Average stay
            </p>
            {attendanceSummaryQuery.isLoading ? (
              <Skeleton className="mt-2 h-9 w-24" />
            ) : (
              <p className="mt-2 text-3xl font-bold text-slate-900">
                {formatStayDuration(attendanceSummaryQuery.data?.averageDurationMinutes)}
              </p>
            )}
            <p className="mt-1 text-xs text-slate-600">Completed visits today</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Front-desk shortcuts</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {DESK_SHORTCUTS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 p-4 transition-colors hover:border-teal-300 hover:bg-teal-50/30"
                >
                  <div className="flex items-start gap-3">
                    <Icon aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                      <p className="mt-1 text-xs text-slate-600">{item.description}</p>
                    </div>
                  </div>
                  <ArrowRight
                    aria-hidden="true"
                    className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
                  />
                </Link>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

