'use client';

import React from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  Building2,
  CreditCard,
  MapPin,
  Plug,
  Receipt,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { StatusBadge } from '@/components/members/member-status-badge';
import { ErrorState } from '@/components/shared/error-state';
import { MetricGridSkeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useList } from '@/lib/api/hooks';
import { formatDate, formatMoney } from '@/lib/format';

export default function AdminOverviewPage() {
  const overviewQuery = useList('/api/v1/platform/overview', {
    skipTenantHeaders: true,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  if (overviewQuery.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Overview"
          description="Platform-wide operational overview across all organizations and gyms."
        />
        <MetricGridSkeleton cards={4} label="Loading platform overview..." />
      </div>
    );
  }

  if (overviewQuery.error || !overviewQuery.data) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Overview"
          description="Platform-wide operational overview across all organizations and gyms."
        />
        <ErrorState
          title="Unable to load platform overview"
          message={overviewQuery.error?.message ?? 'Could not retrieve overview metrics.'}
          onRetry={() => void overviewQuery.refetch()}
        />
      </div>
    );
  }

  const data = overviewQuery.data;
  const currency = data.saasBilling.currency || 'INR';

  const statCards = [
    {
      label: 'Organizations',
      value: String(data.totalOrganizations),
      hint: `${data.activeOrganizations} active · ${data.suspendedOrganizations} suspended`,
      href: '/admin/organizations',
      icon: ShieldCheck,
    },
    {
      label: 'Gyms',
      value: String(data.totalGyms),
      hint: `${data.gymsByStatus.ACTIVE} active · ${data.gymsByStatus.TRIAL} trial`,
      href: '/admin/gyms',
      icon: Building2,
    },
    {
      label: 'Branches',
      value: String(data.totalBranches),
      hint: 'Across all gyms',
      href: '/admin/gyms',
      icon: MapPin,
    },
    {
      label: 'Members',
      value: String(data.totalMembers),
      hint: 'Total platform members',
      href: '/admin/gyms',
      icon: Users,
    },
    {
      label: 'Check-ins today',
      value: String(data.checkInsToday),
      hint: 'Recorded today (Asia/Kolkata)',
      href: '/admin/audit-logs',
      icon: Activity,
    },
    {
      label: 'SaaS billed (month)',
      value: formatMoney(data.saasBilling.billedThisMonth, currency),
      hint: `${formatMoney(data.saasBilling.collectedThisMonth, currency)} collected this month`,
      href: '/admin/saas-billing',
      icon: Receipt,
    },
    {
      label: 'SaaS collected (month)',
      value: formatMoney(data.saasBilling.collectedThisMonth, currency),
      hint: 'Settled payments this month',
      href: '/admin/saas-billing',
      icon: CreditCard,
    },
    {
      label: 'SaaS outstanding',
      value: formatMoney(data.saasBilling.outstanding, currency),
      hint: `${data.saasBilling.overdueCount} overdue (${formatMoney(data.saasBilling.overdueAmount, currency)})`,
      href: '/admin/saas-billing?status=OVERDUE',
      icon: AlertTriangle,
    },
  ];

  const statusBreakdown = [
    { label: 'Trial', count: data.gymsByStatus.TRIAL, status: 'TRIAL' },
    { label: 'Active', count: data.gymsByStatus.ACTIVE, status: 'ACTIVE' },
    { label: 'Suspended', count: data.gymsByStatus.SUSPENDED, status: 'SUSPENDED' },
    { label: 'Cancelled', count: data.gymsByStatus.CANCELLED, status: 'CANCELLED' },
  ];

  const hasAttentionItems =
    data.attention.suspendedGyms.length > 0 ||
    data.attention.overdueInvoices.length > 0 ||
    data.attention.errorProviders.length > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="Platform-wide operational overview across all organizations and gyms."
      />

      <section aria-label="Platform key metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((card) => {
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
                    <p
                      data-overview-metric={card.label}
                      className="text-2xl font-bold tracking-tight text-slate-900"
                    >
                      {card.value}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">{card.hint}</p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Gyms by status</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-slate-200 text-sm">
              {statusBreakdown.map((item) => (
                <li key={item.status} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                  <Link
                    href={`/admin/gyms?status=${item.status}`}
                    className="flex items-center gap-2 font-medium text-slate-800 hover:text-teal-800"
                  >
                    <StatusBadge kind="gym" status={item.status} />
                  </Link>
                  <span className="font-semibold text-slate-900">{item.count}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Needs attention</CardTitle>
          </CardHeader>
          <CardContent>
            {!hasAttentionItems ? (
              <p className="text-sm text-slate-600">
                All gyms, SaaS invoices, and provider connections are healthy.
              </p>
            ) : (
              <div className="space-y-4 text-sm">
                {data.attention.suspendedGyms.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Suspended gyms
                    </p>
                    <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                      {data.attention.suspendedGyms.map((gym) => (
                        <li key={gym.id}>
                          <Link
                            href={`/admin/gyms?status=SUSPENDED`}
                            className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-slate-50"
                          >
                            <div>
                              <p className="font-medium text-slate-900">{gym.name}</p>
                              <p className="text-xs text-slate-600">{gym.organizationName}</p>
                            </div>
                            <StatusBadge kind="gym" status={gym.status} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {data.attention.overdueInvoices.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Overdue SaaS invoices
                    </p>
                    <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                      {data.attention.overdueInvoices.map((inv) => (
                        <li key={inv.id}>
                          <Link
                            href="/admin/saas-billing?status=OVERDUE"
                            className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-slate-50"
                          >
                            <div>
                              <p className="font-medium text-slate-900">
                                {inv.invoiceNumber} · {inv.organizationName}
                              </p>
                              <p className="text-xs text-slate-600">Due {formatDate(inv.dueDate)}</p>
                            </div>
                            <div className="text-right">
                              <p className="font-semibold text-rose-700">
                                {formatMoney(inv.balanceDue, inv.currency)}
                              </p>
                              <StatusBadge kind="saasInvoice" status={inv.status} />
                            </div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {data.attention.errorProviders.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Provider connections in error
                    </p>
                    <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                      {data.attention.errorProviders.map((prov) => (
                        <li key={prov.id}>
                          <Link
                            href="/admin/providers?status=ERROR"
                            className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-slate-50"
                          >
                            <div className="flex items-start gap-2.5">
                              <Plug aria-hidden="true" className="mt-0.5 h-4 w-4 text-rose-700" />
                              <div>
                                <p className="font-medium text-slate-900">
                                  {prov.gymName} · {prov.providerType}
                                </p>
                                {prov.lastErrorMessage ? (
                                  <p className="text-xs text-slate-600">{prov.lastErrorMessage}</p>
                                ) : null}
                              </div>
                            </div>
                            <StatusBadge kind="provider" status={prov.status} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
