'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { EmptyState } from '@/components/shared/empty-state';
import { RoutePlaceholder } from '@/components/shared/route-placeholder';
import { useActiveGym } from '@/lib/auth/session-context';
import { findDashboardItemBySlug } from '@/lib/navigation/nav-config';

export default function DashboardSectionPage() {
  const params = useParams<{ section: string }>();
  const router = useRouter();
  const { activeGym, activeBranch, gymError } = useActiveGym();

  const item = findDashboardItemBySlug(params.section);
  const roleAllowed = Boolean(
    item && activeGym?.role && item.allowedRoles.includes(activeGym.role),
  );

  useEffect(() => {
    if (item && activeGym?.role && !item.allowedRoles.includes(activeGym.role)) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, item, router]);

  if (!item) {
    return (
      <EmptyState
        title="Section not found"
        description="This page does not exist in your gym portal."
        action={
          <Link href="/dashboard" className="text-sm font-semibold text-teal-800 underline">
            Return to Dashboard
          </Link>
        }
      />
    );
  }

  if (!roleAllowed) {
    return null;
  }

  const branchText = activeBranch
    ? activeBranch.name
    : activeGym?.branchId
      ? 'Assigned branch'
      : 'All locations';

  return (
    <RoutePlaceholder
      title={item.label}
      description={item.description}
      scopeSummary={
        activeGym
          ? `Active gym: ${activeGym.gymName} • Location filter: ${branchText}`
          : undefined
      }
      roleLabel={activeGym?.role}
      errorMessage={gymError}
    />
  );
}

