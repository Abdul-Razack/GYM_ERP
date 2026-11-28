# Google Sign-In Setup (`apps/web`)

GymERP uses Auth.js v5 (`next-auth`) in the web app to sign existing users in with Google and exchange the Google ID token via `POST /api/v1/auth/exchange` on the API. Self-registration is disabled: the user's email must already exist with status `ACTIVE` in your database.

## 1. Create a Google Cloud Project and OAuth Client

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create a project.
2. Go to **APIs & Services -> OAuth consent screen**:
   - Choose **External** (or **Internal** if using a single Google Workspace organization).
   - Enter your app name (for example, `GymERP`), user support email, and developer contact email.
   - Add the standard scopes `openid`, `email`, and `profile`.
   - While testing in **Testing** publishing status, add the email addresses of your test users under **Test users**.
3. Go to **APIs & Services -> Credentials -> Create Credentials -> OAuth client ID**:
   - Application type: **Web application**.
   - **Authorized JavaScript origins**:
     - Local development: `http://localhost:3000` (and `http://localhost:3002` if running the web app on port `3002`)
     - Production: `https://app.yourdomain.com`
   - **Authorized redirect URIs**:
     - Local development: `http://localhost:3000/api/auth/callback/google` (and `http://localhost:3002/api/auth/callback/google` if using port `3002`)
     - Production: `https://app.yourdomain.com/api/auth/callback/google`
4. Copy the generated **Client ID** and **Client Secret**.

## 2. Generate Signing Secrets

Run locally to create strong 32+ byte random secrets:

```sh
openssl rand -hex 32   # use for AUTH_SECRET
openssl rand -hex 32   # use for AUTH_JWT_SECRET (must match apps/api)
```

## 3. Configure Environment Variables

### `apps/web/.env.local` (or deployment env)

```env
PORT=3000
NEXT_PUBLIC_API_URL=http://localhost:3000/api/v1
API_INTERNAL_URL=http://127.0.0.1:3001
NEXT_PUBLIC_AUTH_MODE=google
NEXT_PUBLIC_DEV_AUTH=false

AUTH_SECRET=<generated-auth-secret>
AUTH_GOOGLE_ID=<google-oauth-client-id>
AUTH_GOOGLE_SECRET=<google-oauth-client-secret>
AUTH_JWT_SECRET=<shared-32-plus-char-jwt-secret>
```

### `apps/api/.env` (or deployment env)

```env
PORT=3001
AUTH_MODE=jwt
DEV_AUTH=false
AUTH_JWT_SECRET=<same-shared-32-plus-char-jwt-secret>
GOOGLE_CLIENT_ID=<same-google-oauth-client-id>
ALLOWED_ORIGINS=http://localhost:3000
```

> Never commit `.env` or `.env.local` files or paste real secrets into documentation.

