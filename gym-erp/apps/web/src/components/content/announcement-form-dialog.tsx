'use client';

import React, { useEffect, useId } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { ANNOUNCEMENT_TYPES, AnnouncementTarget } from '@gym-erp/shared';
import { FormDialog } from '@/components/shared/form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { typedApiRequest, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { useActiveGym } from '@/lib/auth/session-context';
import {
  addDaysToDateInput,
  fromIstDateTimeLocalInput,
  getTodayIstDateInput,
  toIstDateTimeLocalInput,
} from '@/lib/format';
import { ANNOUNCEMENT_TYPE_OPTIONS } from './content-shared';

type AnnouncementView = ApiSchemas['AnnouncementViewDto'];
type CreateAnnouncementDto = ApiSchemas['CreateAnnouncementDto'];
type UpdateAnnouncementDto = ApiSchemas['UpdateAnnouncementDto'];
type BranchRecord = ApiSchemas['BranchViewDto'];

const announcementSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Title is required.')
      .max(160, 'Title must be at most 160 characters.'),
    body: z
      .string()
      .trim()
      .min(1, 'Announcement message is required.')
      .max(2000, 'Announcement message cannot exceed 2000 characters.'),
    type: z.enum(ANNOUNCEMENT_TYPES),
    branchScope: z.string().trim().min(1, 'Branch scope is required.'),
    startsAtLocal: z.string().min(1, 'Start date and time is required.'),
    endsAtLocal: z.string().min(1, 'End date and time is required.'),
    isPinned: z.boolean(),
    isActive: z.boolean(),
  })
  .superRefine((values, ctx) => {
    const startIso = fromIstDateTimeLocalInput(values.startsAtLocal);
    const endIso = fromIstDateTimeLocalInput(values.endsAtLocal);
    if (!startIso) {
      ctx.addIssue({
        code: 'custom',
        path: ['startsAtLocal'],
        message: 'Enter a valid start date and time.',
      });
    }
    if (!endIso) {
      ctx.addIssue({
        code: 'custom',
        path: ['endsAtLocal'],
        message: 'Enter a valid end date and time.',
      });
    }
    if (startIso && endIso && Date.parse(endIso) <= Date.parse(startIso)) {
      ctx.addIssue({
        code: 'custom',
        path: ['endsAtLocal'],
        message: 'End date must be after start date.',
      });
    }
  });

type AnnouncementFormValues = z.infer<typeof announcementSchema>;

const KNOWN_FIELDS: readonly Path<AnnouncementFormValues>[] = [
  'title',
  'body',
  'type',
  'branchScope',
  'startsAtLocal',
  'endsAtLocal',
  'isPinned',
  'isActive',
];

export interface AnnouncementFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  announcement?: AnnouncementView | null;
  branches: readonly BranchRecord[];
  onSaved?: (saved: AnnouncementView) => void;
}

export function AnnouncementFormDialog({
  open,
  onOpenChange,
  announcement,
  branches,
  onSaved,
}: AnnouncementFormDialogProps) {
  const isEdit = Boolean(announcement);
  const idPrefix = useId();
  const { activeGym, isBranchScoped } = useActiveGym();
  const lockedBranchId = isBranchScoped ? (activeGym?.branchId ?? '') : '';

  const form = useForm<AnnouncementFormValues>({
    resolver: zodResolver(announcementSchema),
    mode: 'onChange',
    defaultValues: {
      title: '',
      body: '',
      type: 'NOTICE',
      branchScope: lockedBranchId || 'ALL',
      startsAtLocal: toIstDateTimeLocalInput(),
      endsAtLocal: `${addDaysToDateInput(getTodayIstDateInput(), 7)}T23:59`,
      isPinned: false,
      isActive: true,
    },
  });

  useEffect(() => {
    if (!open) return;
    const defaultStart = toIstDateTimeLocalInput();
    const defaultEnd = `${addDaysToDateInput(getTodayIstDateInput(), 7)}T23:59`;

    form.reset({
      title: announcement?.title ?? '',
      body: announcement?.body ?? '',
      type: announcement?.type ?? 'NOTICE',
      branchScope: lockedBranchId || announcement?.branchScope || 'ALL',
      startsAtLocal: announcement
        ? toIstDateTimeLocalInput(announcement.startsAt)
        : defaultStart,
      endsAtLocal: announcement
        ? toIstDateTimeLocalInput(announcement.endsAt)
        : defaultEnd,
      isPinned: announcement?.isPinned ?? false,
      isActive: announcement?.isActive ?? true,
    });
  }, [announcement, form, lockedBranchId, open]);

  const watchedBody = form.watch('body') ?? '';

  const saveMutation = useMutate<AnnouncementFormValues, AnnouncementView>({
    mutationFn: async (values) => {
      const startsAt =
        fromIstDateTimeLocalInput(values.startsAtLocal) ?? new Date().toISOString();
      const endsAt =
        fromIstDateTimeLocalInput(values.endsAtLocal) ??
        new Date(Date.now() + 86_400_000).toISOString();

      const payload: CreateAnnouncementDto = {
        title: values.title.trim(),
        body: values.body.trim(),
        type: values.type,
        target: AnnouncementTarget.ALL,
        branchScope: lockedBranchId || values.branchScope.trim(),
        startsAt,
        endsAt,
        isPinned: values.isPinned,
        isActive: values.isActive,
      };

      if (!isEdit || !announcement) {
        return typedApiRequest('/api/v1/announcements', { method: 'post', body: payload });
      }

      const updateBody: UpdateAnnouncementDto = payload;
      return typedApiRequest('/api/v1/announcements/{announcementId}', {
        method: 'patch',
        params: { announcementId: announcement.apiId },
        body: updateBody,
      });
    },
    invalidateKeys: [['/api/v1/announcements']],
    successMessage: isEdit ? 'Announcement updated.' : 'Announcement created.',
    silentErrorToast: true,
    onSuccess: (saved) => {
      onOpenChange(false);
      onSaved?.(saved);
    },
  });

  const handleSubmit = async (values: AnnouncementFormValues) => {
    await saveMutation.mutateAsync(values);
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? 'Edit announcement' : 'Add announcement'}
      description={
        isEdit
          ? 'Update announcement timing, message, or pin visibility.'
          : 'Publish a notice, offer, or event for your gym staff dashboard.'
      }
      submitLabel={isEdit ? 'Save changes' : 'Create announcement'}
      savingLabel={isEdit ? 'Saving...' : 'Creating...'}
      form={form}
      knownFields={KNOWN_FIELDS}
      onSubmit={handleSubmit}
    >
      <div className="space-y-4">
        <FormField
          id={`${idPrefix}-title`}
          label="Title"
          required
          error={form.formState.errors.title?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              placeholder="e.g. Sunday Deep Clean Schedule"
              {...form.register('title')}
            />
          )}
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id={`${idPrefix}-type`}
            label="Type"
            required
            error={form.formState.errors.type?.message}
          >
            {(a11y) => (
              <Select {...a11y} {...form.register('type')}>
                {ANNOUNCEMENT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-branchScope`}
            label="Branch"
            required
            hint={
              isBranchScoped
                ? 'Branch-scoped managers can only post for their assigned branch.'
                : undefined
            }
            error={form.formState.errors.branchScope?.message}
          >
            {(a11y) => (
              <Select
                {...a11y}
                disabled={isBranchScoped}
                {...form.register('branchScope')}
              >
                {!isBranchScoped ? <option value="ALL">All branches</option> : null}
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        </div>

        <FormField
          id={`${idPrefix}-body`}
          label="Message"
          required
          hint={`${watchedBody.length} / 2000 characters`}
          error={form.formState.errors.body?.message}
        >
          {(a11y) => (
            <Textarea
              {...a11y}
              rows={4}
              placeholder="Write plain-text announcement details..."
              {...form.register('body')}
            />
          )}
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id={`${idPrefix}-startsAtLocal`}
            label="Starts (Asia/Kolkata)"
            required
            error={form.formState.errors.startsAtLocal?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="datetime-local"
                {...form.register('startsAtLocal')}
              />
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-endsAtLocal`}
            label="Ends (Asia/Kolkata)"
            required
            error={form.formState.errors.endsAtLocal?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="datetime-local"
                {...form.register('endsAtLocal')}
              />
            )}
          </FormField>
        </div>

        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-900">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 text-teal-700"
              {...form.register('isPinned')}
            />
            Pin to top of announcements
          </label>
          <label className="flex items-center gap-2 text-sm font-medium text-slate-900">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 text-teal-700"
              {...form.register('isActive')}
            />
            Active
          </label>
        </div>
      </div>
    </FormDialog>
  );
}

