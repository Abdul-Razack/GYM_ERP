'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertCircle, CalendarClock, Pencil, Plus, Snowflake, Trash2, X } from 'lucide-react';
import { StatusBadge } from '@/components/members/member-status-badge';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { ErrorState } from '@/components/shared/error-state';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { typedApiRequest, useMutate, useOne } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  canCreateOrFreezeSubscriptions,
  canEditSubscriptionsAndFreezes,
} from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { diffIsoDateDays, formatDate, formatMoney, toDateInputValue } from '@/lib/format';

type BranchRecord = ApiSchemas['BranchViewDto'];
type SubscriptionFreezeRecord = ApiSchemas['SubscriptionFreezeViewDto'];
type CreateSubscriptionFreezeDto = ApiSchemas['CreateSubscriptionFreezeDto'];
type UpdateSubscriptionFreezeDto = ApiSchemas['UpdateSubscriptionFreezeDto'];
type DeleteFreezeResponse = ApiSchemas['DeleteFreezeResponseDto'];

function formatFreezeErrorMessage(error: unknown, maxFreezeDays?: number): string {
  const raw = error instanceof Error ? error.message : 'Unable to update freeze window.';
  if (/Cumulative freeze days/i.test(raw)) {
    return typeof maxFreezeDays === 'number'
      ? `Total freeze days exceed the maximum ${maxFreezeDays} days allowed on this plan.`
      : 'Total freeze days exceed the plan limit.';
  }
  if (/cannot precede subscription startDate/i.test(raw)) {
    return 'Freeze start date cannot be earlier than the subscription start date.';
  }
  if (/cannot exceed subscription endDate/i.test(raw)) {
    return 'Freeze end date cannot extend past the subscription end date.';
  }
  return raw;
}

export interface SubscriptionDetailDrawerProps {
  open: boolean;
  subscriptionId: string | null;
  onOpenChange: (open: boolean) => void;
  branches: readonly BranchRecord[];
}

export function SubscriptionDetailDrawer({
  open,
  subscriptionId,
  onOpenChange,
  branches,
}: SubscriptionDetailDrawerProps) {
  const { activeGym } = useActiveGym();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const idPrefix = useId();
  const pressedOutsideRef = useRef(false);

  const canAddFreeze = canCreateOrFreezeSubscriptions(activeGym?.role);
  const canEditOrDeleteFreeze = canEditSubscriptionsAndFreezes(activeGym?.role);

  const [addFormOpen, setAddFormOpen] = useState(false);
  const [addStartDate, setAddStartDate] = useState('');
  const [addEndDate, setAddEndDate] = useState('');
  const [addReason, setAddReason] = useState('');
  const [freezeError, setFreezeError] = useState<string | null>(null);

  const [editingFreezeId, setEditingFreezeId] = useState<string | null>(null);
  const [editStartDate, setEditStartDate] = useState('');
  const [editEndDate, setEditEndDate] = useState('');
  const [editReason, setEditReason] = useState('');

  const [deletingFreeze, setDeletingFreeze] = useState<SubscriptionFreezeRecord | null>(null);

  const detailQuery = useOne('/api/v1/subscriptions/{subscriptionId}', {
    params: { subscriptionId: subscriptionId ?? '' },
    enabled: open && Boolean(subscriptionId),
  });

  const subscription = detailQuery.data;

  const branchNameById = useMemo(
    () => new Map(branches.map((branch) => [branch.id, branch.name])),
    [branches],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.setAttribute('closedby', 'closerequest');

    if (open) {
      setFreezeError(null);
      setAddFormOpen(false);
      setEditingFreezeId(null);
      setDeletingFreeze(null);
      setAddStartDate('');
      setAddEndDate('');
      setAddReason('');
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, subscriptionId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onOpenChange(false);
    };

    const handleCancel = (event: Event) => {
      event.preventDefault();
      dialog.close();
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
    };
  }, [onOpenChange]);

  const invalidateKeys = useMemo(
    () => [
      ['/api/v1/subscriptions'],
      ['/api/v1/subscriptions/{subscriptionId}'],
      ['/api/v1/members'],
      ['/api/v1/members/{memberId}'],
    ],
    [],
  );

  const addFreezeMutation = useMutate<
    { id: string; payload: CreateSubscriptionFreezeDto },
    SubscriptionFreezeRecord
  >({
    mutationFn: ({ id, payload }) =>
      typedApiRequest('/api/v1/subscriptions/{subscriptionId}/freezes', {
        method: 'post',
        params: { subscriptionId: id },
        body: payload,
      }),
    invalidateKeys,
    successMessage: 'Freeze added and end date updated.',
    silentErrorToast: true,
    onSuccess: () => {
      setFreezeError(null);
      setAddFormOpen(false);
      setAddStartDate('');
      setAddEndDate('');
      setAddReason('');
    },
    onError: (err) => {
      setFreezeError(formatFreezeErrorMessage(err, subscription?.maxFreezeDays));
    },
  });

  const updateFreezeMutation = useMutate<
    { subId: string; freezeId: string; payload: UpdateSubscriptionFreezeDto },
    SubscriptionFreezeRecord
  >({
    mutationFn: ({ subId, freezeId, payload }) =>
      typedApiRequest('/api/v1/subscriptions/{subscriptionId}/freezes/{freezeId}', {
        method: 'patch',
        params: { subscriptionId: subId, freezeId },
        body: payload,
      }),
    invalidateKeys,
    successMessage: 'Freeze updated and end date adjusted.',
    silentErrorToast: true,
    onSuccess: () => {
      setFreezeError(null);
      setEditingFreezeId(null);
    },
    onError: (err) => {
      setFreezeError(formatFreezeErrorMessage(err, subscription?.maxFreezeDays));
    },
  });

  const deleteFreezeMutation = useMutate<
    { subId: string; freezeId: string },
    DeleteFreezeResponse
  >({
    mutationFn: ({ subId, freezeId }) =>
      typedApiRequest('/api/v1/subscriptions/{subscriptionId}/freezes/{freezeId}', {
        method: 'delete',
        params: { subscriptionId: subId, freezeId },
      }),
    invalidateKeys,
    successMessage: 'Freeze deleted and end date adjusted.',
    silentErrorToast: true,
    onSuccess: () => {
      setFreezeError(null);
      setDeletingFreeze(null);
    },
    onError: (err) => {
      setDeletingFreeze(null);
      setFreezeError(formatFreezeErrorMessage(err, subscription?.maxFreezeDays));
    },
  });

  const handleAddFreezeSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!subscription) return;
    setFreezeError(null);
    if (!addStartDate || !addEndDate) {
      setFreezeError('Please enter both a freeze start date and end date.');
      return;
    }
    if (addEndDate <= addStartDate) {
      setFreezeError('Freeze end date must be after the start date.');
      return;
    }
    await addFreezeMutation
      .mutateAsync({
        id: subscription.id,
        payload: {
          startDate: addStartDate,
          endDate: addEndDate,
          reason: addReason.trim() ? addReason.trim() : null,
        },
      })
      .catch(() => undefined);
  };

  const handleEditFreezeSubmit = async (event: React.FormEvent, freezeId: string) => {
    event.preventDefault();
    if (!subscription) return;
    setFreezeError(null);
    if (!editStartDate || !editEndDate) {
      setFreezeError('Please enter both a freeze start date and end date.');
      return;
    }
    if (editEndDate <= editStartDate) {
      setFreezeError('Freeze end date must be after the start date.');
      return;
    }
    await updateFreezeMutation
      .mutateAsync({
        subId: subscription.id,
        freezeId,
        payload: {
          startDate: editStartDate,
          endDate: editEndDate,
          reason: editReason.trim() ? editReason.trim() : null,
        },
      })
      .catch(() => undefined);
  };

  const remainingFreezeDays = subscription
    ? Math.max(0, subscription.maxFreezeDays - subscription.frozenDaysUsed)
    : 0;
  const freezeEligible =
    subscription &&
    subscription.status !== 'CANCELLED' &&
    subscription.status !== 'EXPIRED';

  return (
    <>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onPointerDown={(event) => {
          pressedOutsideRef.current = event.target === dialogRef.current;
        }}
        onPointerUp={(event) => {
          if (pressedOutsideRef.current && event.target === dialogRef.current) {
            onOpenChange(false);
          }
          pressedOutsideRef.current = false;
        }}
        className="side-sheet shadow-2xl"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 id={titleId} className="text-lg font-semibold text-slate-900">
                  {subscription
                    ? `${subscription.memberFirstName} ${subscription.memberLastName}`
                    : 'Subscription details'}
                </h1>
                {subscription ? (
                  <StatusBadge kind="subscription" status={subscription.status} />
                ) : null}
              </div>
              {subscription ? (
                <p className="text-sm text-slate-600">
                  {subscription.memberCode} • {subscription.planName}
                </p>
              ) : null}
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close panel"
              onClick={() => onOpenChange(false)}
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </Button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {detailQuery.isLoading ? (
              <div className="space-y-4">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-32 w-full" />
              </div>
            ) : detailQuery.error || !subscription ? (
              <ErrorState
                message={detailQuery.error?.message ?? 'Subscription details could not be loaded.'}
                onRetry={() => void detailQuery.refetch()}
              />
            ) : (
              <>
                <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <dl className="grid gap-3.5 sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-medium text-slate-500">Plan & version</dt>
                      <dd className="text-sm font-semibold text-slate-900">
                        {subscription.planName} — {subscription.planVersionName}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-slate-500">Price snapshot</dt>
                      <dd className="text-sm font-semibold text-slate-900">
                        {formatMoney(subscription.price, subscription.currency)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-slate-500">Start date</dt>
                      <dd className="text-sm text-slate-900">{formatDate(subscription.startDate)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-slate-500">End date</dt>
                      <dd className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                        <CalendarClock aria-hidden="true" className="h-4 w-4 text-teal-700" />
                        <span>{formatDate(subscription.endDate)}</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-slate-500">Branch</dt>
                      <dd className="text-sm text-slate-900">
                        {subscription.branchId
                          ? (branchNameById.get(subscription.branchId) ?? 'Assigned branch')
                          : 'Unassigned'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-slate-500">Notes</dt>
                      <dd className="text-sm text-slate-700">{subscription.notes ?? '—'}</dd>
                    </div>
                  </dl>
                </section>

                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="flex items-center gap-1.5 text-base font-semibold text-slate-900">
                        <Snowflake aria-hidden="true" className="h-4 w-4 text-teal-700" />
                        Freezes
                      </h2>
                      <p className="text-xs text-slate-600">
                        {remainingFreezeDays} of {subscription.maxFreezeDays} freeze days remaining (
                        {subscription.frozenDaysUsed} used)
                      </p>
                    </div>

                    {canAddFreeze && freezeEligible && remainingFreezeDays > 0 && !addFormOpen ? (
                      <Button
                        size="sm"
                        onClick={() => {
                          setFreezeError(null);
                          setEditingFreezeId(null);
                          setAddFormOpen(true);
                        }}
                      >
                        <Plus aria-hidden="true" className="h-4 w-4" />
                        Freeze
                      </Button>
                    ) : null}
                  </div>

                  {freezeEligible && remainingFreezeDays <= 0 ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                      No freeze days remaining on this subscription ({subscription.frozenDaysUsed} of{' '}
                      {subscription.maxFreezeDays} days used).
                    </div>
                  ) : null}

                  {freezeError ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
                    >
                      <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                      <span>{freezeError}</span>
                    </div>
                  ) : null}

                  {canAddFreeze && addFormOpen && freezeEligible && remainingFreezeDays > 0 ? (
                    <form
                      onSubmit={(event) => void handleAddFreezeSubmit(event)}
                      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                    >
                      <p className="text-sm font-semibold text-slate-900">Add freeze window</p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <FormField id={`${idPrefix}-add-start`} label="Freeze start date" required>
                          {(a11y) => (
                            <Input
                              {...a11y}
                              type="date"
                              value={addStartDate}
                              onChange={(event) => setAddStartDate(event.target.value)}
                            />
                          )}
                        </FormField>
                        <FormField id={`${idPrefix}-add-end`} label="Freeze end date" required>
                          {(a11y) => (
                            <Input
                              {...a11y}
                              type="date"
                              value={addEndDate}
                              onChange={(event) => setAddEndDate(event.target.value)}
                            />
                          )}
                        </FormField>
                      </div>
                      <FormField id={`${idPrefix}-add-reason`} label="Reason">
                        {(a11y) => (
                          <Input
                            {...a11y}
                            placeholder="Travel, medical recovery..."
                            value={addReason}
                            onChange={(event) => setAddReason(event.target.value)}
                          />
                        )}
                      </FormField>
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={addFreezeMutation.isPending}
                          onClick={() => {
                            setAddFormOpen(false);
                            setFreezeError(null);
                          }}
                        >
                          Cancel
                        </Button>
                        <Button type="submit" size="sm" disabled={addFreezeMutation.isPending}>
                          {addFreezeMutation.isPending ? 'Saving freeze...' : 'Save freeze'}
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  {(subscription.freezes ?? []).length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
                      No freeze windows recorded on this subscription.
                    </p>
                  ) : (
                    <ul className="space-y-2.5">
                      {(subscription.freezes ?? []).map((freeze) => {
                        const days = Math.max(0, diffIsoDateDays(freeze.startDate, freeze.endDate));
                        const isEditing = editingFreezeId === freeze.id;
                        return (
                          <li
                            key={freeze.id}
                            className="rounded-xl border border-slate-200 bg-white p-3.5"
                          >
                            {isEditing ? (
                              <form
                                onSubmit={(event) => void handleEditFreezeSubmit(event, freeze.id)}
                                className="space-y-3"
                              >
                                <div className="grid gap-3 sm:grid-cols-2">
                                  <FormField
                                    id={`${idPrefix}-edit-start-${freeze.id}`}
                                    label="Edit start date"
                                    required
                                  >
                                    {(a11y) => (
                                      <Input
                                        {...a11y}
                                        type="date"
                                        value={editStartDate}
                                        onChange={(event) => setEditStartDate(event.target.value)}
                                      />
                                    )}
                                  </FormField>
                                  <FormField
                                    id={`${idPrefix}-edit-end-${freeze.id}`}
                                    label="Edit end date"
                                    required
                                  >
                                    {(a11y) => (
                                      <Input
                                        {...a11y}
                                        type="date"
                                        value={editEndDate}
                                        onChange={(event) => setEditEndDate(event.target.value)}
                                      />
                                    )}
                                  </FormField>
                                </div>
                                <FormField
                                  id={`${idPrefix}-edit-reason-${freeze.id}`}
                                  label="Edit reason"
                                >
                                  {(a11y) => (
                                    <Input
                                      {...a11y}
                                      value={editReason}
                                      onChange={(event) => setEditReason(event.target.value)}
                                    />
                                  )}
                                </FormField>
                                <div className="flex items-center justify-end gap-2">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={updateFreezeMutation.isPending}
                                    onClick={() => {
                                      setEditingFreezeId(null);
                                      setFreezeError(null);
                                    }}
                                  >
                                    Cancel
                                  </Button>
                                  <Button
                                    type="submit"
                                    size="sm"
                                    disabled={updateFreezeMutation.isPending}
                                  >
                                    {updateFreezeMutation.isPending ? 'Saving...' : 'Save freeze'}
                                  </Button>
                                </div>
                              </form>
                            ) : (
                              <div className="flex items-start justify-between gap-3">
                                <div className="space-y-0.5">
                                  <p className="text-sm font-medium text-slate-900">
                                    {formatDate(freeze.startDate)} – {formatDate(freeze.endDate)}{' '}
                                    <span className="text-xs font-normal text-slate-500">
                                      ({days} {days === 1 ? 'day' : 'days'})
                                    </span>
                                  </p>
                                  <p className="text-xs text-slate-600">
                                    {freeze.reason ? freeze.reason : 'No reason provided'}
                                  </p>
                                </div>

                                {canEditOrDeleteFreeze && freezeEligible ? (
                                  <div className="flex items-center gap-1">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      aria-label={`Edit freeze starting ${formatDate(freeze.startDate)}`}
                                      onClick={() => {
                                        setFreezeError(null);
                                        setAddFormOpen(false);
                                        setEditingFreezeId(freeze.id);
                                        setEditStartDate(toDateInputValue(freeze.startDate));
                                        setEditEndDate(toDateInputValue(freeze.endDate));
                                        setEditReason(freeze.reason ?? '');
                                      }}
                                    >
                                      <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                                      Edit
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      aria-label={`Delete freeze starting ${formatDate(freeze.startDate)}`}
                                      className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                                      onClick={() => {
                                        setFreezeError(null);
                                        setDeletingFreeze(freeze);
                                      }}
                                    >
                                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                                      Delete
                                    </Button>
                                  </div>
                                ) : null}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      </dialog>

      <ConfirmDialog
        open={Boolean(deletingFreeze)}
        title="Delete freeze window?"
        description={
          deletingFreeze
            ? `Removing the freeze from ${formatDate(deletingFreeze.startDate)} to ${formatDate(deletingFreeze.endDate)} will move the subscription end date back accordingly.`
            : ''
        }
        confirmLabel="Delete freeze"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => {
          if (!subscription || !deletingFreeze) return;
          void deleteFreezeMutation
            .mutateAsync({ subId: subscription.id, freezeId: deletingFreeze.id })
            .catch(() => undefined);
        }}
        onCancel={() => setDeletingFreeze(null)}
      />
    </>
  );
}
