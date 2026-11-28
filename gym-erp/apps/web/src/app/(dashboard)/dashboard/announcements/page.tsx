'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Pin, Plus } from 'lucide-react';
import { ANNOUNCEMENT_TYPES, GymRole, type AnnouncementType } from '@gym-erp/shared';
import { AnnouncementDetailDrawer } from '@/components/content/announcement-detail-drawer';
import { AnnouncementFormDialog } from '@/components/content/announcement-form-dialog';
import {
  ACTIVE_STATUS_OPTIONS,
  ANNOUNCEMENT_TYPE_OPTIONS,
  ContentNotSetupState,
  isAnnouncementLiveNow,
  isContentNotSetupError,
  parseStatusFilterBoolean,
} from '@/components/content/content-shared';
import { StatusBadge } from '@/components/members/member-status-badge';
import { type DataTableColumn } from '@/components/shared/data-table';
import { ListPage, useListUrlState, type ListFilterConfig } from '@/components/shared/list-page';
import { ListPageSkeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  canAccessContentScreen,
  canEditAnnouncement,
  canManageAnnouncements,
} from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { formatDateTime } from '@/lib/format';

type AnnouncementView = ApiSchemas['AnnouncementViewDto'];
type BranchRecord = ApiSchemas['BranchViewDto'];

const PAGE_SIZE = 20;
const TYPE_VALUES: readonly string[] = ANNOUNCEMENT_TYPES;

function parseAnnouncementTypeFilter(raw: string): AnnouncementType | undefined {
  if (!raw || !TYPE_VALUES.includes(raw)) return undefined;
  return raw as AnnouncementType;
}

function AnnouncementsListContent() {
  const router = useRouter();
  const { activeGym, isBranchScoped } = useActiveGym();
  const { state: urlState, setParam } = useListUrlState(PAGE_SIZE);

  const [selectedAnnouncement, setSelectedAnnouncement] = useState<AnnouncementView | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState<AnnouncementView | null>(null);

  const roleAllowed = canAccessContentScreen(activeGym?.role);
  const canCreate = canManageAnnouncements(activeGym?.role);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const branchesQuery = useList('/api/v1/branches', {
    branchIdOverride: null,
    enabled: roleAllowed,
  });

  const branches: readonly BranchRecord[] = useMemo(
    () => branchesQuery.data ?? [],
    [branchesQuery.data],
  );

  const announcementsQuery = useList('/api/v1/announcements', {
    query: {
      page: urlState.page,
      limit: PAGE_SIZE,
      search: urlState.search.trim() || undefined,
      type: parseAnnouncementTypeFilter(urlState.type),
      branchScope: urlState.branchScope.trim() || undefined,
      isActive: parseStatusFilterBoolean(urlState.status),
    },
    branchIdOverride: null,
    enabled: roleAllowed,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const items = useMemo(
    () => announcementsQuery.data?.items ?? [],
    [announcementsQuery.data?.items],
  );
  const total = announcementsQuery.data?.total ?? 0;
  const notSetup = isContentNotSetupError(announcementsQuery.error);

  const activeDrawerAnnouncement = useMemo(() => {
    if (!selectedAnnouncement) return null;
    return items.find((item) => item.apiId === selectedAnnouncement.apiId) ?? selectedAnnouncement;
  }, [items, selectedAnnouncement]);

  const filters: readonly ListFilterConfig[] = useMemo(
    () => [
      {
        paramKey: 'type',
        label: 'Type',
        allLabel: 'All types',
        options: ANNOUNCEMENT_TYPE_OPTIONS,
      },
      {
        paramKey: 'branchScope',
        label: 'Branch',
        allLabel: 'All branches & items',
        options: [
          { value: 'ALL', label: 'All branches' },
          ...branches.map((branch) => ({ value: branch.id, label: branch.name })),
        ],
      },
      {
        paramKey: 'status',
        label: 'Status',
        allLabel: 'All statuses',
        options: ACTIVE_STATUS_OPTIONS,
      },
    ],
    [branches],
  );

  const columns: readonly DataTableColumn<AnnouncementView>[] = useMemo(
    () => [
      {
        key: 'title',
        header: 'Title',
        isRowHeader: true,
        render: (row) => (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-900">{row.title}</span>
            {isAnnouncementLiveNow(row) ? <Badge variant="success">Live now</Badge> : null}
            {row.isPinned ? (
              <Badge variant="warning">
                <Pin aria-hidden="true" className="mr-1 h-3 w-3" />
                Pinned
              </Badge>
            ) : null}
          </div>
        ),
      },
      {
        key: 'type',
        header: 'Type',
        render: (row) => <StatusBadge kind="announcementType" status={row.type} />,
      },
      {
        key: 'branchScope',
        header: 'Branch',
        render: (row) => (row.branchScope === 'ALL' ? 'All branches' : (row.branchName ?? 'Branch')),
      },
      {
        key: 'startsAt',
        header: 'Starts',
        render: (row) => (
          <span className="whitespace-nowrap text-slate-600">{formatDateTime(row.startsAt)}</span>
        ),
      },
      {
        key: 'endsAt',
        header: 'Ends',
        render: (row) => (
          <span className="whitespace-nowrap text-slate-600">{formatDateTime(row.endsAt)}</span>
        ),
      },
      {
        key: 'isActive',
        header: 'Status',
        render: (row) => (
          <Badge variant={row.isActive ? 'success' : 'neutral'}>
            {row.isActive ? 'Active' : 'Inactive'}
          </Badge>
        ),
      },
    ],
    [],
  );

  if (!activeGym || activeGym.role === GymRole.MEMBER || !roleAllowed) {
    return null;
  }

  if (!announcementsQuery.isLoading && notSetup) {
    return (
      <div className="space-y-6">
        <div className="border-b border-slate-200 pb-5">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Announcements</h1>
          <p className="mt-1 text-sm text-slate-600">
            Share notices, seasonal offers, and gym events across all branches or specific teams.
          </p>
        </div>
        <ContentNotSetupState />
      </div>
    );
  }

  const showAddButton = canCreate && !announcementsQuery.isLoading && !announcementsQuery.error;

  const canModifyDrawerItem = activeDrawerAnnouncement
    ? canEditAnnouncement(
        activeGym.role,
        isBranchScoped,
        activeGym.branchId,
        activeDrawerAnnouncement.branchScope,
      )
    : false;

  return (
    <>
      <ListPage
        title="Announcements"
        description="Share notices, seasonal offers, and gym events across all branches or specific teams."
        headerActions={
          showAddButton ? (
            <Button
              type="button"
              onClick={() => {
                setEditingAnnouncement(null);
                setFormOpen(true);
              }}
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
              Add announcement
            </Button>
          ) : null
        }
        searchLabel="Search announcements"
        searchPlaceholder="Search by title or message..."
        urlState={urlState}
        onParamChange={setParam}
        filters={filters}
        tableCaption="Gym announcements"
        columns={columns}
        rows={items}
        total={total}
        getRowKey={(row) => row.apiId}
        onRowClick={(row) => {
          setSelectedAnnouncement(row);
          setDrawerOpen(true);
        }}
        isLoading={announcementsQuery.isLoading}
        isFetching={announcementsQuery.isFetching && !announcementsQuery.isLoading}
        errorMessage={announcementsQuery.error?.message ?? null}
        onRetry={() => void announcementsQuery.refetch()}
        emptyTitle="No matching announcements"
        emptyDescription={
          urlState.search || urlState.type || urlState.branchScope || urlState.status
            ? 'Try clearing your search or filters.'
            : canCreate
              ? 'Publish an announcement to highlight notices and offers on the dashboard.'
              : 'No announcements have been published yet.'
        }
      />

      <AnnouncementDetailDrawer
        announcement={activeDrawerAnnouncement}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        canModify={canModifyDrawerItem}
        onEditClick={(announcement) => {
          setDrawerOpen(false);
          setEditingAnnouncement(announcement);
          setFormOpen(true);
        }}
      />

      {canCreate ? (
        <AnnouncementFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          announcement={editingAnnouncement}
          branches={branches}
          onSaved={(saved) => {
            setSelectedAnnouncement(saved);
          }}
        />
      ) : null}
    </>
  );
}

export default function AnnouncementsPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading announcements..." />}>
      <AnnouncementsListContent />
    </Suspense>
  );
}

