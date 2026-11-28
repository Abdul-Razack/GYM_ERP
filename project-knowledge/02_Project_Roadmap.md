# 02 — Project Roadmap
> Version 1.1 | November 2026 | Status: Updated to Match Implemented Codebase

---

## Vision

Build a strong, enterprise-grade, multi-tenant Gym Management SaaS platform.

> **SANITY-FIRST STORAGE + MINIMAL NEON + CENTRALIZED SAAS CONTROL + GYM-SPECIFIC BILLING**

---

## Roadmap Overview

| Phase | Name | Focus | Outcome | Status |
|-------|------|-------|---------|--------|
| 0 | Foundation & Planning | Architecture, Dual Portal Specs, Security Rules | Architecture locked | ✅ Completed |
| 1 | Project Skeleton | Monorepo + Auth.js Google/Dev + Core Shells + CI | Clean setup | ✅ Completed |
| 2 | Multi-Tenant + Providers | Central RLS, Encrypted Sanity/Neon Connections, Self-Onboarding | Tenant-safe onboarding (manual creds; auto-provisioning pending) | ⚠️ Partial |
| 3 | Storage Architecture | Per-Gym Sanity Content + PostgreSQL Operational Schema + RLS | Data layer ready | ✅ Completed |
| 4 | Core Gym Application | Members, Attendance, Plans, Trainers, Billing, Branches, Staff, Content | Gym can operate end-to-end | ✅ Completed |
| 5 | Usage + Billing | SaaS Invoicing & Reconciliation (Usage Metering & Razorpay/Stripe Pending) | Manual billing live; automated metering pending | ⚠️ Partial |
| 6 | Super Admin Control | Platform Overview, Gyms, Orgs, Providers, Suspend/Reactivate, Audit Logs | Platform control live | ✅ Completed |
| 7 | Hardening & Testing | RLS + DB/API/Playwright E2E, CSP, Rate Limits, Logging, Startup Safety | Production hardened | ✅ Completed |
| 8 | Production Go-Live | Dockerfiles, Compose, CI/CD Workflows, Architecture Docs & Cutover Runbook | Ready for operator cutover | ⏳ Ready for Cutover |

---

## Detailed Phase Breakdown

### Phase 0 — Foundation & Planning ✅ COMPLETED
- Architecture principles locked
- Technology stack finalized
- Folder structure defined
- Database strategy (Soft Normalization + strict PostgreSQL RLS) decided
- Coding standards written
- Full Knowledge Transfer document created

---

### Phase 1 — Project Skeleton & Infrastructure ✅ COMPLETED
- Monorepo (`pnpm` + Turborepo)
- `apps/web` (Next.js 15 + Tailwind)
- `apps/api` (NestJS + TypeScript)
- `packages/database` (Prisma + PostgreSQL)
- `packages/shared` (common enums & types)
- Auth.js v5 + Google OAuth (and dev header mode disabled cleanly outside local dev)
- Gym Owner & Super Admin portal shells
- Environment examples + GitHub Actions CI

---

### Phase 2 — Multi-Tenant Core + Provider Connections ⚠️ PARTIAL
**Implemented:**
- Organization, Gym, Branch, UserGymAccess models in Central PostgreSQL
- Mandatory `TenantGuard` + `PrismaService.withTenant` + forced PostgreSQL RLS (23 tables)
- Encrypted Sanity & Neon connection storage (AES-256-GCM, `${gymId}:${providerType}` AAD)
- Super Admin connection management & validation endpoints
- Self-serve new gym owner onboarding (`/onboarding` -> `POST /onboarding/register`) creating a `TRIAL` gym

**Not built yet:**
- Background provisioning queue (BullMQ)
- Automatic Neon/Sanity resource creation via provider APIs
- Per-gym Neon SQL query routing (all operational SQL currently runs in Central PostgreSQL)

---

### Phase 3 — Storage Architecture ✅ COMPLETED
- Sanity content integration (`SanityContentStore`) for exercises, workout plans, and announcements with per-gym connection decryption and mandatory `gymId` GROQ filters
- Normalized PostgreSQL schema with composite FKs, RLS policies, column grants, and immutability/reconciliation triggers

---

### Phase 4 — Core Gym Application Features ✅ COMPLETED
- Member management & profile views
- Membership plans, immutable plan versions, subscriptions, and freezes
- Check-in kiosk & attendance history + biometric webhook ingestion
- Trainer management & member assignments
- Member billing, GST invoices, print view, and payment recording
- Branches, staff access, gym settings, and audit log viewer
- Exercise library, workout plans, and branch-targeted announcements

---

### Phase 5 — Usage Monitoring & Billing Engine ⚠️ PARTIAL
**Implemented:**
- Super Admin SaaS invoices & payment reconciliation triggers (`invoices`, `payment_transactions`)
- Platform billing views (`/admin/saas-billing`)

**Not built yet:**
- Automated Neon & Sanity usage collectors
- Threshold alerts (70% / 80% / 90% / 100%)
- Online payment checkout integration (Razorpay / Stripe)

---

### Phase 6 — Super Admin Dashboard ✅ COMPLETED
- Platform overview stats (`/admin`)
- Organization & gym search/filtering
- Connection management (`/admin/providers`)
- Suspend / reactivate gym controls (never deleting data)
- Platform audit logs & SaaS billing

---

### Phase 7 — Hardening & Enterprise Quality ✅ COMPLETED
- Database isolation, concurrency, and trigger verification suites
- NestJS API unit + E2E tests (auth JWT, billing, content, hardening, onboarding, platform admin, providers, startup safety, webhooks)
- Playwright E2E browser suite across auth, gym workflows, onboarding, admin, content, and hardening
- Helmet, strict CORS, CSP nonce middleware, rate limiting behind `TRUST_PROXY`, 100kb JSON limit, structured logging with `x-request-id`, health probes (`/health/live`, `/health/ready`), graceful shutdown

---

### Phase 8 — Production Go-Live ⏳ READY FOR CUTOVER
**Ready in repo:**
- Non-root Dockerfiles (`apps/api/Dockerfile`, `apps/web/Dockerfile`) and Compose files (`infra/`)
- CI & migration-drift workflows (`.github/workflows/`)
- System architecture doc (`docs/ARCHITECTURE.md`), DB cleanup SQL, and cutover runbook (`docs/runbook.md`)

**Operator actions remaining:**
- Provision production DB & secrets
- Run production DB cutover (migrations 10–14 + verification checks)
- Clean historical test rows if present
- Deploy containers & verify live endpoints

---

## Current Status

| Phase | Status |
|-------|--------|
| Phase 0 | ✅ COMPLETED |
| Phase 1 | ✅ COMPLETED |
| Phase 2 | ⚠️ PARTIAL (Auto-provisioning & per-gym Neon routing pending) |
| Phase 3 | ✅ COMPLETED |
| Phase 4 | ✅ COMPLETED |
| Phase 5 | ⚠️ PARTIAL (Usage metering, threshold alerts & Razorpay/Stripe pending) |
| Phase 6 | ✅ COMPLETED |
| Phase 7 | ✅ COMPLETED |
| Phase 8 | ⏳ READY FOR OPERATOR CUTOVER |

---

*Updated from `Project_Roadmap.docx` baseline to reflect actual repository status.*
