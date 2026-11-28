'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ActivityLogTab } from '@/components/settings/activity-log-tab';
import { GymProfileTab } from '@/components/settings/gym-profile-tab';
import { FormCardSkeleton } from '@/components/ui/skeleton';
import { Tabs, type TabDefinition } from '@/components/ui/tabs';
import {
  canAccessSettingsScreen,
  canEditGymSettings,
  canViewAuditLogs,
} from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';

export default function SettingsPage() {
  const router = useRouter();
  const { activeGym, isBranchScoped } = useActiveGym();
  const [activeTab, setActiveTab] = useState('profile');

  const roleAllowed = canAccessSettingsScreen(activeGym?.role);
  const canEdit = canEditGymSettings(activeGym?.role, isBranchScoped);
  const canViewLogs = canViewAuditLogs(activeGym?.role, isBranchScoped);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  useEffect(() => {
    if (!canViewLogs && activeTab === 'activity') {
      setActiveTab('profile');
    }
  }, [activeTab, canViewLogs]);

  const tabs: readonly TabDefinition[] = useMemo(() => {
    if (!activeGym) return [];

    const items: TabDefinition[] = [
      {
        id: 'profile',
        label: 'Gym profile',
        content: <GymProfileTab gymId={activeGym.gymId} canEdit={canEdit} />,
      },
    ];

    if (canViewLogs) {
      items.push({
        id: 'activity',
        label: 'Activity log',
        content: <ActivityLogTab enabled={canViewLogs && activeTab === 'activity'} />,
      });
    }

    return items;
  }, [activeGym, activeTab, canEdit, canViewLogs]);

  if (!activeGym) {
    return <FormCardSkeleton label="Loading settings..." />;
  }

  if (!roleAllowed) {
    return <FormCardSkeleton label="Redirecting..." />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Gym settings</h1>
        <p className="mt-1 text-sm text-slate-600">
          {canViewLogs
            ? 'Manage gym profile details and review recent administrative activity.'
            : 'View your gym profile and contact settings.'}
        </p>
      </div>

      <Tabs
        ariaLabel="Gym settings sections"
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={setActiveTab}
      />
    </div>
  );
}
