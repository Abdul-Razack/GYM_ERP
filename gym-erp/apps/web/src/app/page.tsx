'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AuthCardSkeleton } from '@/components/ui/skeleton';
import { useSession } from '@/lib/auth/session-context';

export default function HomePage() {
  const router = useRouter();
  const { isAuthenticated, isLoading, isSuperAdmin } = useSession();

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.replace('/login');
      return;
    }
    router.replace(isSuperAdmin ? '/admin' : '/dashboard');
  }, [isAuthenticated, isLoading, isSuperAdmin, router]);

  return <AuthCardSkeleton label="Opening your workspace..." />;
}
