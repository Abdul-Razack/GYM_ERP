'use client';

import React from 'react';
import Link from 'next/link';
import { Activity, CreditCard, Receipt, ShieldAlert, Users } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useList } from '@/lib/api/hooks';
import { formatMoney } from '@/lib/format';

export interface DashboardStatCardsProps {
  branchId: string | null;
}

export function DashboardStatCards({ branchId }: DashboardStatCardsProps) {
  const branchQuery = branchId ? { branchId } : undefined;

  const membersQuery = useList('/api/v1/members', {
    query: { limit: 1, offset: 0, ...(branchQuery ?? {}) },
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const subscriptionsQuery = useList('/api/v1/subscriptions', {
    query: { status: 'ACTIVE', limit: 1, offset: 0, ...(branchQuery ?? {}) },
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const attendanceSummaryQuery = useList('/api/v1/attendance/today-summary', {
    query: branchQuery,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const invoiceSummaryQuery = useList('/api/v1/member-invoices/summary', {
    query: branchQuery,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const currency = invoiceSummaryQuery.data?.currency ?? 'INR';

  const cards = [
    {
      label: 'Members',
      isLoading: membersQuery.isLoading,
      value: String(membersQuery.data?.total ?? 0),
      hint: 'Total registered members',
      href: '/dashboard/members',
      icon: Users,
    },
    {
      label: 'Active subscriptions',
      isLoading: subscriptionsQuery.isLoading,
      value: String(subscriptionsQuery.data?.total ?? 0),
      hint: 'Currently active plans',
      href: '/dashboard/subscriptions',
      icon: CreditCard,
    },
    {
      label: 'Inside now',
      isLoading: attendanceSummaryQuery.isLoading,
      value: String(attendanceSummaryQuery.data?.currentlyInside ?? 0),
      hint: attendanceSummaryQuery.data
        ? `${attendanceSummaryQuery.data.totalCheckInsToday} checked in today`
        : 'Open check-ins today',
      href: '/dashboard/check-in',
      icon: Activity,
    },
    {
      label: 'Billed this month',
      isLoading: invoiceSummaryQuery.isLoading,
      value: formatMoney(invoiceSummaryQuery.data?.totalBilledThisMonth ?? 0, currency),
      hint: invoiceSummaryQuery.data
        ? `${formatMoney(invoiceSummaryQuery.data.totalCollectedThisMonth, currency)} collected`
        : 'Current month invoices',
      href: '/dashboard/billing',
      icon: Receipt,
    },
    {
      label: 'Outstanding',
      isLoading: invoiceSummaryQuery.isLoading,
      value: formatMoney(invoiceSummaryQuery.data?.totalOutstanding ?? 0, currency),
      hint: invoiceSummaryQuery.data
        ? `${invoiceSummaryQuery.data.overdueCount} overdue invoices`
        : 'Unpaid member balance',
      href: '/dashboard/billing',
      icon: ShieldAlert,
    },
  ];

  return (
    <section aria-label="Gym overview statistics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <Link key={card.label} href={card.href} className="group block">
            <Card className="h-full transition-colors group-hover:border-teal-300">
              <CardContent className="flex h-full flex-col justify-between gap-3 p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    {card.label}
                  </span>
                  <Icon aria-hidden="true" className="h-4 w-4 text-teal-700" />
                </div>
                <div>
                  {card.isLoading ? (
                    <Skeleton className="h-8 w-20" />
                  ) : (
                    <p className="text-2xl font-bold tracking-tight text-slate-900">{card.value}</p>
                  )}
                  <p className="mt-1 text-xs text-slate-600">{card.hint}</p>
                </div>
              </CardContent>
            </Card>
          </Link>
        );
      })}
    </section>
  );
}

