'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';
import { AlertCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api/error-messages';

export function applyApiFormErrors<TValues extends FieldValues>(
  error: unknown,
  setError: UseFormReturn<TValues>['setError'],
  knownFields: readonly Path<TValues>[],
): string {
  const fieldSet = new Set<string>(knownFields as readonly string[]);

  if (error instanceof ApiError) {
    let mappedCount = 0;

    if (error.fieldErrors) {
      for (const [key, msg] of Object.entries(error.fieldErrors)) {
        if (fieldSet.has(key)) {
          setError(key as Path<TValues>, { type: 'server', message: msg });
          mappedCount++;
        }
      }
    }

    if (mappedCount === 0 && error.field && fieldSet.has(error.field)) {
      setError(error.field as Path<TValues>, { type: 'server', message: error.message });
    }

    return error.message;
  }

  return error instanceof Error && error.message.trim()
    ? error.message
    : 'Unable to save changes. Please review the form and try again.';
}

export interface FormDialogProps<TValues extends FieldValues> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  submitLabel: string;
  savingLabel?: string;
  form: UseFormReturn<TValues>;
  knownFields: readonly Path<TValues>[];
  onSubmit: (values: TValues) => Promise<void>;
  children: React.ReactNode;
}

export function FormDialog<TValues extends FieldValues>({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  savingLabel = 'Saving...',
  form,
  knownFields,
  onSubmit,
  children,
}: FormDialogProps<TValues>) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const pressedOutsideRef = useRef(false);

  const {
    handleSubmit,
    setError,
    setFocus,
    formState: { isSubmitting },
  } = form;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    dialog.setAttribute('closedby', 'closerequest');

    if (open) {
      setSubmitError(null);
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onOpenChange(false);
    };

    const handleCancel = (event: Event) => {
      event.preventDefault();
      if (!isSubmitting) {
        dialog.close();
      }
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
    };
  }, [isSubmitting, onOpenChange]);

  const handleValidSubmit = async (values: TValues) => {
    setSubmitError(null);
    try {
      await onSubmit(values);
    } catch (err) {
      const msg = applyApiFormErrors(err, setError, knownFields);
      setSubmitError(msg);
      if (err instanceof ApiError && err.field && knownFields.includes(err.field as Path<TValues>)) {
        setFocus(err.field as Path<TValues>);
      }
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onPointerDown={(event) => {
        pressedOutsideRef.current = event.target === dialogRef.current;
      }}
      onPointerUp={(event) => {
        if (pressedOutsideRef.current && event.target === dialogRef.current && !isSubmitting) {
          onOpenChange(false);
        }
        pressedOutsideRef.current = false;
      }}
      className="side-sheet shadow-2xl"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div className="space-y-1">
            <h1 id={titleId} className="text-lg font-semibold text-slate-900">
              {title}
            </h1>
            {description ? (
              <p id={descId} className="text-sm text-slate-600">
                {description}
              </p>
            ) : null}
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close panel"
            disabled={isSubmitting}
            onClick={() => onOpenChange(false)}
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>

        <form
          noValidate
          onSubmit={(event) => {
            void handleSubmit(handleValidSubmit, (fieldErrors) => {
              const firstKey = Object.keys(fieldErrors)[0] as Path<TValues> | undefined;
              if (firstKey) setFocus(firstKey);
            })(event);
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {submitError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
              >
                <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                <span>{submitError}</span>
              </div>
            ) : null}

            {children}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? savingLabel : submitLabel}
            </Button>
          </div>
        </form>
      </div>
    </dialog>
  );
}

