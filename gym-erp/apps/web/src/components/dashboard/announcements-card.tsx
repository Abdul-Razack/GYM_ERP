'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, Megaphone, Pin } from 'lucide-react';
import { StatusBadge } from '@/components/members/member-status-badge';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useList } from '@/lib/api/hooks';
import { formatDateTime } from '@/lib/format';

export interface AnnouncementsCardProps {
  branchId: string | null;
}

export function AnnouncementsCard({ branchId }: AnnouncementsCardProps) {
  const announcementsQuery = useList('/api/v1/announcements', {
    query: { current: true, page: 1, limit: 3 },
    branchIdOverride: branchId,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  if (announcementsQuery.isLoading || announcementsQuery.error || !announcementsQuery.data) {
    return null;
  }

  const items = announcementsQuery.data.items;
  if (items.length === 0) {
    return null;
  }

  return (
    <Card className="border-slate-200 bg-white">
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Megaphone aria-hidden="true" className="h-4 w-4 text-teal-700" />
          <CardTitle>Announcements</CardTitle>
        </div>
        <Link
          href="/dashboard/announcements"
          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
        >
          View all
          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
        </Link>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-slate-200">
          {items.slice(0, 3).map((item) => (
            <li key={item.apiId} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                  <StatusBadge kind="announcementType" status={item.type} />
                  {item.isPinned ? (
                    <Badge variant="warning">
                      <Pin aria-hidden="true" className="mr-1 h-3 w-3" />
                      Pinned
                    </Badge>
                  ) : null}
                </div>
                <span className="text-xs text-slate-500">
                  {item.branchScope === 'ALL' ? 'All branches' : (item.branchName ?? 'Branch')}
                </span>
              </div>
              <p className="mt-1 line-clamp-2 text-sm text-slate-700">{item.body}</p>
              <p className="mt-1 text-xs text-slate-500">
                Ends {formatDateTime(item.endsAt)}
              </p>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

