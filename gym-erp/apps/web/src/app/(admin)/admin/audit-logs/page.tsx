'use client';

import React, { useMemo, useState } from 'react';
import { DataTable, type DataTableColumn } from '@/components/shared/data-table';
import { ErrorState } from '@/components/shared/error-state';
import { TableSkeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  formatHumanAction,
  formatHumanResource,
  PLATFORM_ACTION_FILTER_KEYS,
} from '@/lib/audit-actions';
import {
  addDaysToDateInput,
  formatDateTime,
  getIstDateRangeUtcIso,
  getTodayIstDateInput,
} from '@/lib/format';

type PlatformAuditRow = ApiSchemas['PlatformAuditLogItemDto'];

const PAGE_SIZE = 20;

export default function AdminAuditLogsPage() {
  const todayIst = useMemo(() => getTodayIstDateInput(), []);
  const defaultFromIst = useMemo(() => addDaysToDateInput(todayIst, -6), [todayIst]);

  const [actionFilter, setActionFilter] = useState('');
  const [organizationFilter, setOrganizationFilter] = useState('');
  const [gymFilter, setGymFilter] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [fromDate, setFromDate] = useState(defaultFromIst);
  const [toDate, setToDate] = useState(todayIst);
  const [page, setPage] = useState(1);

  const dateRangeInvalid = Boolean(fromDate && toDate && fromDate > toDate);
  const { from, to } = useMemo(
    () => (dateRangeInvalid ? {} : getIstDateRangeUtcIso(fromDate, toDate)),
    [dateRangeInvalid, fromDate, toDate],
  );

  const orgsQuery = useList('/api/v1/organizations', {
    skipTenantHeaders: true,
    query: { limit: 100, offset: 0 },
  });
  const gymsQuery = useList('/api/v1/gyms', {
    skipTenantHeaders: true,
    query: { limit: 100, offset: 0 },
  });
  const usersQuery = useList('/api/v1/users/platform', {
    skipTenantHeaders: true,
  });

  const logsQuery = useList('/api/v1/audit-logs/platform', {
    skipTenantHeaders: true,
    query: {
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      action: actionFilter || undefined,
      organizationId: organizationFilter || undefined,
      gymId: gymFilter || undefined,
      userId: userFilter || undefined,
      from,
      to,
    },
    enabled: !dateRangeInvalid,
  });

  const columns: readonly DataTableColumn<PlatformAuditRow>[] = useMemo(
    () => [
      {
        key: 'createdAt',
        header: 'When',
        render: (row) => (
          <span className="whitespace-nowrap text-slate-700">{formatDateTime(row.createdAt)}</span>
        ),
      },
      {
        key: 'userName',
        header: 'Who',
        isRowHeader: true,
        render: (row) => (
          <div>
            <p className="font-medium text-slate-900">{row.userName ?? 'System'}</p>
            {row.userEmail ? <p className="text-xs text-slate-500">{row.userEmail}</p> : null}
          </div>
        ),
      },
      {
        key: 'gymName',
        header: 'Gym',
        render: (row) => <span className="text-slate-800">{row.gymName ?? '—'}</span>,
      },
      {
        key: 'organizationName',
        header: 'Organization',
        render: (row) => <span className="text-slate-700">{row.organizationName ?? '—'}</span>,
      },
      {
        key: 'action',
        header: 'What happened',
        render: (row) => (
          <span className="text-slate-900">{formatHumanAction(row.action, row.details)}</span>
        ),
      },
      {
        key: 'resourceType',
        header: 'Resource',
        render: (row) => (
          <span className="text-slate-700">{formatHumanResource(row.resourceType)}</span>
        ),
      },
    ],
    [],
  );

  const items = logsQuery.data?.items ?? [];
  const total = logsQuery.data?.total ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Logs"
        description="Read-only platform audit trail across organizations and gyms. Times shown in Asia/Kolkata."
      />

      <Card>
        <CardContent className="space-y-4 pt-5">
          <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-6">
            <div>
              <label htmlFor="admin-audit-action" className="mb-1 block text-xs font-medium text-slate-600">
                Action
              </label>
              <Select
                id="admin-audit-action"
                value={actionFilter}
                onChange={(event) => {
                  setActionFilter(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">All actions</option>
                {PLATFORM_ACTION_FILTER_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {formatHumanAction(key)}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label htmlFor="admin-audit-org" className="mb-1 block text-xs font-medium text-slate-600">
                Organization
              </label>
              <Select
                id="admin-audit-org"
                value={organizationFilter}
                onChange={(event) => {
                  setOrganizationFilter(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">All organizations</option>
                {(orgsQuery.data?.items ?? []).map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label htmlFor="admin-audit-gym" className="mb-1 block text-xs font-medium text-slate-600">
                Gym
              </label>
              <Select
                id="admin-audit-gym"
                value={gymFilter}
                onChange={(event) => {
                  setGymFilter(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">All gyms</option>
                {(gymsQuery.data?.items ?? []).map((gym) => (
                  <option key={gym.id} value={gym.id}>
                    {gym.name}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label htmlFor="admin-audit-user" className="mb-1 block text-xs font-medium text-slate-600">
                User
              </label>
              <Select
                id="admin-audit-user"
                value={userFilter}
                onChange={(event) => {
                  setUserFilter(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">All users</option>
                {(usersQuery.data ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.email})
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label htmlFor="admin-audit-from" className="mb-1 block text-xs font-medium text-slate-600">
                From date
              </label>
              <Input
                id="admin-audit-from"
                type="date"
                value={fromDate}
                onChange={(event) => {
                  setFromDate(event.target.value);
                  setPage(1);
                }}
              />
            </div>

            <div>
              <label htmlFor="admin-audit-to" className="mb-1 block text-xs font-medium text-slate-600">
                To date
              </label>
              <Input
                id="admin-audit-to"
                type="date"
                value={toDate}
                onChange={(event) => {
                  setToDate(event.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setActionFilter('');
                setOrganizationFilter('');
                setGymFilter('');
                setUserFilter('');
                setFromDate(defaultFromIst);
                setToDate(todayIst);
                setPage(1);
              }}
            >
              Reset filters
            </Button>
          </div>

          {dateRangeInvalid ? (
            <ErrorState message="From date must not be after To date." />
          ) : logsQuery.isLoading ? (
            <TableSkeleton rows={6} columns={columns.length} label="Loading platform audit logs..." />
          ) : logsQuery.error ? (
            <ErrorState
              message={logsQuery.error.message}
              onRetry={() => void logsQuery.refetch()}
            />
          ) : (
            <>
              <DataTable
                caption="Platform audit log entries"
                columns={columns}
                rows={items}
                getRowKey={(row) => row.id}
                emptyTitle="No matching audit logs"
                emptyDescription="Try broadening your date range or clearing filters."
              />
              <Pagination
                page={page}
                pageSize={PAGE_SIZE}
                total={total}
                onPageChange={setPage}
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

