# GymERP System Architecture

Simple overview of what runs in production today and what is planned later.

## 1. Repository Layout

- `gym-erp/apps/web` — Next.js 15 frontend (App Router, Tailwind CSS, Auth.js v5, React Query).
- `gym-erp/apps/api` — NestJS REST API (`/api/v1/*`, Swagger docs in non-prod, Prisma ORM).
- `gym-erp/packages/database` — Prisma schema, SQL migrations (PostgreSQL RLS + triggers), and `withTenant` helper.
- `gym-erp/packages/shared` — Shared enums and constants used by API and Web.

## 2. Database & Tenant Isolation

- **One central PostgreSQL database** stores all operational tables (24 application tables + `_prisma_migrations`), including organizations, gyms, branches, users, members, trainers, plans, subscriptions, invoices, payments, attendance, devices, provider connections, and audit logs.
- **23 tenant-scoped tables** enforce PostgreSQL Row-Level Security (`ENABLE` + `FORCE ROW LEVEL SECURITY`).
- **Two PostgreSQL roles**:
  - `gym_app_user` (`NOSUPERUSER`, `NOBYPASSRLS`) handles normal API requests inside `PrismaService.withTenant` (`set_config('app.current_gym_id', ...)`, `set_config('app.current_organization_id', ...)`).
  - `gym_admin_user` (`NOSUPERUSER`, `BYPASSRLS`) runs only platform-admin operations (`/admin`), self-onboarding registration (`/onboarding/register`), webhook tenant resolution, and readiness checks.
- **Security triggers & grants** block updating `audit_logs`, guard invoice totals and payment reconciliation atomically, and restrict column updates on sensitive tables.

## 3. Content Storage (Per-Gym Sanity)

- Exercises, workout plans, and announcements live in each gym's own Sanity dataset.
- Connection credentials are encrypted at rest in `provider_connections` using AES-256-GCM with AAD `${gymId}:SANITY` (`PROVIDER_ENCRYPTION_KEY`).
- Only `apps/api` decrypts credentials and queries Sanity (`SanityContentStore`), adding an explicit `gymId` filter in every GROQ query. The browser never contacts Sanity or receives tokens or project IDs.

## 4. Auth & Request Flow

```text
Browser
  │
  ▼ HTTPS + CSP Nonce + Security Headers
apps/web (Next.js 15, Auth.js v5 Google OAuth)
  │  Mints short-lived HS256 JWT (AUTH_JWT_SECRET) server-side
  ▼
apps/api (NestJS /api/v1/*)
  ├─ RequestIdMiddleware + RequestLoggingInterceptor (x-request-id, structured JSON)
  ├─ Helmet + CORS_ORIGINS whitelist + 100kb JSON body limit
  ├─ AppThrottlerGuard (global 120/min/IP + stricter auth/onboarding/webhook/write limits)
  ├─ AuthGuard (JWT Bearer verification via JwtAuthProvider; DevHeaderAuthProvider disabled in prod)
  ├─ TenantGuard + RolesGuard (verifies gym status ACTIVE/TRIAL, branch scope, role permissions)
  ├─ Domain Services
  │    ├─ PostgreSQL operational data ──▶ PrismaService.withTenant ──▶ Central PostgreSQL (RLS)
  │    └─ Exercises / Plans / News    ──▶ ContentStore (Sanity)    ──▶ Gym Sanity Dataset
  └─ Platform / Onboarding endpoints  ──▶ ADMIN_DATABASE_URL       ──▶ Central PostgreSQL
```

## 5. Health, Observability & Hardening

- `GET /api/v1/health/live` — Liveness probe (always 200 if process is up).
- `GET /api/v1/health/ready` — Verifies DB connectivity, `gym_app_user` has `NOSUPERUSER`/`NOBYPASSRLS`, and required production env vars are present (returns 503 if not ready, never leaks secrets).
- Graceful shutdown drains HTTP connections (`enableShutdownHooks` + Prisma disconnect, 10s timeout).

## 6. Not Built Yet

| Feature | Current State | Where Tracked |
|---|---|---|
| Per-gym Neon DB routing | Super Admin can save/validate encrypted Neon metadata (`provider_connections`), but all SQL traffic runs against Central PostgreSQL with RLS. | Future multi-DB routing phase |
| Auto-provisioning (BullMQ) | No background job queue yet; Super Admin connects existing Sanity/Neon credentials manually. | Future Phase 2 automation |
| Usage metering & alerts | Super Admin SaaS billing invoices exist (`invoices`, `payment_transactions`), without automated Neon/Sanity quota collectors or 70/80/90/100% alerts. | Future Phase 5 automation |
| Online payment gateway | Payments are recorded manually in `/dashboard/billing` and `/admin/saas-billing`; Razorpay/Stripe checkout is not wired. | Future Phase 5 payments |

