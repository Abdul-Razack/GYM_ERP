'use client';

import React from 'react';

export default function GlobalErrorBoundary({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="bg-slate-50 text-slate-900 antialiased">
        <main className="mx-auto flex min-h-screen max-w-lg items-center justify-center px-6 py-12">
          <div
            role="alert"
            className="w-full space-y-4 rounded-xl border border-rose-200 bg-white p-6 shadow-sm"
          >
            <h1 className="text-lg font-semibold text-slate-900">Something went wrong</h1>
            <p className="text-sm text-slate-600">
              An unexpected error interrupted the page. Please reload and try again.
            </p>
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
            >
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}

