import type { AuthProvider, DevUserOption } from './auth-provider';

const DEV_USER_STORAGE_KEY = 'gymerp_dev_user_id';
const DEV_RECENT_USERS_KEY = 'gymerp_dev_recent_users';

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

export class DevHeaderAuthProvider implements AuthProvider {
  public readonly mode = 'dev' as const;

  isEnabled(): boolean {
    const mode = process.env.NEXT_PUBLIC_AUTH_MODE?.trim().toLowerCase();
    if (mode === 'dev') return true;
    if (mode === 'google') return false;
    return process.env.NEXT_PUBLIC_DEV_AUTH === 'true';
  }

  getStoredSessionKey(): string | null {
    if (!isBrowser() || !this.isEnabled()) {
      return null;
    }
    const stored = window.localStorage.getItem(DEV_USER_STORAGE_KEY)?.trim() ?? '';
    return stored.length > 0 ? stored : null;
  }

  async resolveInitialSession() {
    const key = this.getStoredSessionKey();
    return { authenticated: Boolean(key), error: null };
  }

  async getAuthHeaders(): Promise<Record<string, string>> {
    if (!this.isEnabled()) return {};
    const userId = this.getStoredSessionKey();
    if (!userId) return {};
    return { 'x-user-id': userId };
  }

  async signInWithKey(userId: string): Promise<void> {
    if (!isBrowser()) return;
    const clean = userId.trim();
    if (!clean) {
      throw new Error('Please choose or enter a test account to sign in.');
    }
    window.localStorage.setItem(DEV_USER_STORAGE_KEY, clean);
  }

  async signInWithGoogle(_callbackUrl?: string): Promise<void> {
    throw new Error('Google sign-in is only enabled in Google auth mode.');
  }

  async signOut(): Promise<void> {
    if (!isBrowser()) return;
    window.localStorage.removeItem(DEV_USER_STORAGE_KEY);
  }
}

export function loadRecentDevUsers(): DevUserOption[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(DEV_RECENT_USERS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DevUserOption =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as Record<string, unknown>).id === 'string' &&
        typeof (item as Record<string, unknown>).label === 'string' &&
        typeof (item as Record<string, unknown>).roleLabel === 'string',
    );
  } catch {
    return [];
  }
}

export function rememberDevUser(option: DevUserOption): void {
  if (!isBrowser()) return;
  const existing = loadRecentDevUsers().filter((item) => item.id !== option.id);
  const next = [option, ...existing].slice(0, 8);
  window.localStorage.setItem(DEV_RECENT_USERS_KEY, JSON.stringify(next));
}
