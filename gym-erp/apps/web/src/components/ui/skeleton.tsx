import React from 'react';
import { cn } from '@/lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse rounded-md bg-slate-200/80 motion-reduce:animate-none',
        className,
      )}
    />
  );
}

const COLUMN_WIDTH_CLASSES = [
  'w-40',
  'w-28',
  'w-32',
  'w-20',
  'w-24',
  'w-16',
] as const;

export function TableSkeleton({
  rows = 5,
  columns = 6,
  label = 'Loading records...',
}: {
  rows?: number;
  columns?: number;
  label?: string;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="flex gap-4 border-b border-slate-200 bg-slate-50 px-4 py-3">
        {Array.from({ length: columns }).map((_, idx) => (
          <Skeleton
            key={idx}
            className={cn('h-3.5 max-w-full flex-1', COLUMN_WIDTH_CLASSES[idx % COLUMN_WIDTH_CLASSES.length])}
          />
        ))}
      </div>
      <div className="divide-y divide-slate-100">
        {Array.from({ length: rows }).map((_, rowIdx) => (
          <div key={rowIdx} className="flex items-center gap-4 px-4 py-3.5">
            {Array.from({ length: columns }).map((_, colIdx) => (
              <div key={colIdx} className="flex-1">
                <Skeleton
                  className={cn(
                    'h-4 max-w-full',
                    colIdx === 0 ? 'w-3/4' : colIdx === columns - 1 ? 'w-1/2' : 'w-2/3',
                  )}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function PageHeaderSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="mb-6 flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="space-y-2">
        <Skeleton className="h-7 w-44" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <Skeleton className="h-10 w-32 rounded-lg" />
    </div>
  );
}

export function ListPageSkeleton({
  label = 'Loading page...',
  rows = 6,
  columns = 5,
}: {
  label?: string;
  rows?: number;
  columns?: number;
}) {
  return (
    <div role="progressbar" aria-label={label} className="space-y-4">
      <PageHeaderSkeleton />
      <div
        aria-hidden="true"
        className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs"
      >
        <div className="flex flex-col gap-3 md:flex-row md:items-end">
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
          <div className="w-full space-y-1.5 md:w-52">
            <Skeleton className="h-3.5 w-14" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        </div>
      </div>
      <TableSkeleton rows={rows} columns={columns} label={label} />
    </div>
  );
}

export function DetailPageSkeleton({ label = 'Loading details...' }: { label?: string }) {
  return (
    <div role="progressbar" aria-label={label} className="space-y-6">
      <Skeleton className="h-4 w-28" />
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Skeleton className="h-12 w-12 rounded-full" />
            <div className="space-y-2">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-32" />
            </div>
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-9 w-24 rounded-lg" />
            <Skeleton className="h-9 w-24 rounded-lg" />
          </div>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-2/3" />
        </div>
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </div>
    </div>
  );
}

export function MetricGridSkeleton({
  cards = 4,
  label = 'Loading metrics...',
}: {
  cards?: number;
  label?: string;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
    >
      {Array.from({ length: cards }).map((_, idx) => (
        <div key={idx} className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="mt-3 h-8 w-20" />
          <Skeleton className="mt-2 h-3.5 w-32" />
        </div>
      ))}
    </div>
  );
}

export function CardRowsSkeleton({
  rows = 4,
  label = 'Loading items...',
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div role="progressbar" aria-label={label} className="space-y-3 py-1">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3 last:border-b-0 last:pb-0"
        >
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-48 max-w-full" />
            <Skeleton className="h-3.5 w-64 max-w-full" />
          </div>
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function FormCardSkeleton({ label = 'Loading settings...' }: { label?: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      className="rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="border-b border-slate-100 px-5 py-4">
        <Skeleton className="h-5 w-36" />
        <Skeleton className="mt-2 h-4 w-64 max-w-full" />
      </div>
      <div className="space-y-4 px-5 py-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        </div>
        <div className="space-y-2">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-20 w-full rounded-lg" />
        </div>
        <Skeleton className="h-10 w-32 rounded-lg" />
      </div>
    </div>
  );
}

export function WorkspaceShellSkeleton({
  label = 'Loading workspace...',
  navCount = 8,
}: {
  label?: string;
  navCount?: number;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      className="flex min-h-dvh flex-col bg-slate-50 text-slate-900"
    >
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-3 px-4 py-3 lg:px-6">
          <div className="flex items-center gap-2.5">
            <Skeleton className="h-8 w-8 rounded-lg" />
            <Skeleton className="h-5 w-32" />
          </div>
          <div className="flex items-center gap-3">
            <Skeleton className="hidden h-9 w-36 rounded-lg sm:block" />
            <Skeleton className="hidden h-9 w-32 rounded-lg sm:block" />
            <Skeleton className="h-8 w-24 rounded-full" />
          </div>
        </div>
      </header>
      <div className="flex w-full flex-1">
        <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block">
          <div className="space-y-2 px-3 py-4">
            {Array.from({ length: navCount }).map((_, idx) => (
              <Skeleton key={idx} className="h-10 w-full rounded-lg" />
            ))}
          </div>
        </aside>
        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-7xl">
            <ListPageSkeleton label={label} rows={5} columns={5} />
          </div>
        </main>
      </div>
    </div>
  );
}

export function AuthCardSkeleton({ label = 'Checking your session...' }: { label?: string }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 p-4">
      <div
        role="progressbar"
        aria-label={label}
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xs"
      >
        <div className="border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Skeleton className="h-8 w-8 rounded-lg" />
            <div className="space-y-1.5">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-3.5 w-48" />
            </div>
          </div>
        </div>
        <div className="space-y-4 px-5 py-5">
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-12 w-full rounded-lg" />
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-12 w-full rounded-lg" />
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
          <Skeleton className="h-11 w-full rounded-lg" />
          <div className="border-t border-slate-200 pt-3">
            <Skeleton className="mx-auto mb-2 h-3.5 w-52" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        </div>
      </div>
    </main>
  );
}

