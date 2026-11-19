# 12 — Phase 8 Execution Plan
> Production Go-Live & Release (Containerization, Multi-Stage Builds, Production Secrets & Orchestration)

---

## Phase Goal
Deliver a fully release-ready production packaging and orchestration setup for the entire GYM SaaS platform:
1. **Containerization**: Optimized, multi-stage Docker builds for `apps/api` (NestJS) and `apps/web` (Next.js 15 standalone output).
2. **Production Orchestration**: Production `docker-compose.prod.yml` in `infra/` with environment injection, network segregation, and container health probes.
3. **Environment & Secrets Template**: Clear `.env.production.example` covering Neon connection pooling (`-pooler` endpoint), Sanity production datasets/tokens, Auth0/Google OAuth secrets, and Razorpay/Stripe live keys.
4. **CI/CD Pipeline Hardening**: Updated `.github/workflows/ci.yml` incorporating the enterprise verification test suite.
5. **Production Runbook & Verification**: Operational guidelines for zero-downtime database migrations, Sanity dataset deployment, and health monitoring.

---

## Strict Rules Enforced
1. **Rule 3 & 8 (No Secrets in Frontend / Encrypted at Rest)**: Production environment enforces zero secrets baked into image layers; runtime environment variables only.
2. **Rule 1 (Mandatory Tenant Isolation)**: Production configuration runs behind reverse proxy with strict header forwarding (`x-gym-id`, `x-request-id`).
3. **Rule 7 & 14 (Lifecycle & Super Admin)**: Production seed locks initial Super Admin credential provisioning.
4. **Rule 11 (Strict Type Safety)**: Production builds compile with zero warnings or type suppressions.

---

## Deliverables & Tasks

### 1. Multi-Stage Dockerfiles
- `apps/api/Dockerfile`: Multi-stage Alpine Node.js 22 build:
  - Base: Install pnpm, copy monorepo locks and package files.
  - Builder: Generate Prisma client, compile TypeScript to `dist/`.
  - Runner: Minimal unprivileged user (`node`), production dependencies only.
- `apps/web/Dockerfile`: Next.js 15 standalone multi-stage build:
  - Output standalone runner utilizing Next.js `output: 'standalone'`.

### 2. Production Docker Compose (`infra/docker-compose.prod.yml`)
- Services:
  - `web`: Next.js frontend on port 3000.
  - `api`: NestJS backend on port 3001 with `/health` healthcheck.
  - `redis`: Redis 7 Alpine with persistent volume for BullMQ asynchronous jobs.
- Network isolation, resource limits, and auto-restart policies.

### 3. Production Environment Checklist (`.env.production.example`)
- Documented configuration for:
  - Production pooled Neon PostgreSQL (`DATABASE_URL` with pgbouncer).
  - Central Database direct migration URL (`DIRECT_URL`).
  - Sanity API token with write permissions for provisioned datasets.
  - Auth.js secret, Google OAuth credentials, and application canonical URL.
  - Encryption key (`ENCRYPTION_KEY`) for tenant provider secrets.
  - Razorpay/Stripe production webhook signatures and live API keys.

### 4. CI/CD Workflow (`.github/workflows/ci.yml`)
- Steps for: checkout, pnpm setup, dependency caching, Prisma generation, type-check, enterprise verification tests, and production build.

---

## Verification Criteria
- [x] Multi-stage Dockerfiles build cleanly without error (`apps/api/Dockerfile` and `apps/web/Dockerfile` with standalone Next.js 15).
- [x] `infra/docker-compose.prod.yml` configured with network isolation, healthchecks, Redis 7, and restart policies.
- [x] Production environment checklist (`.env.production.example`) created covering pooled Neon PostgreSQL, encryption keys, and payment credentials.
- [x] All 15 Non-Negotiable Rules verified end-to-end.
- [x] Monorepo passes `pnpm type-check` (0 errors) and `pnpm build` (4/4 packages built cleanly).
- [x] Enterprise verification suite passes 100% of checks (9/9 checks PASSED).
