'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Ban, CheckCircle2, Clock, LogOut, Search, Users, X } from 'lucide-react';
import { GymRole } from '@gym-erp/shared';
import { resolveCheckInMemberStatus } from '@/components/attendance/check-in-status';
import { ErrorState } from '@/components/shared/error-state';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { ApiError } from '@/lib/api/error-messages';
import { typedApiRequest, useList, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  canAccessCheckInScreen,
  canOverrideCheckInPlanWarning,
} from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import {
  formatDate,
  formatStayDuration,
  formatTime,
  getElapsedMinutesSince,
  getInitials,
} from '@/lib/format';
import { cn } from '@/lib/utils';

type MemberRecord = ApiSchemas['MemberViewDto'];
type BranchRecord = ApiSchemas['BranchViewDto'];
type AttendanceRecord = ApiSchemas['AttendanceRecordViewDto'];
type CheckInDto = ApiSchemas['CheckInDto'];
type CheckOutDto = ApiSchemas['CheckOutDto'];

export default function CheckInStationPage() {
  const router = useRouter();
  const { showToast } = useToast();
  const { activeGym, activeBranchId, isBranchScoped } = useActiveGym();

  const roleAllowed = canAccessCheckInScreen(activeGym?.role);
  const canOverride = canOverrideCheckInPlanWarning(activeGym?.role);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const searchInputId = useId();
  const branchSelectId = useId();
  const overrideNoteId = useId();
  const listboxId = useId();

  const searchInputRef = useRef<HTMLInputElement>(null);
  const checkInButtonRef = useRef<HTMLButtonElement>(null);
  const checkOutButtonRef = useRef<HTMLButtonElement>(null);
  const overrideNoteRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [stationBranchId, setStationBranchId] = useState('');
  const [searchDraft, setSearchDraft] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [selectedMember, setSelectedMember] = useState<MemberRecord | null>(null);
  const [conflictOpenTime, setConflictOpenTime] = useState<string | null>(null);
  const [overrideNote, setOverrideNote] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const branchesQuery = useList('/api/v1/branches', {
    branchIdOverride: isBranchScoped ? (activeGym?.branchId ?? null) : null,
    enabled: roleAllowed,
  });

  const branches: readonly BranchRecord[] = useMemo(
    () => branchesQuery.data ?? [],
    [branchesQuery.data],
  );

  useEffect(() => {
    if (isBranchScoped) {
      setStationBranchId(activeGym?.branchId ?? '');
      return;
    }
    setStationBranchId((prev) => {
      if (prev && branches.some((branch) => branch.id === prev)) return prev;
      if (activeBranchId && branches.some((branch) => branch.id === activeBranchId)) {
        return activeBranchId;
      }
      return branches[0]?.id ?? '';
    });
  }, [activeBranchId, activeGym?.branchId, branches, isBranchScoped]);

  const effectiveBranchId = isBranchScoped ? (activeGym?.branchId ?? '') : stationBranchId;
  const branchReady = Boolean(effectiveBranchId);

  useEffect(() => {
    if (roleAllowed) {
      searchInputRef.current?.focus();
    }
  }, [roleAllowed]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchDraft.trim());
    }, 200);
    return () => clearTimeout(timer);
  }, [searchDraft]);

  const summaryQuery = useList('/api/v1/attendance/today-summary', {
    query: { branchId: effectiveBranchId || undefined },
    branchIdOverride: effectiveBranchId || null,
    enabled: roleAllowed && branchReady,
    refetchInterval: 30_000,
  });

  const insideNowQuery = useList('/api/v1/attendance', {
    query: {
      openOnly: true,
      branchId: effectiveBranchId || undefined,
      limit: 100,
      offset: 0,
    },
    branchIdOverride: effectiveBranchId || null,
    enabled: roleAllowed && branchReady,
    refetchInterval: 30_000,
  });

  const lookupQuery = useList('/api/v1/members', {
    query: {
      search: debouncedSearch || undefined,
      branchId: isBranchScoped ? (activeGym?.branchId ?? undefined) : undefined,
      limit: 8,
      offset: 0,
    },
    branchIdOverride: isBranchScoped ? (activeGym?.branchId ?? null) : null,
    enabled: roleAllowed && debouncedSearch.length > 0,
  });

  const results = useMemo(
    () => (debouncedSearch.length > 0 ? (lookupQuery.data?.items ?? []) : []),
    [debouncedSearch.length, lookupQuery.data?.items],
  );

  useEffect(() => {
    setHighlightedIndex((prev) => {
      if (results.length === 0) return -1;
      if (prev >= results.length) return results.length - 1;
      return prev;
    });
  }, [results.length]);

  useEffect(() => {
    if (highlightedIndex >= 0) {
      optionRefs.current[highlightedIndex]?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
      });
    }
  }, [highlightedIndex]);

  const insideNowItems = useMemo(
    () => insideNowQuery.data?.items ?? [],
    [insideNowQuery.data?.items],
  );

  const openRecordByMemberId = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const record of insideNowItems) {
      map.set(record.memberId, record);
    }
    return map;
  }, [insideNowItems]);

  const refocusSearchBox = useCallback(() => {
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  }, []);

  const resetSelectionAfterSuccess = useCallback(() => {
    setSearchDraft('');
    setDebouncedSearch('');
    setHighlightedIndex(-1);
    setSelectedMember(null);
    setConflictOpenTime(null);
    setOverrideNote('');
    setActionError(null);
    refocusSearchBox();
  }, [refocusSearchBox]);

  const selectMember = useCallback((member: MemberRecord) => {
    setSelectedMember(member);
    setConflictOpenTime(null);
    setOverrideNote('');
    setActionError(null);
  }, []);

  const selectedOpenTime = useMemo(() => {
    if (!selectedMember) return null;
    return (
      conflictOpenTime ??
      selectedMember.openCheckInTime ??
      openRecordByMemberId.get(selectedMember.id)?.checkInTime ??
      null
    );
  }, [conflictOpenTime, openRecordByMemberId, selectedMember]);

  const selectedStatus = useMemo(
    () => (selectedMember ? resolveCheckInMemberStatus(selectedMember) : null),
    [selectedMember],
  );

  useEffect(() => {
    if (!selectedMember || !selectedStatus) return;
    if (selectedOpenTime) {
      checkOutButtonRef.current?.focus();
      return;
    }
    if (selectedStatus.gate === 'ok') {
      checkInButtonRef.current?.focus();
      return;
    }
    if (selectedStatus.gate === 'warning' && canOverride) {
      overrideNoteRef.current?.focus();
    }
  }, [canOverride, selectedMember, selectedOpenTime, selectedStatus]);

  const invalidateAttendanceKeys = useMemo(
    () => [
      ['/api/v1/attendance'],
      ['/api/v1/attendance/today-summary'],
      ['/api/v1/members'],
    ],
    [],
  );

  const checkInMutation = useMutate<
    { payload: CheckInDto; member: MemberRecord },
    AttendanceRecord
  >({
    mutationFn: async ({ payload, member }) => {
      const record = await typedApiRequest('/api/v1/attendance/check-in', {
        method: 'post',
        branchIdOverride: payload.branchId,
        body: payload,
      });
      showToast({
        variant: 'success',
        title: `${member.firstName} checked in at ${formatTime(record.checkInTime)}`,
      });
      resetSelectionAfterSuccess();
      return record;
    },
    invalidateKeys: invalidateAttendanceKeys,
    silentSuccessToast: true,
    silentErrorToast: true,
    onError: async (err, { member }) => {
      if (err instanceof ApiError && err.status === 409) {
        try {
          const openRes = await typedApiRequest('/api/v1/attendance', {
            method: 'get',
            branchIdOverride: null,
            query: { memberId: member.id, openOnly: true, limit: 1 },
          });
          setConflictOpenTime(openRes.items[0]?.checkInTime ?? new Date().toISOString());
          setActionError(null);
          return;
        } catch {
          setConflictOpenTime(new Date().toISOString());
          setActionError(null);
          return;
        }
      }
      setActionError(err.message);
    },
  });

  const checkOutMutation = useMutate<
    { payload: CheckOutDto; clearSelection: boolean; branchId?: string },
    AttendanceRecord
  >({
    mutationFn: async ({ payload, clearSelection, branchId }) => {
      const record = await typedApiRequest('/api/v1/attendance/check-out', {
        method: 'post',
        branchIdOverride: branchId ?? null,
        body: payload,
      });
      const mins = record.durationMinutes ?? getElapsedMinutesSince(record.checkInTime);
      showToast({
        variant: 'success',
        title: `${record.memberFirstName} checked out (${formatStayDuration(mins)})`,
      });
      if (clearSelection) {
        resetSelectionAfterSuccess();
      } else {
        if (selectedMember?.id === record.memberId) {
          setSelectedMember(null);
          setConflictOpenTime(null);
        }
        refocusSearchBox();
      }
      return record;
    },
    invalidateKeys: invalidateAttendanceKeys,
    silentSuccessToast: true,
    silentErrorToast: true,
    onError: (err) => {
      showToast({ variant: 'error', title: err.message });
    },
  });

  const handleConfirmCheckIn = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!selectedMember || !selectedStatus || !effectiveBranchId) return;
    setActionError(null);

    if (selectedStatus.gate === 'blocked') return;
    if (selectedStatus.gate === 'warning') {
      if (!canOverride) return;
      if (!overrideNote.trim()) {
        setActionError('Please enter a one-line note to allow entry on this plan status.');
        overrideNoteRef.current?.focus();
        return;
      }
    }

    await checkInMutation
      .mutateAsync({
        member: selectedMember,
        payload: {
          memberId: selectedMember.id,
          branchId: effectiveBranchId,
          method: 'MANUAL',
          notes:
            selectedStatus.gate === 'warning' && overrideNote.trim()
              ? overrideNote.trim()
              : null,
        },
      })
      .catch(() => undefined);
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setSelectedMember(null);
      setConflictOpenTime(null);
      setHighlightedIndex(-1);
      return;
    }
    if (results.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlightedIndex((prev) => (prev < 0 ? 0 : Math.min(prev + 1, results.length - 1)));
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightedIndex((prev) => (prev <= 0 ? 0 : prev - 1));
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      const idx = highlightedIndex >= 0 ? highlightedIndex : 0;
      const target = results[idx];
      if (target) {
        selectMember(target);
      }
    }
  };

  if (!activeGym || activeGym.role === GymRole.MEMBER || !roleAllowed) {
    return null;
  }

  const summary = summaryQuery.data;
  const activeOptionId =
    highlightedIndex >= 0 && results[highlightedIndex]
      ? `${listboxId}-opt-${results[highlightedIndex].id}`
      : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Check-in station"
        description="Search a member to check them in or check them out at the desk."
        actions={
          <div className="w-full sm:w-56">
            <label
              htmlFor={branchSelectId}
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Branch
            </label>
            <Select
              id={branchSelectId}
              name="stationBranch"
              disabled={isBranchScoped}
              value={effectiveBranchId}
              onChange={(event) => {
                setStationBranchId(event.target.value);
                resetSelectionAfterSuccess();
              }}
            >
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </Select>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between pt-5">
            <div>
              <p className="text-xs font-medium text-slate-500">Checked in today</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {summaryQuery.isLoading ? '—' : (summary?.totalCheckInsToday ?? 0)}
              </p>
            </div>
            <CheckCircle2 aria-hidden="true" className="h-6 w-6 text-teal-700" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between pt-5">
            <div>
              <p className="text-xs font-medium text-slate-500">Inside now</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {summaryQuery.isLoading ? '—' : (summary?.currentlyInside ?? 0)}
              </p>
            </div>
            <Users aria-hidden="true" className="h-6 w-6 text-emerald-700" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between pt-5">
            <div>
              <p className="text-xs font-medium text-slate-500">Average stay</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {summaryQuery.isLoading
                  ? '—'
                  : formatStayDuration(summary?.averageDurationMinutes)}
              </p>
            </div>
            <Clock aria-hidden="true" className="h-6 w-6 text-slate-600" />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <Card>
            <CardContent className="space-y-4 pt-5">
              <div>
                <label
                  htmlFor={searchInputId}
                  className="mb-1.5 block text-sm font-semibold text-slate-800"
                >
                  Find member
                </label>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
                  />
                  <Input
                    ref={searchInputRef}
                    id={searchInputId}
                    name="memberLookup"
                    type="search"
                    role="combobox"
                    aria-expanded={results.length > 0}
                    aria-controls={listboxId}
                    aria-activedescendant={activeOptionId}
                    aria-autocomplete="list"
                    value={searchDraft}
                    onChange={(event) => {
                      setSearchDraft(event.target.value);
                      setHighlightedIndex(-1);
                    }}
                    onKeyDown={handleSearchKeyDown}
                    placeholder="Type name, phone or member code"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="h-12 pl-11 text-base"
                  />
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  Use ↑ / ↓ arrows to pick a member and press Enter to confirm.
                </p>
              </div>

              {debouncedSearch.length > 0 ? (
                lookupQuery.isLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                  </div>
                ) : lookupQuery.error ? (
                  <ErrorState
                    message={lookupQuery.error.message}
                    onRetry={() => void lookupQuery.refetch()}
                  />
                ) : results.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
                    No matching members found for &ldquo;{debouncedSearch}&rdquo;.
                  </p>
                ) : (
                  <div
                    id={listboxId}
                    role="listbox"
                    aria-label="Member search results"
                    className="space-y-2"
                  >
                    {results.map((member, index) => {
                      const chip = resolveCheckInMemberStatus(member);
                      const isHighlighted = index === highlightedIndex;
                      const isSelected = selectedMember?.id === member.id;
                      const isInside =
                        Boolean(member.openCheckInTime) || openRecordByMemberId.has(member.id);

                      return (
                        <button
                          key={member.id}
                          id={`${listboxId}-opt-${member.id}`}
                          ref={(el) => {
                            optionRefs.current[index] = el;
                          }}
                          type="button"
                          role="option"
                          aria-selected={isHighlighted || isSelected}
                          onClick={() => selectMember(member)}
                          className={cn(
                            'flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors',
                            isHighlighted || isSelected
                              ? 'border-teal-700 bg-teal-50/70 ring-2 ring-teal-600/20'
                              : 'border-slate-200 bg-white hover:bg-slate-50',
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              aria-hidden="true"
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-700 text-sm font-bold text-white"
                            >
                              {getInitials(member.firstName, member.lastName)}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-slate-900">
                                {member.firstName} {member.lastName}{' '}
                                <span className="text-xs font-normal text-slate-500">
                                  ({member.memberCode})
                                </span>
                              </p>
                              <p className="truncate text-xs text-slate-600">
                                {member.activePlanName ?? 'No plan'}
                                {member.activeEndDate
                                  ? ` • Expires ${formatDate(member.activeEndDate)}`
                                  : ''}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {isInside ? <Badge variant="success">Inside</Badge> : null}
                            <Badge variant={chip.variant}>{chip.label}</Badge>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : null}
            </CardContent>
          </Card>

          {selectedMember && selectedStatus ? (
            <Card
              className="border-teal-200 shadow-sm"
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  resetSelectionAfterSuccess();
                }
              }}
            >
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    aria-hidden="true"
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-teal-700 text-base font-bold text-white"
                  >
                    {getInitials(selectedMember.firstName, selectedMember.lastName)}
                  </div>
                  <div>
                    <CardTitle>
                      {selectedMember.firstName} {selectedMember.lastName}
                    </CardTitle>
                    <p className="text-sm text-slate-600">
                      {selectedMember.memberCode} • {selectedMember.activePlanName ?? 'No plan'}
                      {selectedMember.activeEndDate
                        ? ` • Expires ${formatDate(selectedMember.activeEndDate)}`
                        : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Badge variant={selectedStatus.variant}>{selectedStatus.label}</Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Clear selected member"
                    onClick={resetSelectionAfterSuccess}
                  >
                    <X aria-hidden="true" className="h-4 w-4" />
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                {actionError ? <ErrorState message={actionError} /> : null}

                {selectedOpenTime ? (
                  <div className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4">
                    <p className="text-sm font-semibold text-teal-950">
                      Already checked in at {formatTime(selectedOpenTime)}
                    </p>
                    <Button
                      ref={checkOutButtonRef}
                      type="button"
                      size="lg"
                      variant="outline"
                      disabled={checkOutMutation.isPending}
                      onClick={() =>
                        void checkOutMutation
                          .mutateAsync({
                            payload: { memberId: selectedMember.id },
                            clearSelection: true,
                            branchId:
                              selectedMember.openCheckInBranchId ??
                              openRecordByMemberId.get(selectedMember.id)?.branchId ??
                              effectiveBranchId,
                          })
                          .catch(() => undefined)
                      }
                      className="w-full sm:w-auto"
                    >
                      <LogOut aria-hidden="true" className="h-4 w-4" />
                      {checkOutMutation.isPending ? 'Checking out...' : 'Check out'}
                    </Button>
                  </div>
                ) : selectedStatus.gate === 'blocked' ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
                  >
                    <Ban aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" />
                    <div>
                      <p className="font-semibold">Check-in blocked</p>
                      <p>{selectedStatus.reason}</p>
                    </div>
                  </div>
                ) : selectedStatus.gate === 'warning' ? (
                  <div className="space-y-4">
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
                    >
                      <AlertTriangle
                        aria-hidden="true"
                        className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
                      />
                      <div>
                        <p className="font-semibold">{selectedStatus.label}</p>
                        <p>{selectedStatus.reason}</p>
                      </div>
                    </div>

                    {canOverride ? (
                      <form
                        onSubmit={(event) => void handleConfirmCheckIn(event)}
                        className="space-y-3"
                      >
                        <FormField
                          id={overrideNoteId}
                          label="One-line note required to override"
                          required
                        >
                          {(a11y) => (
                            <Input
                              {...a11y}
                              ref={overrideNoteRef}
                              name="overrideNote"
                              value={overrideNote}
                              onChange={(event) => {
                                setOverrideNote(event.target.value);
                                setActionError(null);
                              }}
                              placeholder="Reason for entry (e.g. Paid cash, renewing today)"
                            />
                          )}
                        </FormField>

                        <Button
                          ref={checkInButtonRef}
                          type="submit"
                          size="lg"
                          disabled={checkInMutation.isPending || !branchReady}
                          className="w-full sm:w-auto"
                        >
                          {checkInMutation.isPending ? 'Checking in...' : 'Check in'}
                        </Button>
                      </form>
                    ) : (
                      <p className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800">
                        Cannot check in without an active plan. Ask front desk, manager, or owner
                        to override.
                      </p>
                    )}
                  </div>
                ) : (
                  <form onSubmit={(event) => void handleConfirmCheckIn(event)}>
                    <Button
                      ref={checkInButtonRef}
                      type="submit"
                      size="lg"
                      disabled={checkInMutation.isPending || !branchReady}
                      className="h-12 w-full text-base sm:w-auto sm:min-w-44"
                    >
                      {checkInMutation.isPending ? 'Checking in...' : 'Check in'}
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>

        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>Inside now</CardTitle>
            <Badge variant={insideNowItems.length > 0 ? 'success' : 'neutral'}>
              {insideNowItems.length}
            </Badge>
          </CardHeader>
          <CardContent>
            {insideNowQuery.error ? (
              <ErrorState
                message={insideNowQuery.error.message}
                onRetry={() => void insideNowQuery.refetch()}
              />
            ) : insideNowQuery.isLoading ? (
              <div className="space-y-2.5">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : insideNowItems.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
                No members currently checked in at this branch.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {insideNowItems.map((record) => {
                  const elapsed = getElapsedMinutesSince(record.checkInTime, nowMs);
                  return (
                    <li
                      key={record.id}
                      className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">
                          {record.memberFirstName} {record.memberLastName}
                        </p>
                        <p className="text-xs text-slate-600">
                          {record.memberCode} • Since {formatTime(record.checkInTime)} •{' '}
                          {formatStayDuration(elapsed)}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={checkOutMutation.isPending}
                        onClick={() =>
                          void checkOutMutation
                            .mutateAsync({
                              payload: { memberId: record.memberId },
                              clearSelection: false,
                              branchId: record.branchId,
                            })
                            .catch(() => undefined)
                        }
                      >
                        Check out
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
