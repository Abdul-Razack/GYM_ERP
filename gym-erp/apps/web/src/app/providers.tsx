'use client';

import React, { useState } from 'react';
import { SessionProvider } from 'next-auth/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { z } from 'zod';
import { ToastProvider } from '@/components/ui/toast';
import { ApiError } from '@/lib/api/error-messages';
import { AuthSessionProvider } from '@/lib/auth/session-context';

// Disable Zod v4 JIT codegen (new Function) so strict CSP triggers zero script-src eval violations.
z.config({ jitless: true });

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            retry: (failureCount, error) =>
              error instanceof ApiError &&
              (error.status === 401 ||
                error.status === 403 ||
                error.status === 404 ||
                error.status === 422 ||
                error.status === 429)
                ? false
                : failureCount < 2,
          },
        },
      }),
  );

  const inner = (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthSessionProvider>{children}</AuthSessionProvider>
      </ToastProvider>
    </QueryClientProvider>
  );

  if (process.env.NEXT_PUBLIC_AUTH_MODE !== 'dev') {
    return <SessionProvider basePath="/api/auth">{inner}</SessionProvider>;
  }

  return inner;
}
