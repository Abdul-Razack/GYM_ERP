import React from 'react';
import { AuthCardSkeleton } from '@/components/ui/skeleton';

export default function AuthLoading() {
  return <AuthCardSkeleton label="Preparing sign-in..." />;
}

