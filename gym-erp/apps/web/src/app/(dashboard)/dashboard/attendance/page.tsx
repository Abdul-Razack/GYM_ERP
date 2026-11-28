'use client';

import React, { Suspense, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { GymRole } from '@gym-erp/shared';
import { AttendanceDetailDrawer } from '@/components/attendance/attendance-detail-drawer';
import { DataTable, type DataTableColumn } from '@/components/shared/data-table';
import { ErrorState } from '@/components/shared/error-state';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { ListPageSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { canAccessAttendanceScreen } from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import {
  formatDateTime,
  formatStayDuration,
  getIstDateRangeUtcIso,
  getTodayIstDateInput,
} from '@/lib/format';
import { useUrlQueryUpdater } from '@/lib/use-url-query-updater';

type AttendanceRecord = ApiSchemas['AttendanceRecordViewDto'];
type BranchRecord = ApiSchemas['BranchViewDto'];

const PAGE_SIZE = 20;

const METHOD_OPTIONS = [
  { value: 'MANUAL', label: 'Manual' },
  { value: 'QR_CODE', label: 'QR code' },
  { value: 'BIOMETRIC', label: 'Biometric' },
  { value: 'RFID', label: 'RFID card' },
  { value: 'FACE_RECOGNITION', label: 'Face scan' },
  { value: 'MOBILE_APP', label: 'Mobile app' },
] as const;

type AttendanceMethodValue = (typeof METHOD_OPTIONS)[number]['value'];

function isAttendanceMethod(val: string): val is AttendanceMethodValue {
  return METHOD_OPTIONS.some((opt) => opt.value === val);
}

function AttendanceHistoryContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { activeGym, activeBranchId, isBranchScoped } = useActiveGym();

  const roleAllowed = canAccessAttendanceScreen(activeGym?.role);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const todayIst = getTodayIstDateInput();
  const rawPage = Number(searchParams.get('page') ?? '1');
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const urlSearch = searchParams.get('search') ?? '';
  const urlMember = searchParams.get('member') ?? '';
  const hasRangeAll = searchParams.get('range') === 'all';
  const hasExplicitFrom = searchParams.has('from');
  const hasExplicitTo = searchParams.has('to');
  const fromDate = hasRangeAll
    ? ''
    : hasExplicitFrom
      ? (searchParams.get('from') ?? '')
      : urlMember
        ? ''
        : todayIst;
  const toDate = hasRangeAll
    ? ''
    : hasExplicitTo
      ? (searchParams.get('to') ?? '')
      : urlMember
        ? ''
        : todayIst;
  const methodParam = searchParams.get('method') ?? '';
  const urlOpenOnly = searchParams.get('openOnly') === 'true';
  const hasBranchParam = searchParams.has('branch');
  const urlBranch = searchParams.get('branch') ?? '';

  const [searchDraft, setSearchDraft] = useState(urlSearch);
  const [openOnly, setOpenOnly] = useState(urlOpenOnly);
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);
  const updateParams = useUrlQueryUpdater(pathname, searchParams, router);

  useEffect(() => {
    setOpenOnly(urlOpenOnly);
  }, [urlOpenOnly]);

  const searchInputId = useId();
  const fromInputId = useId();
  const toInputId = useId();
  const methodSelectId = useId();
  const branchSelectId = useId();
  const openOnlyId = useId();

  useEffect(() => {
    setSearchDraft(urlSearch);
  }, [urlSearch]);

  useEffect(() => {
    if (searchDraft === urlSearch) return;
    const timer = setTimeout(() => {
      updateParams({ search: searchDraft.trim() ? searchDraft : null });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchDraft, updateParams, urlSearch]);

  const effectiveBranchFilter = isBranchScoped
    ? (activeGym?.branchId ?? '')
    : hasBranchParam
      ? urlBranch
      : (activeBranchId ?? '');

  const branchHeaderOverride = isBranchScoped
    ? (activeGym?.branchId ?? null)
    : hasBranchParam
      ? urlBranch || null
      : undefined;

  const { from: fromIso, to: toIso } = useMemo(
    () => getIstDateRangeUtcIso(fromDate, toDate),
    [fromDate, toDate],
  );

  const isTodayRange = !hasRangeAll && fromDate === todayIst && toDate === todayIst;
  const methodQuery = isAttendanceMethod(methodParam) ? methodParam : undefined;

  const attendanceQuery = useList('/api/v1/attendance', {
    query: {
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      search: urlSearch.trim() || undefined,
      memberCode: urlMember.trim() || undefined,
      branchId: effectiveBranchFilter || undefined,
      method: methodQuery,
      openOnly: openOnly ? true : undefined,
      from: fromIso,
      to: toIso,
    },
    branchIdOverride: branchHeaderOverride,
    enabled: roleAllowed,
  });

  const branchesQuery = useList('/api/v1/branches', {
    branchIdOverride: isBranchScoped ? (activeGym?.branchId ?? null) : null,
    enabled: roleAllowed,
  });

  const summaryQuery = useList('/api/v1/attendance/today-summary', {
    query: { branchId: effectiveBranchFilter || undefined },
    branchIdOverride: branchHeaderOverride,
    enabled: roleAllowed && isTodayRange,
  });

  const branches: readonly BranchRecord[] = branchesQuery.data ?? [];

  const columns: readonly DataTableColumn<AttendanceRecord>[] = useMemo(
    () => [
      {
        key: 'member',
        header: 'Member',
        render: (row) => (
          <div>
            <Link
              href={`/dashboard/members/${row.memberId}`}
              onClick={(event) => event.stopPropagation()}
              className="font-semibold text-teal-800 hover:underline"
            >
              {row.memberFirstName} {row.memberLastName}
            </Link>
            <p className="text-xs text-slate-500">{row.memberCode}</p>
          </div>
        ),
      },
      {
        key: 'branch',
        header: 'Branch',
        render: (row) => row.branchName,
      },
      {
        key: 'method',
        header: 'Method',
        render: (row) => (
          <Badge variant={row.method === 'MANUAL' ? 'neutral' : 'success'}>
            {row.method === 'MANUAL' ? 'Manual' : 'Device'}
          </Badge>
        ),
      },
      {
        key: 'checkInTime',
        header: 'Check-in',
        render: (row) => formatDateTime(row.checkInTime),
      },
      {
        key: 'checkOutTime',
        header: 'Check-out',
        render: (row) => (row.checkOutTime ? formatDateTime(row.checkOutTime) : 'Still inside'),
      },
      {
        key: 'durationMinutes',
        header: 'Duration',
        render: (row) =>
          row.durationMinutes !== null ? formatStayDuration(row.durationMinutes) : 'In progress',
      },
      {
        key: 'notes',
        header: 'Notes',
        render: (row) =>
          row.notes ? (
            <span className="line-clamp-1 max-w-56 text-slate-700">{row.notes}</span>
          ) : (
            '—'
          ),
      },
    ],
    [],
  );

  if (!activeGym || activeGym.role === GymRole.MEMBER || !roleAllowed) {
    return null;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Attendance"
        description="Review check-ins, filter by date or method, and inspect visit notes."
        actions={
          <Link
            href="/dashboard/check-in"
            className="inline-flex min-h-10 items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
          >
            Open Check-in station
          </Link>
        }
      />

      {isTodayRange ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs font-medium text-slate-500">Checked in today</p>
              <p className="mt-0.5 text-xl font-bold text-slate-900">
                {summaryQuery.isLoading ? '—' : (summaryQuery.data?.totalCheckInsToday ?? 0)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs font-medium text-slate-500">Inside now</p>
              <p className="mt-0.5 text-xl font-bold text-slate-900">
                {summaryQuery.isLoading ? '—' : (summaryQuery.data?.currentlyInside ?? 0)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs font-medium text-slate-500">Average stay</p>
              <p className="mt-0.5 text-xl font-bold text-slate-900">
                {summaryQuery.isLoading
                  ? '—'
                  : formatStayDuration(summaryQuery.data?.averageDurationMinutes)}
              </p>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <search className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label htmlFor={searchInputId} className="mb-1 block text-xs font-medium text-slate-600">
              Search member
            </label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              />
              <Input
                id={searchInputId}
                name="search"
                type="search"
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
                placeholder="Search by name, phone, or member code..."
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="pl-9"
              />
            </div>
          </div>

          <div>
            <label htmlFor={fromInputId} className="mb-1 block text-xs font-medium text-slate-600">
              From date
            </label>
            <Input
              id={fromInputId}
              name="from"
              type="date"
              value={fromDate}
              onChange={(event) => {
                const val = event.target.value;
                updateParams({
                  range: !val && !toDate ? 'all' : null,
                  from: val || null,
                });
              }}
            />
          </div>

          <div>
            <label htmlFor={toInputId} className="mb-1 block text-xs font-medium text-slate-600">
              To date
            </label>
            <Input
              id={toInputId}
              name="to"
              type="date"
              value={toDate}
              onChange={(event) => {
                const val = event.target.value;
                updateParams({
                  range: !fromDate && !val ? 'all' : null,
                  to: val || null,
                });
              }}
            />
          </div>

          <div>
            <label
              htmlFor={methodSelectId}
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Method
            </label>
            <Select
              id={methodSelectId}
              name="method"
              value={methodParam}
              onChange={(event) => updateParams({ method: event.target.value || null })}
            >
              <option value="">All methods</option>
              {METHOD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          {!isBranchScoped ? (
            <div>
              <label
                htmlFor={branchSelectId}
                className="mb-1 block text-xs font-medium text-slate-600"
              >
                Branch
              </label>
              <Select
                id={branchSelectId}
                name="branch"
                value={effectiveBranchFilter}
                onChange={(event) => updateParams({ branch: event.target.value })}
              >
                <option value="">All branches</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-4">
            <label
              htmlFor={openOnlyId}
              className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700"
            >
              <input
                id={openOnlyId}
                name="openOnly"
                type="checkbox"
                checked={openOnly}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setOpenOnly(checked);
                  updateParams({ openOnly: checked ? 'true' : null });
                }}
                className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              Still inside
            </label>

            {urlMember ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-medium text-teal-900">
                Member: {urlMember}
                <button
                  type="button"
                  aria-label="Clear member filter"
                  onClick={() => updateParams({ member: null })}
                  className="rounded-full p-0.5 hover:bg-teal-100"
                >
                  <X aria-hidden="true" className="h-3 w-3" />
                </button>
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {!isTodayRange ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => updateParams({ from: todayIst, to: todayIst, range: null })}
              >
                Today
              </Button>
            ) : null}
            {!hasRangeAll ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => updateParams({ from: null, to: null, range: 'all' })}
              >
                All dates
              </Button>
            ) : null}
          </div>
        </div>
      </search>

      {attendanceQuery.error ? (
        <ErrorState
          message={attendanceQuery.error.message}
          onRetry={() => void attendanceQuery.refetch()}
        />
      ) : attendanceQuery.isLoading ? (
        <TableSkeleton rows={6} columns={7} />
      ) : (
        <>
          <DataTable
            caption="Attendance history"
            columns={columns}
            rows={attendanceQuery.data?.items ?? []}
            getRowKey={(row) => row.id}
            onRowClick={(row) => setSelectedRecord(row)}
            emptyTitle="No matching visits"
            emptyDescription="Try widening your date range or clearing filters."
          />
          {(attendanceQuery.data?.total ?? 0) > 0 ? (
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={attendanceQuery.data?.total ?? 0}
              onPageChange={(nextPage) => updateParams({ page: String(nextPage) }, false)}
            />
          ) : null}
        </>
      )}

      <AttendanceDetailDrawer
        open={Boolean(selectedRecord)}
        record={selectedRecord}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setSelectedRecord(null);
        }}
        onUpdated={(updated) => setSelectedRecord(updated)}
      />
    </div>
  );
}

export default function AttendancePage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading attendance history..." />}>
      <AttendanceHistoryContent />
    </Suspense>
  );
}

