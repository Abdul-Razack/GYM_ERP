'use client';

import React, { useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/shared/app-shell';
import { EmptyState } from '@/components/shared/empty-state';
import { ErrorState } from '@/components/shared/error-state';
import { WorkspaceShellSkeleton } from '@/components/ui/skeleton';
import { useActiveGym, useSession } from '@/lib/auth/session-context';
import { getDashboardNavForRole } from '@/lib/navigation/nav-config';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { isAuthenticated, isLoading, isSuperAdmin, accessibleGyms, error } = useSession();
  const { activeGym } = useActiveGym();

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.replace('/login');
      return;
    }
    if (isSuperAdmin) {
      router.replace('/admin');
    }
  }, [isAuthenticated, isLoading, isSuperAdmin, router]);

  const navItems = useMemo(
    () =>
      getDashboardNavForRole(activeGym?.role).map((item) => ({
        href: item.href,
        label: item.label,
        icon: item.icon,
      })),
    [activeGym?.role],
  );

  if (isLoading || !isAuthenticated || isSuperAdmin) {
    return <WorkspaceShellSkeleton label="Loading your gym workspace..." navCount={10} />;
  }

  return (
    <AppShell
      portalTitle={activeGym?.gymName ?? 'GymERP'}
      navAriaLabel="Gym workspace"
      navItems={navItems}
      showGymSwitcher
    >
      {error ? (
        <ErrorState message={error} />
      ) : accessibleGyms.length === 0 ? (
        <EmptyState
          title="No gym access assigned"
          description="Your account is active, but no gym membership or staff access has been assigned yet."
        />
      ) : (
        children
      )}
    </AppShell>
  );
}

