'use client';

import React, { useEffect, useId, useRef } from 'react';
import { Button } from '@/components/ui/button';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  confirmDisabled?: boolean;
  children?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  confirmDisabled = false,
  children,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    dialog.setAttribute('closedby', 'closerequest');

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      const result = dialog.returnValue;
      dialog.returnValue = '';
      if (result === 'confirm') {
        onConfirm();
      } else {
        onCancel();
      }
    };

    const handleCancel = (event: Event) => {
      event.preventDefault();
      dialog.close('cancel');
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
    };
  }, [onCancel, onConfirm]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white p-6 text-slate-900 shadow-xl"
    >
      <h1 id={titleId} className="text-lg font-semibold text-slate-900">
        {title}
      </h1>
      <p id={descId} className="mt-2 text-sm text-slate-600">
        {description}
      </p>
      {children ? <div className="mt-4">{children}</div> : null}
      <form method="dialog" className="mt-6 flex flex-wrap justify-end gap-2">
        {destructive ? (
          <Button type="submit" value="confirm" variant="destructive" disabled={confirmDisabled}>
            {confirmLabel}
          </Button>
        ) : null}
        <Button type="submit" value="cancel" variant="outline" autoFocus={destructive}>
          {cancelLabel}
        </Button>
        {!destructive ? (
          <Button type="submit" value="confirm" disabled={confirmDisabled} autoFocus>
            {confirmLabel}
          </Button>
        ) : null}
      </form>
    </dialog>
  );
}

