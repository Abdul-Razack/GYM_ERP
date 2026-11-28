'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { pickCurrentPlanVersion } from '@/components/plans/plan-form-dialog';
import { FormDialog } from '@/components/shared/form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { typedApiRequest, useList, useMutate } from '@/lib/api/hooks';
import { useToast } from '@/components/ui/toast';
import { canCreateInvoiceOrPayment } from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import type { ApiSchemas } from '@/lib/api/types';
import {
  addDaysToDateInput,
  formatDate,
  formatMoney,
  getTodayIstDateInput,
} from '@/lib/format';

type MemberRecord = ApiSchemas['MemberViewDto'];
type BranchRecord = ApiSchemas['BranchViewDto'];
type PlanRecord = ApiSchemas['PlanViewDto'];
type PlanVersionRecord = ApiSchemas['PlanVersionViewDto'];
type SubscriptionRecord = ApiSchemas['SubscriptionViewDto'];
type CreateSubscriptionDto = ApiSchemas['CreateSubscriptionDto'];

interface ActivePlanChoice {
  plan: PlanRecord;
  version: PlanVersionRecord;
}

const subscriptionFormSchema = z.object({
  memberId: z.string().trim().min(1, 'Please select a member.'),
  planVersionId: z.string().trim().min(1, 'Please select a plan.'),
  branchId: z.string(),
  startDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid start date.'),
  status: z.enum(['ACTIVE', 'PENDING']),
  notes: z.string().trim(),
});

type SubscriptionFormValues = z.infer<typeof subscriptionFormSchema>;

const KNOWN_SUBSCRIPTION_FIELDS: readonly Path<SubscriptionFormValues>[] = [
  'memberId',
  'planVersionId',
  'branchId',
  'startDate',
  'status',
  'notes',
];

export interface SubscriptionFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branches: readonly BranchRecord[];
  isBranchScoped: boolean;
  scopedBranchId: string | null;
  defaultBranchId?: string | null;
  lockedMember?: MemberRecord | null;
  initialPlanId?: string | null;
  initialStartDate?: string | null;
  titleOverride?: string;
  onSaved?: (saved: SubscriptionRecord) => void;
  onCreateInvoice?: (saved: SubscriptionRecord) => void;
}

export function SubscriptionFormDialog({
  open,
  onOpenChange,
  branches,
  isBranchScoped,
  scopedBranchId,
  defaultBranchId,
  lockedMember,
  initialPlanId,
  initialStartDate,
  titleOverride,
  onSaved,
  onCreateInvoice,
}: SubscriptionFormDialogProps) {
  const { activeGym } = useActiveGym();
  const { showToast } = useToast();
  const canOfferInvoiceAction = Boolean(onCreateInvoice && canCreateInvoiceOrPayment(activeGym?.role));
  const idPrefix = useId();
  const [memberSearchInput, setMemberSearchInput] = useState('');
  const [debouncedMemberSearch, setDebouncedMemberSearch] = useState('');
  const lastAutoSyncedMemberRef = useRef<string>('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedMemberSearch(memberSearchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [memberSearchInput]);

  const initialBranch = useMemo(() => {
    if (isBranchScoped && scopedBranchId) return scopedBranchId;
    if (lockedMember) return lockedMember.branchId ?? '';
    return defaultBranchId ?? '';
  }, [defaultBranchId, isBranchScoped, lockedMember, scopedBranchId]);

  const form = useForm<SubscriptionFormValues>({
    resolver: zodResolver(subscriptionFormSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      memberId: lockedMember?.id ?? '',
      planVersionId: '',
      branchId: initialBranch,
      startDate: initialStartDate || getTodayIstDateInput(),
      status: 'ACTIVE',
      notes: '',
    },
  });

  const membersQuery = useList('/api/v1/members', {
    query: {
      status: 'ACTIVE',
      search: debouncedMemberSearch || undefined,
      branchId: isBranchScoped ? (scopedBranchId ?? undefined) : undefined,
      limit: 50,
      offset: 0,
    },
    branchIdOverride: isBranchScoped ? (scopedBranchId ?? null) : null,
    enabled: open && !lockedMember,
  });

  const plansQuery = useList('/api/v1/plans', {
    query: { isActive: true, limit: 100, offset: 0 },
    enabled: open,
  });

  const activePlanChoices = useMemo<ActivePlanChoice[]>(() => {
    const list: ActivePlanChoice[] = [];
    for (const plan of plansQuery.data?.items ?? []) {
      const current = pickCurrentPlanVersion(plan);
      if (plan.isActive && current && current.isActive) {
        list.push({ plan, version: current });
      }
    }
    return list;
  }, [plansQuery.data]);

  const members = useMemo(
    () => membersQuery.data?.items ?? [],
    [membersQuery.data?.items],
  );
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  useEffect(() => {
    if (!open) return;
    setMemberSearchInput('');
    setDebouncedMemberSearch('');
    lastAutoSyncedMemberRef.current = lockedMember?.id ?? '';

    form.reset({
      memberId: lockedMember?.id ?? '',
      planVersionId: '',
      branchId: initialBranch,
      startDate: initialStartDate || getTodayIstDateInput(),
      status: 'ACTIVE',
      notes: '',
    });
  }, [form, initialBranch, initialStartDate, lockedMember, open]);

  useEffect(() => {
    if (!open || !initialPlanId) return;
    if (form.getValues('planVersionId')) return;
    const matchedChoice = activePlanChoices.find((choice) => choice.plan.id === initialPlanId);
    if (matchedChoice) {
      form.setValue('planVersionId', matchedChoice.version.id, { shouldValidate: false });
    }
  }, [activePlanChoices, form, initialPlanId, open]);

  const watchedMemberId = form.watch('memberId');
  const watchedPlanVersionId = form.watch('planVersionId');
  const watchedStartDate = form.watch('startDate');

  useEffect(() => {
    if (!open || lockedMember || isBranchScoped) return;
    if (!watchedMemberId || watchedMemberId === lastAutoSyncedMemberRef.current) return;
    lastAutoSyncedMemberRef.current = watchedMemberId;
    const selectedMember = memberById.get(watchedMemberId);
    if (selectedMember) {
      form.setValue('branchId', selectedMember.branchId ?? '', { shouldValidate: false });
    }
  }, [form, isBranchScoped, lockedMember, memberById, open, watchedMemberId]);

  const selectedPlanChoice = useMemo(
    () => activePlanChoices.find((choice) => choice.version.id === watchedPlanVersionId) ?? null,
    [activePlanChoices, watchedPlanVersionId],
  );

  const calculatedEndDateYmd = useMemo(() => {
    if (!selectedPlanChoice || !/^\d{4}-\d{2}-\d{2}$/.test(watchedStartDate)) {
      return '';
    }
    return addDaysToDateInput(watchedStartDate, selectedPlanChoice.version.durationDays);
  }, [selectedPlanChoice, watchedStartDate]);

  const createSubscriptionMutation = useMutate<CreateSubscriptionDto, SubscriptionRecord>({
    mutationFn: (payload) =>
      typedApiRequest('/api/v1/subscriptions', {
        method: 'post',
        body: payload,
      }),
    invalidateKeys: [
      ['/api/v1/subscriptions'],
      ['/api/v1/members'],
      ['/api/v1/members/{memberId}'],
    ],
    successMessage: 'Subscription created.',
    silentSuccessToast: canOfferInvoiceAction,
    silentErrorToast: true,
    onSuccess: (saved) => {
      onOpenChange(false);
      if (canOfferInvoiceAction && onCreateInvoice) {
        showToast({
          variant: 'success',
          title: 'Subscription created.',
          action: {
            label: 'Create invoice',
            onClick: () => onCreateInvoice(saved),
          },
        });
      }
      onSaved?.(saved);
    },
  });

  const handleSubmit = async (values: SubscriptionFormValues) => {
    const resolvedBranchId =
      isBranchScoped && scopedBranchId
        ? scopedBranchId
        : values.branchId.trim()
          ? values.branchId.trim()
          : null;

    const payload: CreateSubscriptionDto = {
      memberId: values.memberId,
      planVersionId: values.planVersionId,
      branchId: resolvedBranchId,
      startDate: `${values.startDate}T00:00:00.000Z`,
      status: values.status,
      notes: values.notes.trim() ? values.notes.trim() : null,
    };

    await createSubscriptionMutation.mutateAsync(payload);
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={titleOverride ?? 'Add subscription'}
      description="Assign an active membership plan to a member and lock in its rate."
      submitLabel="Create subscription"
      savingLabel="Creating..."
      form={form}
      knownFields={KNOWN_SUBSCRIPTION_FIELDS}
      onSubmit={handleSubmit}
    >
      <div className="space-y-4">
        {lockedMember ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
            <p className="text-xs font-medium text-slate-500">Member</p>
            <p className="font-semibold text-slate-900">
              {lockedMember.firstName} {lockedMember.lastName} ({lockedMember.memberCode})
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <FormField
              id={`${idPrefix}-memberSearch`}
              label="Find member"
              hint="Filter active members by name, phone, or member code."
            >
              {(a11y) => (
                <Input
                  {...a11y}
                  type="search"
                  value={memberSearchInput}
                  onChange={(event) => setMemberSearchInput(event.target.value)}
                  placeholder="Search active members..."
                />
              )}
            </FormField>

            <FormField
              id={`${idPrefix}-memberId`}
              label="Member"
              required
              error={form.formState.errors.memberId?.message}
            >
              {(a11y) => (
                <Select {...a11y} {...form.register('memberId')}>
                  <option value="">
                    {membersQuery.isLoading ? 'Loading members...' : 'Select a member'}
                  </option>
                  {members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.firstName} {member.lastName} ({member.memberCode})
                    </option>
                  ))}
                </Select>
              )}
            </FormField>
          </div>
        )}

        <FormField
          id={`${idPrefix}-planVersionId`}
          label="Membership plan"
          required
          error={form.formState.errors.planVersionId?.message}
        >
          {(a11y) => (
            <Select {...a11y} {...form.register('planVersionId')}>
              <option value="">
                {plansQuery.isLoading ? 'Loading active plans...' : 'Select a plan'}
              </option>
              {activePlanChoices.map(({ plan, version }) => (
                <option key={version.id} value={version.id}>
                  {plan.name} — {formatMoney(version.price, version.currency)} / {version.durationDays} days (v
                  {version.version})
                </option>
              ))}
            </Select>
          )}
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id={`${idPrefix}-startDate`}
            label="Start date"
            required
            error={form.formState.errors.startDate?.message}
          >
            {(a11y) => <Input {...a11y} type="date" {...form.register('startDate')} />}
          </FormField>

          <FormField
            id={`${idPrefix}-status`}
            label="Status"
            required
            error={form.formState.errors.status?.message}
          >
            {(a11y) => (
              <Select {...a11y} {...form.register('status')}>
                <option value="ACTIVE">Active</option>
                <option value="PENDING">Pending</option>
              </Select>
            )}
          </FormField>
        </div>

        <FormField
          id={`${idPrefix}-branchId`}
          label="Branch"
          hint={
            isBranchScoped
              ? 'Subscriptions for your account are scoped to your assigned branch.'
              : 'Matches the member’s assigned branch.'
          }
          error={form.formState.errors.branchId?.message}
        >
          {(a11y) => (
            <Select {...a11y} disabled={isBranchScoped} {...form.register('branchId')}>
              <option value="">Unassigned</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </Select>
          )}
        </FormField>

        {selectedPlanChoice ? (
          <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3.5 text-sm text-teal-950">
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">
              Subscription summary
            </p>
            <dl className="mt-2 grid gap-2 sm:grid-cols-3">
              <div>
                <dt className="text-xs text-teal-800">Price</dt>
                <dd className="font-semibold">
                  {formatMoney(selectedPlanChoice.version.price, selectedPlanChoice.version.currency)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-teal-800">End date</dt>
                <dd className="font-semibold">
                  {calculatedEndDateYmd
                    ? formatDate(`${calculatedEndDateYmd}T00:00:00.000Z`)
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-teal-800">Freeze budget</dt>
                <dd className="font-semibold">{selectedPlanChoice.version.maxFreezeDays} days</dd>
              </div>
            </dl>
          </div>
        ) : null}

        <FormField
          id={`${idPrefix}-notes`}
          label="Notes"
          error={form.formState.errors.notes?.message}
        >
          {(a11y) => (
            <Textarea
              {...a11y}
              placeholder="Optional notes about payment or renewal..."
              {...form.register('notes')}
            />
          )}
        </FormField>
      </div>
    </FormDialog>
  );
}
