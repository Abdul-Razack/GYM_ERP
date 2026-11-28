'use client';

import React, { useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/shared/app-shell';
import { ErrorState } from '@/components/shared/error-state';
import { WorkspaceShellSkeleton } from '@/components/ui/skeleton';
import { useSession } from '@/lib/auth/session-context';
import { ADMIN_NAV_ITEMS } from '@/lib/navigation/nav-config';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { isAuthenticated, isLoading, isSuperAdmin, error } = useSession();

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.replace('/login');
      return;
    }
    if (!isSuperAdmin) {
      router.replace('/dashboard');
    }
  }, [isAuthenticated, isLoading, isSuperAdmin, router]);

  const navItems = useMemo(
    () =>
      ADMIN_NAV_ITEMS.map((item) => ({
        href: item.href,
        label: item.label,
        icon: item.icon,
      })),
    [],
  );

  if (isLoading || !isAuthenticated || !isSuperAdmin) {
    return <WorkspaceShellSkeleton label="Checking administrator access..." navCount={6} />;
  }

  return (
    <AppShell
      portalTitle="Platform admin"
      navAriaLabel="Platform administration"
      navItems={navItems}
      showGymSwitcher={false}
    >
      {error ? <ErrorState message={error} /> : children}
    </AppShell>
  );
}

