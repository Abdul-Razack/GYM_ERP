'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { EmptyState } from '@/components/shared/empty-state';
import { RoutePlaceholder } from '@/components/shared/route-placeholder';
import { findAdminItemBySlug } from '@/lib/navigation/nav-config';

export default function AdminSectionPage() {
  const params = useParams<{ section: string }>();
  const item = findAdminItemBySlug(params.section);

  if (!item || item.slug === 'overview') {
    return (
      <EmptyState
        title="Admin section not found"
        description="This page does not exist in the admin portal."
        action={
          <Link href="/admin" className="text-sm font-semibold text-teal-800 underline">
            Return to Overview
          </Link>
        }
      />
    );
  }

  return (
    <RoutePlaceholder
      title={item.label}
      description={item.description}
      scopeSummary="Signed in with platform administrator access."
      roleLabel="Platform Admin"
    />
  );
}

