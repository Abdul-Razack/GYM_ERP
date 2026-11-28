'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PlatformRole } from '@gym-erp/shared';
import { ErrorState } from '@/components/shared/error-state';
import { AuthCardSkeleton, Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { useSession } from '@/lib/auth/session-context';

function DevLoginFormFallback() {
  return (
    <div aria-hidden="true" className="space-y-4">
      <div className="space-y-1.5">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-12 w-full rounded-lg" />
      </div>
      <div className="space-y-1.5">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-12 w-full rounded-lg" />
        <Skeleton className="h-3 w-64 max-w-full" />
      </div>
      <Skeleton className="h-11 w-full rounded-lg" />
      <div className="border-t border-slate-200 pt-3">
        <Skeleton className="mx-auto mb-2 h-3.5 w-52" />
        <Skeleton className="h-10 w-full rounded-lg" />
      </div>
    </div>
  );
}

const DevLoginForm =
  process.env.NEXT_PUBLIC_AUTH_MODE === 'dev'
    ? dynamic(() => import('@/components/auth/dev-login-form').then((mod) => mod.DevLoginForm), {
        ssr: false,
        loading: () => <DevLoginFormFallback />,
      })
    : null;

function mapAuthCallbackQueryError(code: string | null): string | null {
  if (!code) return null;
  if (code === 'AccessDenied') {
    return 'No account found for this email. Ask your gym owner to add you.';
  }
  return 'Sign in could not be completed. Please try again.';
}

export default function LoginPage() {
  const router = useRouter();
  const {
    isAuthenticated,
    isLoading,
    isSuperAdmin,
    error: sessionError,
    onboardingCandidate,
    signIn,
    signInWithGoogle,
  } = useSession();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [oauthSubmitting, setOauthSubmitting] = useState(false);

  const isDevMode = process.env.NEXT_PUBLIC_AUTH_MODE === 'dev';

  useEffect(() => {
    const queryErr = mapAuthCallbackQueryError(
      new URLSearchParams(window.location.search).get('error'),
    );
    if (queryErr) {
      setSubmitError(queryErr);
    }
  }, []);

  useEffect(() => {
    if (isLoading) return;
    if (isAuthenticated) {
      router.replace(isSuperAdmin ? '/admin' : '/dashboard');
    }
  }, [isAuthenticated, isLoading, isSuperAdmin, router]);

  const onDevSubmit = async (userId: string) => {
    setSubmitError(null);
    try {
      const payload = await signIn(userId);
      router.replace(
        payload.user.platformRole === PlatformRole.SUPER_ADMIN ? '/admin' : '/dashboard',
      );
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim()
          ? err.message
          : 'Sign in failed. Check the selected account and try again.';
      setSubmitError(message);
    }
  };

  const handleGoogleSignIn = async () => {
    setSubmitError(null);
    setOauthSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setOauthSubmitting(false);
      setSubmitError(
        err instanceof Error && err.message.trim()
          ? err.message
          : 'Unable to start Google sign-in right now.',
      );
    }
  };

  if (isLoading || isAuthenticated) {
    return <AuthCardSkeleton label="Checking your session..." />;
  }

  const visibleError = submitError ?? sessionError;
  const showRegisterSuggestion =
    !isDevMode &&
    Boolean(
      onboardingCandidate ||
        (visibleError && visibleError.toLowerCase().includes('no account found')),
    );

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-sm font-bold text-white">
              G
            </span>
            <div>
              <h1 className="text-xl font-bold text-slate-900">Sign in to GymERP</h1>
              <p className="text-xs text-slate-600">Access your gym or platform workspace</p>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {visibleError ? (
            <div className="space-y-3">
              <ErrorState
                title="Could not sign in"
                message={
                  onboardingCandidate
                    ? `No account found for ${onboardingCandidate.email}. Ask your gym owner to add you, or create a new gym workspace.`
                    : visibleError
                }
              />
              {showRegisterSuggestion ? (
                <Link
                  href="/onboarding"
                  className="inline-flex min-h-10 w-full items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-teal-800"
                >
                  Register your gym
                </Link>
              ) : null}
            </div>
          ) : null}

          {isDevMode && DevLoginForm ? (
            <DevLoginForm onSubmitUserId={onDevSubmit} />
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-slate-600">
                Sign in using the Google email already added to your gym account.
              </p>
              <Button
                type="button"
                disabled={oauthSubmitting}
                onClick={() => void handleGoogleSignIn()}
                className="w-full"
                size="lg"
              >
                {oauthSubmitting ? 'Redirecting to Google...' : 'Continue with Google'}
              </Button>
              <div className="border-t border-slate-200 pt-3 text-center text-sm text-slate-600">
                <span>New gym? </span>
                <Link
                  href="/onboarding"
                  className="font-medium text-teal-700 underline-offset-4 hover:underline"
                >
                  Register your gym
                </Link>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
