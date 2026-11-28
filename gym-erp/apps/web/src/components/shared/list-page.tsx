'use client';

import React, { useCallback, useEffect, useId, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { TableSkeleton } from '@/components/ui/skeleton';
import { DataTable, type DataTableColumn } from './data-table';
import { ErrorState } from './error-state';
import { PageHeader } from './page-header';

export interface ListFilterOption {
  value: string;
  label: string;
}

export type ListUrlParamKey =
  | 'page'
  | 'search'
  | 'status'
  | 'branch'
  | 'plan'
  | 'specialty'
  | 'trainer'
  | 'role'
  | 'organization'
  | 'muscleGroup'
  | 'difficulty'
  | 'goal'
  | 'type'
  | 'branchScope';

export type ListFilterParamKey =
  | 'status'
  | 'branch'
  | 'plan'
  | 'specialty'
  | 'trainer'
  | 'role'
  | 'organization'
  | 'muscleGroup'
  | 'difficulty'
  | 'goal'
  | 'type'
  | 'branchScope';

export interface ListFilterConfig {
  paramKey: ListFilterParamKey;
  label: string;
  allLabel: string;
  options: readonly ListFilterOption[];
  hidden?: boolean;
  disabled?: boolean;
  lockedValue?: string;
}

export interface ListPageUrlState {
  page: number;
  pageSize: number;
  search: string;
  status: string;
  branch: string;
  plan: string;
  specialty: string;
  trainer: string;
  role: string;
  organization: string;
  muscleGroup: string;
  difficulty: string;
  goal: string;
  type: string;
  branchScope: string;
  hasBranchParam: boolean;
}

export function useListUrlState(defaultPageSize = 20): {
  state: ListPageUrlState;
  setParam: (key: ListUrlParamKey, value: string | null) => void;
} {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();

  const rawPage = Number(searchParams.get('page') ?? '1');
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const search = searchParams.get('search') ?? '';
  const status = searchParams.get('status') ?? '';
  const plan = searchParams.get('plan') ?? '';
  const specialty = searchParams.get('specialty') ?? '';
  const trainer = searchParams.get('trainer') ?? '';
  const role = searchParams.get('role') ?? '';
  const organization = searchParams.get('organization') ?? '';
  const muscleGroup = searchParams.get('muscleGroup') ?? '';
  const difficulty = searchParams.get('difficulty') ?? '';
  const goal = searchParams.get('goal') ?? '';
  const type = searchParams.get('type') ?? '';
  const branchScope = searchParams.get('branchScope') ?? '';
  const hasBranchParam = searchParams.has('branch');
  const branch = searchParams.get('branch') ?? '';

  const setParam = useCallback(
    (key: ListUrlParamKey, value: string | null) => {
      const next = new URLSearchParams(searchParams.toString());
      if (key !== 'page') {
        next.delete('page');
      }
      if (value === null || (key !== 'branch' && value.trim() === '') || (key === 'page' && value === '1')) {
        next.delete(key);
      } else {
        next.set(key, value);
      }
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  return {
    state: {
      page,
      pageSize: defaultPageSize,
      search,
      status,
      branch,
      plan,
      specialty,
      trainer,
      role,
      organization,
      muscleGroup,
      difficulty,
      goal,
      type,
      branchScope,
      hasBranchParam,
    },
    setParam,
  };
}

export interface ListPageProps<T> {
  title: string;
  description?: string;
  headerActions?: React.ReactNode;
  searchPlaceholder?: string;
  searchLabel?: string;
  urlState: ListPageUrlState;
  onParamChange: (key: ListUrlParamKey, value: string | null) => void;
  filters?: readonly ListFilterConfig[];
  tableCaption: string;
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  total: number;
  getRowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  isLoading: boolean;
  isFetching?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
}

export function ListPage<T>({
  title,
  description,
  headerActions,
  searchPlaceholder = 'Search...',
  searchLabel = 'Search',
  urlState,
  onParamChange,
  filters = [],
  tableCaption,
  columns,
  rows,
  total,
  getRowKey,
  onRowClick,
  isLoading,
  isFetching = false,
  errorMessage,
  onRetry,
  emptyTitle,
  emptyDescription,
}: ListPageProps<T>) {
  const searchInputId = useId();
  const [searchDraft, setSearchDraft] = useState(urlState.search);

  useEffect(() => {
    setSearchDraft(urlState.search);
  }, [urlState.search]);

  useEffect(() => {
    if (searchDraft === urlState.search) return;
    const timer = setTimeout(() => {
      onParamChange('search', searchDraft.trim() ? searchDraft : null);
    }, 300);
    return () => clearTimeout(timer);
  }, [onParamChange, searchDraft, urlState.search]);

  const visibleFilters = filters.filter((f) => !f.hidden);

  return (
    <div className="space-y-4">
      <PageHeader title={title} description={description} actions={headerActions} />

      <search className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-col gap-3 md:flex-row md:items-end">
          <div className="flex-1">
            <label htmlFor={searchInputId} className="mb-1 block text-xs font-medium text-slate-600">
              {searchLabel}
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
                placeholder={searchPlaceholder}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="pl-9"
              />
            </div>
          </div>

          {visibleFilters.map((filter) => {
            const currentValue =
              filter.lockedValue !== undefined
                ? filter.lockedValue
                : urlState[filter.paramKey];

            return (
              <div key={filter.paramKey} className="w-full md:w-52">
                <label
                  htmlFor={`filter-${filter.paramKey}`}
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  {filter.label}
                </label>
                <Select
                  id={`filter-${filter.paramKey}`}
                  name={filter.paramKey}
                  disabled={filter.disabled}
                  value={currentValue}
                  onChange={(event) =>
                    onParamChange(
                      filter.paramKey,
                      event.target.value === ''
                        ? filter.paramKey === 'branch'
                          ? ''
                          : null
                        : event.target.value,
                    )
                  }
                >
                  <option value="">{filter.allLabel}</option>
                  {filter.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </div>
            );
          })}
        </div>
      </search>

      {errorMessage ? (
        <ErrorState message={errorMessage} onRetry={onRetry} />
      ) : isLoading ? (
        <TableSkeleton rows={6} columns={columns.length} />
      ) : (
        <div className="space-y-4">
          <div className="relative">
            {isFetching ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden rounded-t-xl bg-teal-100"
              >
                <div className="route-progress-bar h-full w-1/3 bg-teal-600" />
              </div>
            ) : null}
            <div className={isFetching ? 'opacity-65 transition-opacity' : 'transition-opacity'}>
              <DataTable
                caption={tableCaption}
                columns={columns}
                rows={rows}
                getRowKey={getRowKey}
                onRowClick={onRowClick}
                emptyTitle={emptyTitle}
                emptyDescription={emptyDescription}
              />
            </div>
          </div>
          {total > 0 ? (
            <Pagination
              page={urlState.page}
              pageSize={urlState.pageSize}
              total={total}
              onPageChange={(nextPage) => onParamChange('page', String(nextPage))}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

