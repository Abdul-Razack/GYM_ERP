'use client';

import React from 'react';
import Link from 'next/link';
import { GymRole } from '@gym-erp/shared';
import { AnnouncementsCard } from '@/components/dashboard/announcements-card';
import { DashboardStatCards } from '@/components/dashboard/dashboard-stat-cards';
import { FrontDeskHome } from '@/components/dashboard/front-desk-home';
import { GetStartedChecklistCard } from '@/components/dashboard/get-started-checklist-card';
import { TrainerHome } from '@/components/dashboard/trainer-home';
import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useActiveGym, useSession } from '@/lib/auth/session-context';

const ROLE_LABELS: Record<GymRole, string> = {
  [GymRole.OWNER]: 'Owner',
  [GymRole.MANAGER]: 'Manager',
  [GymRole.FRONT_DESK]: 'Front desk',
  [GymRole.TRAINER]: 'Trainer',
  [GymRole.MEMBER]: 'Member',
};

export default function DashboardHomePage() {
  const { user } = useSession();
  const { activeGym, activeBranch, activeBranchId } = useActiveGym();

  if (!activeGym) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={user ? `Welcome, ${user.name}` : 'Welcome to GymERP'}
          description="Select or set up a gym workspace to begin."
        />
        <Card>
          <CardHeader>
            <CardTitle>No active gym selected</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-slate-600">
            <p>
              You do not have an active gym membership selected yet. If you are a gym owner, you can
              set up a new gym workspace.
            </p>
            <Link
              href="/onboarding"
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
            >
              Set up a new gym
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const branchLabel = activeBranch ? activeBranch.name : 'All branches';
  const roleLabel = ROLE_LABELS[activeGym.role] ?? activeGym.role;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description={`${activeGym.gymName} · ${roleLabel} · ${branchLabel}`}
      />

      {activeGym.role === GymRole.OWNER ? (
        <>
          <GetStartedChecklistCard gymId={activeGym.gymId} gymName={activeGym.gymName} />
          <DashboardStatCards branchId={activeBranchId} />
        </>
      ) : null}

      {activeGym.role === GymRole.MANAGER ? <DashboardStatCards branchId={activeBranchId} /> : null}

      {activeGym.role === GymRole.FRONT_DESK ? <FrontDeskHome branchId={activeBranchId} /> : null}

      {activeGym.role === GymRole.TRAINER ? <TrainerHome /> : null}

      {activeGym.role !== GymRole.MEMBER ? (
        <AnnouncementsCard branchId={activeBranchId} />
      ) : null}

      {activeGym.role === GymRole.MEMBER ? (
        <Card>
          <CardHeader>
            <CardTitle>Welcome to {activeGym.gymName}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-600">
            <p>
              Your member profile is active at {activeGym.gymName} ({branchLabel}).
            </p>
            <p>Visit the front desk if you need assistance with plans, freezes, or renewals.</p>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
