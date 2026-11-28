'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Circle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { cn } from '@/lib/utils';

type OnboardingChecklist = ApiSchemas['OnboardingChecklistDto'];

interface ChecklistStepConfig {
  key: keyof Pick<OnboardingChecklist, 'hasPlan' | 'hasMember' | 'hasStaff' | 'hasCheckIn'>;
  label: string;
  description: string;
  href: string;
}

const CHECKLIST_ITEMS: readonly ChecklistStepConfig[] = [
  {
    key: 'hasPlan',
    label: 'Add your first plan',
    description: 'Create a membership plan with pricing and duration.',
    href: '/dashboard/plans',
  },
  {
    key: 'hasMember',
    label: 'Add your first member',
    description: 'Register a gym member and assign a plan.',
    href: '/dashboard/members',
  },
  {
    key: 'hasStaff',
    label: 'Add a staff member',
    description: 'Invite a manager, front-desk teammate, or trainer.',
    href: '/dashboard/staff',
  },
  {
    key: 'hasCheckIn',
    label: 'Invite your first check-in',
    description: 'Open the check-in desk to record member attendance.',
    href: '/dashboard/check-in',
  },
];

function getDismissStorageKey(gymId: string): string {
  return `gymerp_checklist_dismissed_${gymId}`;
}

export interface GetStartedChecklistCardProps {
  gymId: string;
  gymName: string;
}

export function GetStartedChecklistCard({ gymId, gymName }: GetStartedChecklistCardProps) {
  const [dismissState, setDismissState] = useState<{
    readyForGymId: string | null;
    dismissed: boolean;
  }>({
    readyForGymId: null,
    dismissed: false,
  });

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(getDismissStorageKey(gymId)) === 'true';
    } catch {
      dismissed = false;
    }
    setDismissState({ readyForGymId: gymId, dismissed });
  }, [gymId]);

  const statusQuery = useList('/api/v1/onboarding/status', {
    skipTenantHeaders: true,
    query: { gymId },
    staleTime: 0,
    refetchOnMount: 'always',
  });

  if (dismissState.readyForGymId !== gymId || dismissState.dismissed) {
    return null;
  }

  if (statusQuery.isLoading || !statusQuery.data) {
    return null;
  }

  const checklist = statusQuery.data.checklist;
  const completedCount = CHECKLIST_ITEMS.filter((item) => checklist[item.key]).length;
  if (completedCount === CHECKLIST_ITEMS.length) {
    return null;
  }

  const handleDismiss = () => {
    try {
      window.localStorage.setItem(getDismissStorageKey(gymId), 'true');
    } catch {
      // Ignore storage quota errors cleanly
    }
    setDismissState({ readyForGymId: gymId, dismissed: true });
  };

  return (
    <Card className="border-teal-200 bg-gradient-to-br from-teal-50/60 to-white">
      <CardHeader className="flex flex-row items-start justify-between gap-4 border-teal-100">
        <div>
          <CardTitle>Get started with {gymName}</CardTitle>
          <p className="mt-1 text-sm text-slate-600">
            Complete these steps to launch daily operations ({completedCount} of{' '}
            {CHECKLIST_ITEMS.length} completed).
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleDismiss}
          aria-label="Dismiss get started checklist"
          className="shrink-0 text-slate-600 hover:text-slate-900"
        >
          <X aria-hidden="true" className="h-4 w-4" />
          Dismiss
        </Button>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {CHECKLIST_ITEMS.map((item) => {
            const done = checklist[item.key];
            return (
              <li key={item.key}>
                <Link
                  href={item.href}
                  data-checklist-item={item.key}
                  data-done={done ? 'true' : 'false'}
                  className={cn(
                    'flex items-start justify-between gap-3 rounded-lg border p-3.5 transition-colors',
                    done
                      ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
                      : 'border-slate-200 bg-white text-slate-900 hover:border-teal-300 hover:bg-teal-50/30',
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    {done ? (
                      <CheckCircle2
                        aria-hidden="true"
                        className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600"
                      />
                    ) : (
                      <Circle
                        aria-hidden="true"
                        className="mt-0.5 h-5 w-5 shrink-0 text-slate-400"
                      />
                    )}
                    <div>
                      <p
                        className={cn(
                          'text-sm font-medium',
                          done ? 'text-emerald-900 line-through' : 'text-slate-900',
                        )}
                      >
                        {item.label}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">{item.description}</p>
                    </div>
                  </div>
                  <ArrowRight
                    aria-hidden="true"
                    className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

