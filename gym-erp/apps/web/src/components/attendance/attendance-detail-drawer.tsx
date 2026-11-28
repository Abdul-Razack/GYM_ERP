'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Textarea } from '@/components/ui/input';
import { typedApiRequest, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { canEditAttendanceNotes } from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { formatDateTime, formatStayDuration } from '@/lib/format';

type AttendanceRecord = ApiSchemas['AttendanceRecordViewDto'];
type UpdateAttendanceNotesDto = ApiSchemas['UpdateAttendanceNotesDto'];

export interface AttendanceDetailDrawerProps {
  open: boolean;
  record: AttendanceRecord | null;
  onOpenChange: (open: boolean) => void;
  onUpdated?: (updated: AttendanceRecord) => void;
}

export function AttendanceDetailDrawer({
  open,
  record,
  onOpenChange,
  onUpdated,
}: AttendanceDetailDrawerProps) {
  const { activeGym } = useActiveGym();
  const canEditNotes = canEditAttendanceNotes(activeGym?.role);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);
  const titleId = useId();
  const notesInputId = useId();

  const [notesDraft, setNotesDraft] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.setAttribute('closedby', 'closerequest');

    if (open && record) {
      setNotesDraft(record.notes ?? '');
      setSaveError(null);
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, record]);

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

  const updateNotesMutation = useMutate<
    { recordId: string; payload: UpdateAttendanceNotesDto },
    AttendanceRecord
  >({
    mutationFn: ({ recordId, payload }) =>
      typedApiRequest('/api/v1/attendance/{recordId}', {
        method: 'patch',
        params: { recordId },
        body: payload,
      }),
    invalidateKeys: [['/api/v1/attendance']],
    successMessage: 'Notes updated.',
    silentErrorToast: true,
    onSuccess: (updated) => {
      setSaveError(null);
      onUpdated?.(updated);
      onOpenChange(false);
    },
    onError: (err) => {
      setSaveError(err.message);
    },
  });

  const handleSaveNotes = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!record || !canEditNotes) return;
    setSaveError(null);
    await updateNotesMutation
      .mutateAsync({
        recordId: record.id,
        payload: { notes: notesDraft.trim() ? notesDraft.trim() : null },
      })
      .catch(() => undefined);
  };

  const isManual = record?.method === 'MANUAL';

  return (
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
                {record
                  ? `${record.memberFirstName} ${record.memberLastName}`
                  : 'Visit details'}
              </h1>
              {record ? (
                <Badge variant={record.checkOutTime ? 'neutral' : 'success'}>
                  {record.checkOutTime ? 'Checked out' : 'Still inside'}
                </Badge>
              ) : null}
            </div>
            {record ? (
              <p className="text-sm text-slate-600">
                {record.memberCode} • {record.branchName}
              </p>
            ) : null}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close panel"
            onClick={() => onOpenChange(false)}
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>

        {record ? (
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <dl className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-slate-500">Check-in time</dt>
                  <dd className="text-sm font-semibold text-slate-900">
                    {formatDateTime(record.checkInTime)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Check-out time</dt>
                  <dd className="text-sm font-semibold text-slate-900">
                    {record.checkOutTime ? formatDateTime(record.checkOutTime) : 'Still inside'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Duration</dt>
                  <dd className="text-sm text-slate-900">
                    {record.durationMinutes !== null
                      ? formatStayDuration(record.durationMinutes)
                      : 'In progress'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Method</dt>
                  <dd className="mt-0.5">
                    <Badge variant={isManual ? 'neutral' : 'success'}>
                      {isManual ? 'Manual' : 'Device'}
                    </Badge>
                  </dd>
                </div>
              </dl>
            </section>

            <section className="space-y-3">
              {saveError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
                >
                  <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                  <span>{saveError}</span>
                </div>
              ) : null}

              {canEditNotes ? (
                <form onSubmit={(event) => void handleSaveNotes(event)} className="space-y-3">
                  <FormField id={notesInputId} label="Notes">
                    {(a11y) => (
                      <Textarea
                        {...a11y}
                        name="notes"
                        rows={4}
                        value={notesDraft}
                        onChange={(event) => setNotesDraft(event.target.value)}
                        placeholder="Add front-desk notes about this visit..."
                      />
                    )}
                  </FormField>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={updateNotesMutation.isPending}
                      onClick={() => onOpenChange(false)}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" size="sm" disabled={updateNotesMutation.isPending}>
                      {updateNotesMutation.isPending ? 'Saving...' : 'Save notes'}
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="space-y-1">
                  <h2 className="text-xs font-medium text-slate-500">Notes</h2>
                  <p className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-800">
                    {record.notes ?? 'No notes recorded for this visit.'}
                  </p>
                </div>
              )}
            </section>
          </div>
        ) : null}
      </div>
    </dialog>
  );
}

