'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PlatformRole } from '@gym-erp/shared';
import {
  apiClient,
  setActiveTenantHeaders,
  setUnauthorizedHandler,
} from '../api/client';
import { ApiError } from '../api/error-messages';
import {
  authProvider,
  type AccessibleGym,
  type AuthUser,
  type OnboardingCandidateInfo,
  type SessionPayload,
} from './auth-provider';
import { rememberDevUser } from './dev-auth-provider';

const ACTIVE_GYM_STORAGE_KEY = 'gymerp_active_gym_id';
const ACTIVE_BRANCH_STORAGE_KEY = 'gymerp_active_branch_id';

export interface BranchSummary {
  id: string;
  gymId: string;
  name: string;
  slug: string | null;
  status: string;
}

interface SessionContextValue {
  user: AuthUser | null;
  accessibleGyms: AccessibleGym[];
  isAuthenticated: boolean;
  isLoading: boolean;
  isSuperAdmin: boolean;
  error: string | null;
  onboardingCandidate: OnboardingCandidateInfo | null;
  clearOnboardingCandidate: () => void;
  signIn: (sessionKey: string) => Promise<SessionPayload>;
  signInWithGoogle: (callbackUrl?: string) => Promise<void>;
  completeOnboardingSignIn: (opts: { userId?: string; idToken?: string }) => Promise<SessionPayload>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

interface ActiveGymContextValue {
  activeGym: AccessibleGym | null;
  activeBranchId: string | null;
  activeBranch: BranchSummary | null;
  branches: BranchSummary[];
  branchesLoading: boolean;
  gymError: string | null;
  isBranchScoped: boolean;
  setActiveGymId: (gymId: string) => void;
  setActiveBranchId: (branchId: string | null) => void;
}

const SessionContext = createContext<SessionContextValue | undefined>(undefined);
const ActiveGymContext = createContext<ActiveGymContextValue | undefined>(undefined);

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

function readStorage(key: string): string | null {
  if (!isBrowser()) return null;
  const val = window.localStorage.getItem(key)?.trim() ?? '';
  return val.length > 0 ? val : null;
}

function writeStorage(key: string, value: string | null): void {
  if (!isBrowser()) return;
  if (value) {
    window.localStorage.setItem(key, value);
  } else {
    window.localStorage.removeItem(key);
  }
}

export function AuthSessionProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [hasAuthToken, setHasAuthToken] = useState<boolean>(false);
  const [hydrated, setHydrated] = useState<boolean>(false);
  const [authCallbackError, setAuthCallbackError] = useState<string | null>(null);
  const [onboardingCandidate, setOnboardingCandidate] = useState<OnboardingCandidateInfo | null>(null);
  const [selectedGymId, setSelectedGymId] = useState<string | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setSelectedGymId(readStorage(ACTIVE_GYM_STORAGE_KEY));
    setSelectedBranchId(readStorage(ACTIVE_BRANCH_STORAGE_KEY));

    void authProvider.resolveInitialSession().then((res) => {
      if (!active) return;
      setHasAuthToken(res.authenticated);
      setAuthCallbackError(res.error);
      setOnboardingCandidate(res.onboardingCandidate ?? null);
      setHydrated(true);
    });

    return () => {
      active = false;
    };
  }, []);

  const signOut = useCallback(async () => {
    await authProvider.signOut();
    setHasAuthToken(false);
    setSelectedGymId(null);
    setSelectedBranchId(null);
    writeStorage(ACTIVE_GYM_STORAGE_KEY, null);
    writeStorage(ACTIVE_BRANCH_STORAGE_KEY, null);
    setActiveTenantHeaders({ gymId: null, branchId: null });
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    setUnauthorizedHandler(async () => {
      await signOut();
      router.replace('/login');
    });
    return () => setUnauthorizedHandler(null);
  }, [router, signOut]);

  const sessionQuery = useQuery<SessionPayload, ApiError>({
    queryKey: ['auth', 'me', authProvider.mode, hasAuthToken],
    queryFn: () =>
      apiClient.get<SessionPayload>('/api/v1/auth/me', {
        skipTenantHeaders: true,
        skipUnauthorizedRedirect: true,
      }),
    enabled: hydrated && hasAuthToken,
    retry: false,
  });

  const user = sessionQuery.data?.user ?? null;
  const accessibleGyms = useMemo(
    () => sessionQuery.data?.accessibleGyms ?? [],
    [sessionQuery.data?.accessibleGyms],
  );

  const activeGym = useMemo<AccessibleGym | null>(() => {
    if (accessibleGyms.length === 0) return null;
    if (selectedGymId) {
      const matched = accessibleGyms.find((item) => item.gymId === selectedGymId);
      if (matched) return matched;
    }
    return accessibleGyms[0] ?? null;
  }, [accessibleGyms, selectedGymId]);

  const effectiveBranchId = useMemo<string | null>(() => {
    if (!activeGym) return null;
    if (activeGym.branchId) return activeGym.branchId;
    return selectedBranchId;
  }, [activeGym, selectedBranchId]);

  useEffect(() => {
    if (!activeGym) {
      setActiveTenantHeaders({ gymId: null, branchId: null });
      return;
    }
    writeStorage(ACTIVE_GYM_STORAGE_KEY, activeGym.gymId);
    writeStorage(ACTIVE_BRANCH_STORAGE_KEY, effectiveBranchId);
    setActiveTenantHeaders({ gymId: activeGym.gymId, branchId: effectiveBranchId });
  }, [activeGym, effectiveBranchId]);

  const branchesQuery = useQuery<BranchSummary[], ApiError>({
    queryKey: ['branches', activeGym?.gymId ?? null],
    queryFn: () =>
      apiClient.get<BranchSummary[]>('/api/v1/branches', {
        gymIdOverride: activeGym?.gymId ?? null,
        branchIdOverride: null,
      }),
    enabled: Boolean(user && user.platformRole !== PlatformRole.SUPER_ADMIN && activeGym?.gymId),
    retry: false,
  });

  const branches = useMemo(
    () => branchesQuery.data ?? [],
    [branchesQuery.data],
  );
  const activeBranch = useMemo<BranchSummary | null>(() => {
    if (!effectiveBranchId) return null;
    return branches.find((branch) => branch.id === effectiveBranchId) ?? null;
  }, [branches, effectiveBranchId]);

  useEffect(() => {
    if (!activeGym || activeGym.branchId || !selectedBranchId || branches.length === 0) {
      return;
    }
    const branchStillExists = branches.some((branch) => branch.id === selectedBranchId);
    if (!branchStillExists) {
      setSelectedBranchId(null);
      writeStorage(ACTIVE_BRANCH_STORAGE_KEY, null);
    }
  }, [activeGym, branches, selectedBranchId]);

  const setActiveGymId = useCallback(
    (gymId: string) => {
      const nextAccess = accessibleGyms.find((item) => item.gymId === gymId) ?? null;
      const nextBranch = nextAccess?.branchId ?? null;
      setSelectedGymId(gymId);
      setSelectedBranchId(nextBranch);
      writeStorage(ACTIVE_GYM_STORAGE_KEY, gymId);
      writeStorage(ACTIVE_BRANCH_STORAGE_KEY, nextBranch);
      setActiveTenantHeaders({ gymId, branchId: nextBranch });
      void queryClient.invalidateQueries({ queryKey: ['branches'] });
    },
    [accessibleGyms, queryClient],
  );

  const setActiveBranchId = useCallback(
    (branchId: string | null) => {
      if (activeGym?.branchId) return;
      const normalized = branchId && branchId.trim() !== '' ? branchId : null;
      setSelectedBranchId(normalized);
      writeStorage(ACTIVE_BRANCH_STORAGE_KEY, normalized);
      setActiveTenantHeaders({
        gymId: activeGym?.gymId ?? null,
        branchId: normalized,
      });
    },
    [activeGym],
  );

  const clearOnboardingCandidate = useCallback(() => {
    setOnboardingCandidate(null);
  }, []);

  const loadAuthenticatedWorkspace = useCallback(async (): Promise<SessionPayload> => {
    queryClient.removeQueries({ queryKey: ['auth', 'me'] });
    const payload = await queryClient.fetchQuery<SessionPayload, ApiError>({
      queryKey: ['auth', 'me', authProvider.mode, true],
      queryFn: () =>
        apiClient.get<SessionPayload>('/api/v1/auth/me', {
          skipTenantHeaders: true,
          skipUnauthorizedRedirect: true,
        }),
    });

    const primaryGym = payload.accessibleGyms[0] ?? null;
    const initialGymId = primaryGym?.gymId ?? null;
    const initialBranchId = primaryGym?.branchId ?? null;
    setSelectedGymId(initialGymId);
    setSelectedBranchId(initialBranchId);
    writeStorage(ACTIVE_GYM_STORAGE_KEY, initialGymId);
    writeStorage(ACTIVE_BRANCH_STORAGE_KEY, initialBranchId);
    setActiveTenantHeaders({ gymId: initialGymId, branchId: initialBranchId });

    if (process.env.NEXT_PUBLIC_AUTH_MODE === 'dev' && authProvider.mode === 'dev') {
      rememberDevUser({
        id: payload.user.id,
        label: payload.user.name,
        roleLabel:
          payload.user.platformRole === PlatformRole.SUPER_ADMIN
            ? 'Platform Admin'
            : primaryGym?.role ?? 'User',
      });
    }

    return payload;
  }, [queryClient]);

  const signIn = useCallback(
    async (sessionKey: string): Promise<SessionPayload> => {
      setAuthCallbackError(null);
      setOnboardingCandidate(null);
      await authProvider.signInWithKey(sessionKey);
      setHasAuthToken(true);
      try {
        return await loadAuthenticatedWorkspace();
      } catch (err) {
        await authProvider.signOut();
        setHasAuthToken(false);
        setActiveTenantHeaders({ gymId: null, branchId: null });
        throw err;
      }
    },
    [loadAuthenticatedWorkspace],
  );

  const completeOnboardingSignIn = useCallback(
    async (opts: { userId?: string; idToken?: string }): Promise<SessionPayload> => {
      setAuthCallbackError(null);
      if (process.env.NEXT_PUBLIC_AUTH_MODE === 'dev' && authProvider.mode === 'dev') {
        if (!opts.userId) {
          throw new Error('Could not complete sign-in after registration.');
        }
        return signIn(opts.userId);
      }

      if (!opts.idToken || !authProvider.signInWithGoogleIdToken) {
        throw new Error('Google verification missing. Please click Continue with Google.');
      }
      await authProvider.signInWithGoogleIdToken(opts.idToken);
      setOnboardingCandidate(null);
      setHasAuthToken(true);
      try {
        return await loadAuthenticatedWorkspace();
      } catch (err) {
        await authProvider.signOut();
        setHasAuthToken(false);
        setActiveTenantHeaders({ gymId: null, branchId: null });
        throw err;
      }
    },
    [loadAuthenticatedWorkspace, signIn],
  );

  const signInWithGoogle = useCallback(async (callbackUrl?: string) => {
    setAuthCallbackError(null);
    await authProvider.signInWithGoogle(callbackUrl);
  }, []);

  const refreshSession = useCallback(async () => {
    if (!hasAuthToken) return;
    await sessionQuery.refetch();
  }, [hasAuthToken, sessionQuery]);

  const sessionValue = useMemo<SessionContextValue>(
    () => ({
      user,
      accessibleGyms,
      isAuthenticated: Boolean(user),
      isLoading: !hydrated || (hasAuthToken && sessionQuery.isLoading),
      isSuperAdmin: user?.platformRole === PlatformRole.SUPER_ADMIN,
      error: authCallbackError ?? sessionQuery.error?.message ?? null,
      onboardingCandidate,
      clearOnboardingCandidate,
      signIn,
      signInWithGoogle,
      completeOnboardingSignIn,
      signOut,
      refreshSession,
    }),
    [
      accessibleGyms,
      authCallbackError,
      clearOnboardingCandidate,
      completeOnboardingSignIn,
      hasAuthToken,
      hydrated,
      onboardingCandidate,
      refreshSession,
      sessionQuery.error?.message,
      sessionQuery.isLoading,
      signIn,
      signInWithGoogle,
      signOut,
      user,
    ],
  );

  const gymValue = useMemo<ActiveGymContextValue>(
    () => ({
      activeGym,
      activeBranchId: effectiveBranchId,
      activeBranch,
      branches,
      branchesLoading: branchesQuery.isLoading,
      gymError: branchesQuery.error?.message ?? null,
      isBranchScoped: Boolean(activeGym?.branchId),
      setActiveGymId,
      setActiveBranchId,
    }),
    [
      activeBranch,
      activeGym,
      branches,
      branchesQuery.error?.message,
      branchesQuery.isLoading,
      effectiveBranchId,
      setActiveBranchId,
      setActiveGymId,
    ],
  );

  return (
    <SessionContext.Provider value={sessionValue}>
      <ActiveGymContext.Provider value={gymValue}>{children}</ActiveGymContext.Provider>
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession must be used inside AuthSessionProvider.');
  }
  return ctx;
}

export function useActiveGym(): ActiveGymContextValue {
  const ctx = useContext(ActiveGymContext);
  if (!ctx) {
    throw new Error('useActiveGym must be used inside AuthSessionProvider.');
  }
  return ctx;
}
