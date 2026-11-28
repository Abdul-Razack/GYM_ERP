'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut, Menu, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useActiveGym, useSession } from '@/lib/auth/session-context';
import { ConfirmDialog } from './confirm-dialog';
import { Sidebar, type SidebarLinkItem } from './sidebar';

export interface AppShellProps {
  portalTitle: string;
  navAriaLabel: string;
  navItems: readonly SidebarLinkItem[];
  showGymSwitcher?: boolean;
  children: React.ReactNode;
}

const ROLE_LABELS: Record<string, string> = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  FRONT_DESK: 'Front Desk',
  TRAINER: 'Trainer',
  MEMBER: 'Member',
  SUPER_ADMIN: 'Platform Admin',
};

export function AppShell({
  portalTitle,
  navAriaLabel,
  navItems,
  showGymSwitcher = false,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, accessibleGyms, signOut } = useSession();
  const {
    activeGym,
    activeBranchId,
    branches,
    branchesLoading,
    isBranchScoped,
    setActiveGymId,
    setActiveBranchId,
  } = useActiveGym();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const drawerRef = useRef<HTMLDialogElement>(null);
  const drawerId = useId();
  const gymSelectId = useId();
  const branchSelectId = useId();

  useEffect(() => {
    setPendingPath(null);
  }, [pathname]);

  useEffect(() => {
    const dialog = drawerRef.current;
    if (!dialog) return;
    if (drawerOpen && !dialog.open) {
      dialog.showModal();
    } else if (!drawerOpen && dialog.open) {
      dialog.close();
    }
  }, [drawerOpen]);

  useEffect(() => {
    const dialog = drawerRef.current;
    if (!dialog) return;
    const onClose = () => setDrawerOpen(false);
    dialog.addEventListener('close', onClose);
    return () => dialog.removeEventListener('close', onClose);
  }, []);

  const handleConfirmSignOut = async () => {
    setConfirmSignOut(false);
    await signOut();
    router.replace('/login');
  };

  const activeRoleText = user?.platformRole === 'SUPER_ADMIN'
    ? ROLE_LABELS.SUPER_ADMIN
    : activeGym?.role
      ? (ROLE_LABELS[activeGym.role] ?? activeGym.role)
      : 'Member';
  const isNavigating = Boolean(pendingPath && pendingPath !== pathname);

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900">
      <a
        href="#page-heading"
        className="visually-hidden fixed left-3 top-3 z-50 rounded-md bg-teal-700 px-3 py-2 text-sm font-medium text-white"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 lg:px-6">
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              className="lg:hidden"
              aria-label="Open navigation menu"
              aria-expanded={drawerOpen}
              aria-controls={drawerId}
              onClick={() => setDrawerOpen(true)}
            >
              <Menu aria-hidden="true" className="h-5 w-5" />
            </Button>
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-sm font-bold text-white">
                G
              </span>
              <span className="text-base font-semibold tracking-tight text-slate-900">
                {portalTitle}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {showGymSwitcher && accessibleGyms.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <label htmlFor={gymSelectId} className="text-xs font-medium text-slate-600">
                    Gym
                  </label>
                  <select
                    id={gymSelectId}
                    name="activeGym"
                    value={activeGym?.gymId ?? ''}
                    onChange={(event) => setActiveGymId(event.target.value)}
                    className="min-h-9 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                  >
                    {accessibleGyms.map((item) => (
                      <option key={`${item.gymId}-${item.branchId ?? 'all'}`} value={item.gymId}>
                        {item.gymName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <label htmlFor={branchSelectId} className="text-xs font-medium text-slate-600">
                    Branch
                  </label>
                  <select
                    id={branchSelectId}
                    name="activeBranch"
                    disabled={isBranchScoped || branchesLoading}
                    value={activeBranchId ?? ''}
                    onChange={(event) =>
                      setActiveBranchId(event.target.value ? event.target.value : null)
                    }
                    className="min-h-9 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-600"
                  >
                    {!isBranchScoped ? <option value="">All locations</option> : null}
                    {branches.map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : null}

            <div className="flex items-center gap-2.5 border-l border-slate-200 pl-3">
              <div className="hidden text-right sm:block">
                <p className="text-sm font-medium leading-tight text-slate-900">
                  {user?.name ?? 'User'}
                </p>
                <p className="text-xs text-slate-500">{user?.email}</p>
              </div>
              <Badge variant="neutral">{activeRoleText}</Badge>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Sign out"
                onClick={() => setConfirmSignOut(true)}
              >
                <LogOut aria-hidden="true" className="h-4 w-4" />
                <span className="hidden sm:inline">Sign out</span>
              </Button>
            </div>
          </div>
        </div>
        {isNavigating ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-teal-100"
          >
            <div className="route-progress-bar h-full w-1/3 bg-teal-600" />
          </div>
        ) : null}
      </header>

      <div className="flex w-full flex-1">
        <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block">
          <Sidebar
            items={navItems}
            currentPath={pathname}
            pendingPath={pendingPath}
            ariaLabel={navAriaLabel}
            onNavigate={(href) => {
              if (href !== pathname) {
                setPendingPath(href);
              }
            }}
          />
        </aside>

        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-7xl">{children}</div>
        </main>
      </div>

      <dialog
        ref={drawerRef}
        id={drawerId}
        aria-label="Navigation menu"
        onClick={(event) => {
          if (event.target === drawerRef.current) {
            setDrawerOpen(false);
          }
        }}
        className="m-0 h-dvh max-h-none w-72 max-w-[85vw] border-r border-slate-200 bg-white p-0 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <span className="text-sm font-semibold text-slate-900">{portalTitle}</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close navigation menu"
            autoFocus
            onClick={() => setDrawerOpen(false)}
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>
        <Sidebar
          items={navItems}
          currentPath={pathname}
          pendingPath={pendingPath}
          ariaLabel={`${navAriaLabel} mobile`}
          onNavigate={(href) => {
            setDrawerOpen(false);
            if (href !== pathname) {
              setPendingPath(href);
            }
          }}
        />
      </dialog>

      <ConfirmDialog
        open={confirmSignOut}
        title="Sign out of GymERP?"
        description="You will be returned to the sign-in screen."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        onConfirm={() => void handleConfirmSignOut()}
        onCancel={() => setConfirmSignOut(false)}
      />
    </div>
  );
}

