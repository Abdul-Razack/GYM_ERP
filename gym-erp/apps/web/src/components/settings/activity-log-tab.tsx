'use client';

import React, { useMemo, useState } from 'react';
import { DataTable, type DataTableColumn } from '@/components/shared/data-table';
import { TableSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  formatHumanAction,
  formatHumanResource,
  GYM_ACTION_FILTER_KEYS,
} from '@/lib/audit-actions';
import {
  addDaysToDateInput,
  formatDateTime,
  getIstDateRangeUtcIso,
  getTodayIstDateInput,
} from '@/lib/format';

type AuditLogRow = ApiSchemas['AuditLogItemDto'];

const PAGE_SIZE = 20;

export interface ActivityLogTabProps {
  enabled: boolean;
}

export function ActivityLogTab({ enabled }: ActivityLogTabProps) {
  const todayIst = useMemo(() => getTodayIstDateInput(), []);
  const defaultFromIst = useMemo(() => addDaysToDateInput(todayIst, -6), [todayIst]);

  const [actionFilter, setActionFilter] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [fromDate, setFromDate] = useState(defaultFromIst);
  const [toDate, setToDate] = useState(todayIst);
  const [page, setPage] = useState(1);

  const dateRangeInvalid = Boolean(fromDate && toDate && fromDate > toDate);
  const { from, to } = useMemo(
    () => (dateRangeInvalid ? {} : getIstDateRangeUtcIso(fromDate, toDate)),
    [dateRangeInvalid, fromDate, toDate],
  );

  const usersQuery = useList('/api/v1/users', { enabled });
  const logsQuery = useList('/api/v1/audit-logs', {
    query: {
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      action: actionFilter || undefined,
      userId: userFilter || undefined,
      from,
      to,
    },
    enabled: enabled && !dateRangeInvalid,
  });

  const users = useMemo(
    () =>
      [...(usersQuery.data ?? [])]
        .filter((u) => u.platformRole !== 'SUPER_ADMIN')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [usersQuery.data],
  );

  const columns: readonly DataTableColumn<AuditLogRow>[] = useMemo(
    () => [
      {
        key: 'createdAt',
        header: 'When',
        render: (row) => (
          <span className="whitespace-nowrap text-slate-700">{formatDateTime(row.createdAt)}</span>
        ),
      },
      {
        key: 'who',
        header: 'Who',
        isRowHeader: true,
        render: (row) => (
          <span className="font-medium text-slate-900">{row.userName ?? 'System'}</span>
        ),
      },
      {
        key: 'whatHappened',
        header: 'What happened',
        render: (row) => <span className="text-slate-900">{formatHumanAction(row.action)}</span>,
      },
      {
        key: 'resource',
        header: 'What it was about',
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
    <Card>
      <CardHeader>
        <CardTitle>Activity log</CardTitle>
        <p className="mt-1 text-sm text-slate-600">
          Read-only record of actions taken inside this gym. Times are shown in Asia/Kolkata.
        </p>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-4">
          <div>
            <label
              htmlFor="audit-action-filter"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Action
            </label>
            <Select
              id="audit-action-filter"
              value={actionFilter}
              onChange={(event) => {
                setActionFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All actions</option>
              {GYM_ACTION_FILTER_KEYS.map((actionKey) => (
                <option key={actionKey} value={actionKey}>
                  {formatHumanAction(actionKey)}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label
              htmlFor="audit-user-filter"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              User
            </label>
            <Select
              id="audit-user-filter"
              value={userFilter}
              onChange={(event) => {
                setUserFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All team members</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label
              htmlFor="audit-from-date"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              From date
            </label>
            <Input
              id="audit-from-date"
              type="date"
              value={fromDate}
              onChange={(event) => {
                setFromDate(event.target.value);
                setPage(1);
              }}
            />
          </div>

          <div>
            <label
              htmlFor="audit-to-date"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              To date
            </label>
            <Input
              id="audit-to-date"
              type="date"
              value={toDate}
              onChange={(event) => {
                setToDate(event.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>

        {dateRangeInvalid ? (
          <div
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800"
          >
            From date cannot be later than To date.
          </div>
        ) : null}

        {logsQuery.error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            <span>{logsQuery.error.message}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void logsQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : logsQuery.isLoading ? (
          <TableSkeleton rows={5} columns={columns.length} label="Loading activity log..." />
        ) : (
          <>
            <DataTable
              caption="Gym activity log"
              columns={columns}
              rows={items}
              getRowKey={(row) => row.id}
              emptyTitle="No activity recorded for these filters"
              emptyDescription="Try expanding the date range or clearing filters."
            />

            {total > 0 ? (
              <Pagination
                page={page}
                pageSize={PAGE_SIZE}
                total={total}
                onPageChange={setPage}
              />
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
