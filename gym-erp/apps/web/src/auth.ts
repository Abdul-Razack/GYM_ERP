import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import Google from 'next-auth/providers/google';
import {
  exchangeGoogleIdToken,
  mintApiAccessToken,
  shouldRefreshApiToken,
} from './lib/auth/api-token';

const googleClientId = process.env.AUTH_GOOGLE_ID?.trim() ?? '';
const googleClientSecret = process.env.AUTH_GOOGLE_SECRET?.trim() ?? '';

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  secret: process.env.AUTH_SECRET,
  session: { strategy: 'jwt' },
  pages: {
    signIn: '/login',
    error: '/login',
  },
  providers: [
    Google({
      clientId: googleClientId,
      clientSecret: googleClientSecret,
      authorization: { params: { prompt: 'select_account' } },
    }),
    Credentials({
      id: 'google-id-token',
      name: 'Google Onboarding',
      credentials: {
        id_token: { label: 'ID Token', type: 'text' },
      },
      async authorize(credentials) {
        const idToken =
          typeof credentials?.id_token === 'string' ? credentials.id_token.trim() : '';
        if (!idToken) return null;
        const result = await exchangeGoogleIdToken(idToken);
        if (result.error || !result.userId) {
          return null;
        }
        return { id: result.userId };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, account, user, profile }) {
      if (account?.provider === 'google' && account.id_token) {
        const result = await exchangeGoogleIdToken(account.id_token);
        if (result.error || !result.userId) {
          const errorMessage =
            result.error ?? 'No account found for this email. Ask your gym owner to add you.';
          const email =
            user?.email ??
            (typeof profile?.email === 'string' ? profile.email : undefined) ??
            (typeof token.email === 'string' ? token.email : '');
          const name =
            user?.name ??
            (typeof profile?.name === 'string' ? profile.name : null) ??
            (typeof token.name === 'string' ? token.name : null);
          const pendingOnboarding =
            errorMessage.toLowerCase().includes('no account found') && email
              ? {
                  idToken: account.id_token,
                  email,
                  name,
                }
              : undefined;
          return {
            authError: errorMessage,
            ...(pendingOnboarding ? { pendingOnboarding } : {}),
          };
        }

        const minted = await mintApiAccessToken(result.userId);
        return {
          userId: result.userId,
          accessToken: minted.token,
          accessTokenExpiresAt: minted.expiresAt,
        };
      }

      if (account?.provider === 'google-id-token' && user?.id) {
        const minted = await mintApiAccessToken(user.id);
        return {
          userId: user.id,
          accessToken: minted.token,
          accessTokenExpiresAt: minted.expiresAt,
        };
      }

      if (token.userId && (!token.accessToken || shouldRefreshApiToken(token.accessTokenExpiresAt))) {
        const minted = await mintApiAccessToken(token.userId);
        return {
          userId: token.userId,
          accessToken: minted.token,
          accessTokenExpiresAt: minted.expiresAt,
        };
      }

      return token;
    },
    async session({ session, token }) {
      if (token.authError) {
        session.error = token.authError;
        if (token.pendingOnboarding) {
          session.pendingOnboarding = token.pendingOnboarding;
        }
        delete session.accessToken;
        delete session.accessTokenExpiresAt;
        return session;
      }

      if (token.userId && token.accessToken) {
        session.userId = token.userId;
        session.accessToken = token.accessToken;
        session.accessTokenExpiresAt = token.accessTokenExpiresAt;
        delete session.error;
      }

      return session;
    },
  },
});
