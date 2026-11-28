import { getSession, signIn as nextAuthSignIn, signOut as nextAuthSignOut } from 'next-auth/react';
import type { AuthProvider, AuthSessionCheckResult } from './auth-provider';

const REFRESH_BUFFER_SECONDS = 120;

export class GoogleAuthProvider implements AuthProvider {
  public readonly mode = 'google' as const;
  private cachedAccessToken: string | null = null;
  private cachedExpiresAt = 0;

  isEnabled(): boolean {
    return true;
  }

  private needsRefresh(): boolean {
    if (!this.cachedAccessToken) return true;
    const nowSec = Math.floor(Date.now() / 1000);
    return this.cachedExpiresAt - nowSec <= REFRESH_BUFFER_SECONDS;
  }

  async resolveInitialSession(): Promise<AuthSessionCheckResult> {
    if (typeof window === 'undefined') {
      return { authenticated: false, error: null };
    }

    const session = await getSession();
    if (session?.error) {
      this.cachedAccessToken = null;
      this.cachedExpiresAt = 0;
      const onboardingCandidate = session.pendingOnboarding ?? null;
      await nextAuthSignOut({ redirect: false });
      return { authenticated: false, error: session.error, onboardingCandidate };
    }

    if (session?.accessToken) {
      this.cachedAccessToken = session.accessToken;
      this.cachedExpiresAt = session.accessTokenExpiresAt ?? 0;
      return { authenticated: true, error: null };
    }

    this.cachedAccessToken = null;
    this.cachedExpiresAt = 0;
    return { authenticated: false, error: null };
  }

  async getAuthHeaders(): Promise<Record<string, string>> {
    if (typeof window === 'undefined') return {};

    if (this.needsRefresh()) {
      const session = await getSession();
      if (session?.accessToken) {
        this.cachedAccessToken = session.accessToken;
        this.cachedExpiresAt = session.accessTokenExpiresAt ?? 0;
      } else {
        this.cachedAccessToken = null;
        this.cachedExpiresAt = 0;
      }
    }

    if (!this.cachedAccessToken) return {};
    return { Authorization: `Bearer ${this.cachedAccessToken}` };
  }

  async signInWithKey(): Promise<void> {
    await this.signInWithGoogle();
  }

  async signInWithGoogle(callbackUrl = '/login'): Promise<void> {
    await nextAuthSignIn('google', { callbackUrl });
  }

  async signInWithGoogleIdToken(idToken: string): Promise<void> {
    const res = await nextAuthSignIn('google-id-token', {
      id_token: idToken,
      redirect: false,
    });
    if (res?.error) {
      throw new Error(res.error);
    }
    this.cachedAccessToken = null;
    this.cachedExpiresAt = 0;
    const freshSession = await getSession();
    if (!freshSession?.accessToken) {
      throw new Error('Could not complete sign-in after registration. Please sign in with Google.');
    }
    this.cachedAccessToken = freshSession.accessToken;
    this.cachedExpiresAt = freshSession.accessTokenExpiresAt ?? 0;
  }

  async signOut(): Promise<void> {
    this.cachedAccessToken = null;
    this.cachedExpiresAt = 0;
    if (typeof window !== 'undefined') {
      await nextAuthSignOut({ redirect: false });
    }
  }
}

