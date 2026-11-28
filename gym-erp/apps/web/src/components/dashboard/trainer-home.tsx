'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, Calendar, ClipboardCheck, Dumbbell } from 'lucide-react';
import { ErrorState } from '@/components/shared/error-state';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CardRowsSkeleton, Skeleton } from '@/components/ui/skeleton';
import { useList } from '@/lib/api/hooks';
import { formatDate } from '@/lib/format';

export function TrainerHome() {
  const assignmentsQuery = useList('/api/v1/trainer-assignments/me', {
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const activeAssignments = (assignmentsQuery.data ?? []).filter(
    (item) => item.status === 'ACTIVE',
  );

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="border-teal-200 bg-teal-50/40">
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">
                Active assigned members
              </p>
              {assignmentsQuery.isLoading ? (
                <Skeleton className="mt-2 h-9 w-12" />
              ) : (
                <p className="mt-2 text-3xl font-bold text-slate-900">
                  {String(activeAssignments.length)}
                </p>
              )}
            </div>
            <Dumbbell aria-hidden="true" className="h-6 w-6 text-teal-700" />
          </CardContent>
        </Card>

        <Link href="/dashboard/check-in" className="group block">
          <Card className="h-full transition-colors group-hover:border-teal-300">
            <CardContent className="flex h-full items-center justify-between p-5">
              <div>
                <p className="text-sm font-semibold text-slate-900">Member check-in</p>
                <p className="mt-1 text-xs text-slate-600">
                  Check members in or out on the floor.
                </p>
              </div>
              <ClipboardCheck aria-hidden="true" className="h-5 w-5 text-teal-700" />
            </CardContent>
          </Card>
        </Link>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle>Your active assignments</CardTitle>
          <Link
            href="/dashboard/assignments"
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
          >
            All assignments
            <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
          </Link>
        </CardHeader>
        <CardContent>
          {assignmentsQuery.isLoading ? (
            <CardRowsSkeleton rows={3} label="Loading your assignments..." />
          ) : assignmentsQuery.error ? (
            <ErrorState
              title="Could not load assignments"
              message={assignmentsQuery.error.message}
              onRetry={() => void assignmentsQuery.refetch()}
            />
          ) : activeAssignments.length === 0 ? (
            <p className="text-sm text-slate-600">No active member assignments yet.</p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {activeAssignments.map((assignment) => (
                <li
                  key={assignment.id}
                  className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {assignment.memberFirstName} {assignment.memberLastName}{' '}
                      <span className="font-normal text-slate-600">({assignment.memberCode})</span>
                    </p>
                    {assignment.notes ? (
                      <p className="mt-0.5 text-xs text-slate-600">{assignment.notes}</p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Calendar aria-hidden="true" className="h-3.5 w-3.5" />
                      Started {formatDate(assignment.startDate)}
                    </span>
                    <Badge variant="success">Active</Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

