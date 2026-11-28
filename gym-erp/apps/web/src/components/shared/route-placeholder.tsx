'use client';

import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from './empty-state';
import { ErrorState } from './error-state';
import { PageHeader } from './page-header';

export interface RoutePlaceholderProps {
  title: string;
  description: string;
  scopeSummary?: string;
  roleLabel?: string;
  errorMessage?: string | null;
}

export function RoutePlaceholder({
  title,
  description,
  scopeSummary,
  roleLabel,
  errorMessage,
}: RoutePlaceholderProps) {
  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        description={description}
        actions={roleLabel ? <Badge variant="success">{roleLabel}</Badge> : undefined}
      />

      {errorMessage ? <ErrorState message={errorMessage} /> : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Active Workspace</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-600">
            <p>{scopeSummary ?? 'Your workspace session is verified and ready.'}</p>
            <p>Full workflows and tables for {title.toLowerCase()} will load here in the next step.</p>
          </CardContent>
        </Card>

        <EmptyState
          title={`${title} view ready`}
          description={`Navigation and permissions are active for ${title.toLowerCase()}.`}
        />
      </div>
    </div>
  );
}

