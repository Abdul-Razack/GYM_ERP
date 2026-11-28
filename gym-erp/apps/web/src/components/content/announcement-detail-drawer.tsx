'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Pencil, Pin, Trash2, X } from 'lucide-react';
import { StatusBadge } from '@/components/members/member-status-badge';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { ErrorState } from '@/components/shared/error-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { typedApiRequest, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { formatDateTime } from '@/lib/format';
import { isAnnouncementLiveNow } from './content-shared';

type AnnouncementView = ApiSchemas['AnnouncementViewDto'];
type DeleteContentResponse = ApiSchemas['DeleteContentResponseDto'];

export interface AnnouncementDetailDrawerProps {
  announcement: AnnouncementView | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canModify: boolean;
  onEditClick: (announcement: AnnouncementView) => void;
}

export function AnnouncementDetailDrawer({
  announcement,
  open,
  onOpenChange,
  canModify,
  onEditClick,
}: AnnouncementDetailDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.setAttribute('closedby', 'closerequest');
    if (open && announcement) {
      setConfirmDeleteOpen(false);
      setDeleteError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [announcement, open]);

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
    mutationFn: (announcementId) =>
      typedApiRequest('/api/v1/announcements/{announcementId}', {
        method: 'delete',
        params: { announcementId },
      }),
    invalidateKeys: [['/api/v1/announcements']],
    successMessage: 'Announcement deleted.',
    silentErrorToast: true,
    onSuccess: () => {
      setDeleteError(null);
      onOpenChange(false);
    },
    onError: (err) => setDeleteError(err.message),
  });

  const liveNow = announcement ? isAnnouncementLiveNow(announcement) : false;

  return (
    <>
      <dialog ref={dialogRef} aria-labelledby={titleId} className="side-sheet text-slate-900 shadow-2xl">
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id={titleId} className="text-lg font-semibold text-slate-900">
                  {announcement ? announcement.title : 'Announcement'}
                </h2>
                {announcement ? (
                  <StatusBadge kind="announcementType" status={announcement.type} />
                ) : null}
                {liveNow ? <Badge variant="success">Live now</Badge> : null}
                {announcement?.isPinned ? (
                  <Badge variant="warning">
                    <Pin aria-hidden="true" className="mr-1 h-3 w-3" />
                    Pinned
                  </Badge>
                ) : null}
              </div>
              {announcement ? (
                <p className="mt-1 text-xs text-slate-600">
                  {announcement.branchScope === 'ALL'
                    ? 'All branches'
                    : (announcement.branchName ?? 'Assigned branch')}
                </p>
              ) : null}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close announcement details"
              onClick={() => onOpenChange(false)}
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </Button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {announcement ? (
              <>
                {deleteError ? <ErrorState message={deleteError} /> : null}

                {canModify ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onEditClick(announcement)}
                    >
                      <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                      Edit announcement
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={deleteMutation.isPending}
                      onClick={() => {
                        setDeleteError(null);
                        setConfirmDeleteOpen(true);
                      }}
                    >
                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                      Delete
                    </Button>
                  </div>
                ) : null}

                <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Branch</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {announcement.branchScope === 'ALL'
                        ? 'All branches'
                        : (announcement.branchName ?? 'Branch')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Status</dt>
                    <dd className="mt-0.5">
                      <Badge variant={announcement.isActive ? 'success' : 'neutral'}>
                        {announcement.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Starts</dt>
                    <dd className="mt-0.5 text-slate-800">{formatDateTime(announcement.startsAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Ends</dt>
                    <dd className="mt-0.5 text-slate-800">{formatDateTime(announcement.endsAt)}</dd>
                  </div>
                </dl>

                <div className="space-y-1.5 rounded-xl border border-slate-200 p-4 text-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Message
                  </p>
                  <p className="whitespace-pre-wrap text-slate-800">{announcement.body}</p>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </dialog>

      <ConfirmDialog
        open={Boolean(announcement && confirmDeleteOpen)}
        title={announcement ? `Delete "${announcement.title}"?` : 'Delete announcement?'}
        description="This announcement will be permanently deleted."
        confirmLabel="Delete announcement"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => {
          setConfirmDeleteOpen(false);
          if (announcement) {
            void deleteMutation.mutateAsync(announcement.apiId).catch(() => undefined);
          }
        }}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </>
  );
}

