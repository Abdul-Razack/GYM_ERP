# GymERP Launch Checklist

## Done and verified

- Verified PostgreSQL schema (`24` application tables), `14` applied migrations, forced RLS on all `23` tenant tables (`13` containing `gymId`/`organizationId` plus `10` child/join tables), and `23` custom triggers on staging.
- Verified PostgreSQL role isolation on staging: `gym_app_user` (`rolsuper = f`, `rolbypassrls = f`) and `gym_admin_user` (`rolsuper = f`, `rolbypassrls = t`).
- Verified `audit_logs` append-only enforcement on staging: `UPDATE`, `DELETE`, and `TRUNCATE` as `gym_app_user` all fail with `ERROR: permission denied for table audit_logs` alongside immutability triggers.
- Verified API startup fail-fast safety rules, Helmet security headers, strict `CORS_ORIGINS`, `@nestjs/throttler` rate limiting with `TRUST_PROXY`, `100kb` JSON/URL body limit preserving `rawBody`, `x-request-id` + structured logging, `/api/v1/health/live` & `/api/v1/health/ready`, and 10s graceful shutdown.
- Verified Auth.js Google OAuth + API HS256 JWT token exchange (`POST /api/v1/auth/exchange`), self-onboarding (`POST /api/v1/onboarding/register`), and strict removal of dev login UI/routes (`404` on dev endpoints, zero dev chunks in Google production build).
- Verified Web security headers (`Content-Security-Policy` nonces + `'strict-dynamic'`, `X-Frame-Options: DENY`, `Referrer-Policy`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`) and Zod v4 `jitless: true` produce zero CSP violations.
- Verified zero secrets (`encryptedConfig`, `webhookSecret`, provider keys, DB URLs, JWT secrets) appear in built Web static chunks or inspected API/browser responses.
- Verified via headless Chromium crawl across all `/dashboard` routes (as `OWNER`) that zero developer words (`Neon`, `Sanity`, `Provider`, `Tenant`, `dataset`, `token`) and zero raw UUID/cuid strings render in page text.
- Verified `TenantGuard` blocks both suspended/cancelled gyms and suspended/cancelled organizations on tenant-scoped routes (`403`), and biometric webhooks block suspended/cancelled gyms (`422`), while `/admin` platform routes remain accessible to `SUPER_ADMIN`.
- Verified ESLint across all packages (`0` errors, `0` warnings), TypeScript typecheck (`api` & `web`), API Jest suite (`14` suites, `73` tests), Google production Web build, and full Playwright E2E suite (`86` passed, `0` failed).

## Human must do before launch

- Add `"express"` directly to `gym-erp/apps/api/package.json` `dependencies` (or eliminate the direct `express` import in `http-hardening.ts`) because bare `node apps/api/dist/main.js` without `pnpm`'s `NODE_PATH` crashes on `Cannot find module 'express'`.
- Update `WebhooksService.verifyAndResolveDevice` (`apps/api/src/modules/webhooks/webhooks.service.ts`) to also reject when the parent organization is `SUSPENDED`/`CANCELLED`, and decide whether `@SkipTenant()` endpoints (`GET /auth/me`, `GET /organizations/current`, `GET /onboarding/status`, `GET /gyms`, `PATCH /users/me`) should reject suspended organizations.
- Build and boot-test the API and Web Dockerfiles (`apps/api/Dockerfile`, `apps/web/Dockerfile`, `infra/docker-compose.prod.example.yml`) on a host with Docker daemon permissions (local `/var/run/docker.sock` returned permission denied).
- Take a full `pg_dump` backup of production DB `gym_erp_central`, verify `gym_app_user` (`NOBYPASSRLS`) and `gym_admin_user` (`BYPASSRLS`) exist, run `prisma migrate deploy` (migrations `10`–`14`), and confirm `migrations = 14`, `rls_tables = 23`, and `custom_triggers = 23` per `docs/runbook.md`.
- Run `docs/sql/cleanup-production-test-data.sql` against production first in dry-run (`ROLLBACK;`), inspect matched rows, then commit only if residual test organizations or `trg_test_payment_reconcile` exist.
- Configure Google Cloud OAuth consent screen and production redirect URI (`https://<web-domain>/api/auth/callback/google`) per `gym-erp/apps/web/GOOGLE_SETUP.md`.
- Generate and inject production secrets (`AUTH_JWT_SECRET`, `AUTH_SECRET`, `PROVIDER_ENCRYPTION_KEY`, `GOOGLE_CLIENT_ID`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`) and set `NODE_ENV=production`, `AUTH_MODE=jwt`, `DEV_AUTH=false`, `FAKE_CONTENT_STORE=false`, `SWAGGER_ENABLED=false`, `CORS_ORIGINS`, `TRUST_PROXY`, `NEXT_PUBLIC_AUTH_MODE=google`, and `NEXT_PUBLIC_API_URL`.
- Verify `/api/v1/health/ready` returns `200` (`ok`), connect a staging Sanity project via `/admin/providers` and run `apps/api/scripts/live-content-smoke.mjs` against staging (`NODE_ENV=staging`), then verify Google login and Super Admin flows post-deploy.
- Schedule future post-launch roadmap work outside v1 if required: BullMQ background provisioning, per-gym Neon DB routing, automated Neon/Sanity usage metering & alerts, Razorpay/Stripe online checkout, Media storage, and table partitioning on `attendance_records`/`audit_logs`.

