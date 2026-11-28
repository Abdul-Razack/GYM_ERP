'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { ExternalLink, Pencil, Trash2, X } from 'lucide-react';
import { CONTENT_ERROR_MESSAGES } from '@gym-erp/shared';
import { StatusBadge } from '@/components/members/member-status-badge';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { ErrorState } from '@/components/shared/error-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { typedApiRequest, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { formatDateTime } from '@/lib/format';
import { MUSCLE_GROUP_LABELS } from './content-shared';

type ExerciseView = ApiSchemas['ExerciseViewDto'];
type DeleteContentResponse = ApiSchemas['DeleteContentResponseDto'];
type UpdateExerciseDto = ApiSchemas['UpdateExerciseDto'];

export interface ExerciseDetailDrawerProps {
  exercise: ExerciseView | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canEdit: boolean;
  canDelete: boolean;
  onEditClick: (exercise: ExerciseView) => void;
}

export function ExerciseDetailDrawer({
  exercise,
  open,
  onOpenChange,
  canEdit,
  canDelete,
  onEditClick,
}: ExerciseDetailDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [inUseBlocked, setInUseBlocked] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.setAttribute('closedby', 'closerequest');
    if (open && exercise) {
      setConfirmDeleteOpen(false);
      setDeleteError(null);
      setInUseBlocked(false);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [exercise, open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onClose = () => {
      dialog.returnValue = '';
      onOpenChange(false);
    };
    const onCancel = (event: Event) => {
      event.preventDefault();
      dialog.close();
    };
    dialog.addEventListener('close', onClose);
    dialog.addEventListener('cancel', onCancel);
    return () => {
      dialog.removeEventListener('close', onClose);
      dialog.removeEventListener('cancel', onCancel);
    };
  }, [onOpenChange]);

  const deleteMutation = useMutate<string, DeleteContentResponse>({
    mutationFn: (exerciseId) =>
      typedApiRequest('/api/v1/exercises/{exerciseId}', {
        method: 'delete',
        params: { exerciseId },
      }),
    invalidateKeys: [['/api/v1/exercises']],
    successMessage: 'Exercise deleted.',
    silentErrorToast: true,
    onSuccess: () => {
      setDeleteError(null);
      setInUseBlocked(false);
      onOpenChange(false);
    },
    onError: (err) => {
      if (err.status === 409) {
        setInUseBlocked(true);
        setDeleteError(CONTENT_ERROR_MESSAGES.EXERCISE_IN_USE);
      } else {
        setInUseBlocked(false);
        setDeleteError(err.message);
      }
    },
  });

  const deactivateMutation = useMutate<{ id: string; body: UpdateExerciseDto }, ExerciseView>({
    mutationFn: ({ id, body }) =>
      typedApiRequest('/api/v1/exercises/{exerciseId}', {
        method: 'patch',
        params: { exerciseId: id },
        body,
      }),
    invalidateKeys: [['/api/v1/exercises'], ['/api/v1/workout-plans']],
    successMessage: 'Exercise marked inactive.',
    onSuccess: () => {
      setDeleteError(null);
      setInUseBlocked(false);
    },
  });

  return (
    <>
      <dialog ref={dialogRef} aria-labelledby={titleId} className="side-sheet text-slate-900 shadow-2xl">
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id={titleId} className="text-lg font-semibold text-slate-900">
                  {exercise ? exercise.name : 'Exercise details'}
                </h2>
                {exercise ? <StatusBadge kind="difficulty" status={exercise.difficulty} /> : null}
                {exercise ? (
                  <Badge variant={exercise.isActive ? 'success' : 'neutral'}>
                    {exercise.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                ) : null}
              </div>
              {exercise ? (
                <p className="mt-1 text-xs text-slate-600">
                  {MUSCLE_GROUP_LABELS[exercise.muscleGroup] ?? exercise.muscleGroup}
                  {exercise.equipment ? ` · ${exercise.equipment}` : ''}
                </p>
              ) : null}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close exercise details"
              onClick={() => onOpenChange(false)}
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </Button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {exercise ? (
              <>
                {deleteError ? (
                  <div className="space-y-2">
                    <ErrorState message={deleteError} />
                    {inUseBlocked && exercise.isActive && canEdit ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={deactivateMutation.isPending}
                        onClick={() =>
                          void deactivateMutation.mutate({
                            id: exercise.apiId,
                            body: { isActive: false },
                          })
                        }
                      >
                        {deactivateMutation.isPending ? 'Updating...' : 'Mark inactive instead'}
                      </Button>
                    ) : null}
                  </div>
                ) : null}

                {(canEdit || canDelete) ? (
                  <div className="flex flex-wrap gap-2">
                    {canEdit ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onEditClick(exercise)}
                      >
                        <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                        Edit exercise
                      </Button>
                    ) : null}
                    {canDelete ? (
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={deleteMutation.isPending}
                        onClick={() => {
                          setDeleteError(null);
                          setInUseBlocked(false);
                          setConfirmDeleteOpen(true);
                        }}
                      >
                        <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                        Delete
                      </Button>
                    ) : null}
                  </div>
                ) : null}

                <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Muscle group</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {MUSCLE_GROUP_LABELS[exercise.muscleGroup] ?? exercise.muscleGroup}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Equipment</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {exercise.equipment ?? 'None'}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-xs text-slate-500">Updated on</dt>
                    <dd className="mt-0.5 text-slate-800">{formatDateTime(exercise.updatedAt)}</dd>
                  </div>
                </dl>

                {exercise.videoUrl ? (
                  <div className="rounded-xl border border-slate-200 p-4 text-sm">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Demo video
                    </p>
                    <a
                      href={exercise.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center gap-1.5 font-medium text-teal-800 hover:underline"
                    >
                      Open exercise video
                      <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
                    </a>
                  </div>
                ) : null}

                <div className="space-y-1.5 rounded-xl border border-slate-200 p-4 text-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Summary
                  </p>
                  <p className="whitespace-pre-wrap text-slate-800">
                    {exercise.description ?? 'No summary provided.'}
                  </p>
                </div>

                <div className="space-y-1.5 rounded-xl border border-slate-200 p-4 text-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Step-by-step instructions
                  </p>
                  <p className="whitespace-pre-wrap text-slate-800">
                    {exercise.instructions ?? 'No instructions added yet.'}
                  </p>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </dialog>

      <ConfirmDialog
        open={Boolean(exercise && confirmDeleteOpen)}
        title={exercise ? `Delete ${exercise.name}?` : 'Delete exercise?'}
        description="Unused exercises are permanently removed. Exercises referenced by a workout plan cannot be deleted."
        confirmLabel="Delete exercise"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => {
          setConfirmDeleteOpen(false);
          if (exercise) {
            void deleteMutation.mutateAsync(exercise.apiId).catch(() => undefined);
          }
        }}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </>
  );
}

