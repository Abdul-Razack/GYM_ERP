import { GymRole, PlatformRole, UserStatus } from '@gym-erp/shared';
import { DevHeaderAuthProvider } from './dev-auth-provider';
import { GoogleAuthProvider } from './google-auth-provider';

export type ClientAuthMode = 'dev' | 'google';

export interface AuthUser {
  id: string;
  organizationId: string | null;
  email: string;
  name: string;
  avatarUrl: string | null;
  platformRole: PlatformRole;
  status: UserStatus;
}

export interface AccessibleGym {
  gymId: string;
  organizationId: string;
  gymName: string;
  gymSlug: string;
  branchId: string | null;
  role: GymRole;
}

export interface SessionPayload {
  authProvider: string;
  user: AuthUser;
  accessibleGyms: AccessibleGym[];
}

export interface DevUserOption {
  id: string;
  label: string;
  roleLabel: string;
}

export interface OnboardingCandidateInfo {
  idToken: string;
  email: string;
  name?: string | null;
}

export interface AuthSessionCheckResult {
  authenticated: boolean;
  error: string | null;
  onboardingCandidate?: OnboardingCandidateInfo | null;
}

export interface AuthProvider {
  readonly mode: ClientAuthMode;
  isEnabled(): boolean;
  resolveInitialSession(): Promise<AuthSessionCheckResult>;
  getAuthHeaders(): Promise<Record<string, string>>;
  signInWithKey(key: string): Promise<void>;
  signInWithGoogle(callbackUrl?: string): Promise<void>;
  signInWithGoogleIdToken?(idToken: string): Promise<void>;
  signOut(): Promise<void>;
}

export function getClientAuthMode(): ClientAuthMode {
  return process.env.NEXT_PUBLIC_AUTH_MODE === 'dev' ? 'dev' : 'google';
}

export const authProvider: AuthProvider =
  process.env.NEXT_PUBLIC_AUTH_MODE === 'dev'
    ? new DevHeaderAuthProvider()
    : new GoogleAuthProvider();
