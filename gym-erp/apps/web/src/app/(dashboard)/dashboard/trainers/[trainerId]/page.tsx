'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { GymRole } from '@gym-erp/shared';
import { TrainerDetailView } from '@/components/trainers/trainer-detail-view';
import { canAccessTrainersScreen } from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';

export default function TrainerDetailPage() {
  const params = useParams<{ trainerId: string }>();
  const router = useRouter();
  const { activeGym } = useActiveGym();

  const trainerId = typeof params.trainerId === 'string' ? params.trainerId : '';
  const roleAllowed = canAccessTrainersScreen(activeGym?.role);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  if (!activeGym || activeGym.role === GymRole.MEMBER || !roleAllowed) {
    return null;
  }

  return (
    <div className="space-y-6">
      <Link
        href="/dashboard/trainers"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-800 hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Back to Trainers
      </Link>

      <TrainerDetailView
        trainerId={trainerId}
        onDeleted={() => router.replace('/dashboard/trainers')}
      />
    </div>
  );
}

