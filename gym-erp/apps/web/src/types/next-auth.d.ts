import 'next-auth';
import 'next-auth/jwt';

export interface OnboardingGoogleCandidate {
  idToken: string;
  email: string;
  name?: string | null;
}

declare module 'next-auth' {
  interface Session {
    accessToken?: string;
    accessTokenExpiresAt?: number;
    userId?: string;
    error?: string;
    pendingOnboarding?: OnboardingGoogleCandidate;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    userId?: string;
    accessToken?: string;
    accessTokenExpiresAt?: number;
    authError?: string;
    pendingOnboarding?: OnboardingGoogleCandidate;
  }
}

