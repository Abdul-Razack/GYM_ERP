'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function AppErrorBoundary({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Keep error details out of rendered DOM and client logs in production.
  }, []);

  return (
    <main className="mx-auto flex min-h-screen max-w-lg items-center justify-center px-6 py-12">
      <div
        role="alert"
        className="w-full space-y-4 rounded-xl border border-rose-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-2.5 text-rose-700">
          <AlertCircle aria-hidden="true" className="h-5 w-5 shrink-0" />
          <h1 className="text-lg font-semibold text-slate-900">Something went wrong</h1>
        </div>
        <p className="text-sm text-slate-600">
          We could not finish loading this page right now. Please try again.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={() => reset()}>
            Try again
          </Button>
          <Link
            href="/dashboard"
            className="inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            Back to dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}

