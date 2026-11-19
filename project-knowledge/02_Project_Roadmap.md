# 02 — Project Roadmap
> Version 1.0 | November 2026 | Status: Approved for Execution

---

## Vision

Build a strong, enterprise-grade, multi-tenant Gym Management SaaS platform.

> **SANITY-FIRST STORAGE + MINIMAL NEON + CENTRALIZED SAAS CONTROL + GYM-SPECIFIC BILLING**

---

## Roadmap Overview

| Phase | Name | Focus | Outcome | Status |
|-------|------|-------|---------|--------|
| 0 | Foundation & Planning | Architecture, Dual Portal Specs, 16 Rules | Architecture locked | ✅ Completed |
| 1 | Project Skeleton | Monorepo + Auth.js + Core Shells | Clean setup | 🚀 Ready for Implementation |
| 2 | Multi-Tenant + Providers | Neon (API Key + URI) & Sanity Setup | Guided onboarding | ⏳ Pending |
| 3 | Storage Architecture | Sanity Schemas + Minimal Neon | Data layer ready | ⏳ Pending |
| 4 | Core Gym Application | Members, Attendance, Plans, Trainers | Gym can operate | ⏳ Pending |
| 5 | Usage + Billing | Metering, Invoicing, Gateway | Revenue engine | ⏳ Pending |
| 6 | Super Admin Control | Fleet Management & Suspend Engine | Platform control | ⏳ Pending |
| 7 | Hardening & Testing | 16-Rule Enterprise Isolation Tests | Enterprise grade | ⏳ Pending |
| 8 | Production Go-Live | Containerization & Orchestration | Live Release | ⏳ Pending |

---

## Detailed Phase Breakdown

### Phase 0 — Foundation & Planning ✅ COMPLETED
- Architecture principles locked
- Technology stack finalized
- Folder structure defined
- Database strategy (Soft Normalization) decided
- Coding standards written
- Full Knowledge Transfer document created

---

### Phase 1 — Project Skeleton & Infrastructure
**Goal:** Create a clean, working foundation.

- Create monorepo (pnpm + Turborepo)
- Setup `apps/web` (Next.js 15 + Tailwind + shadcn/ui)
- Setup `apps/api` (NestJS + TypeScript)
- Setup `packages/database` (Prisma + Central Neon)
- Setup `packages/shared` (common types)
- Configure Auth.js + Google OAuth
- Basic Gym Owner login + Super Admin login
- Environment management + basic CI

**Exit Criteria:** User can login as Gym Owner and as Super Admin.

---

### Phase 2 — Multi-Tenant Core + Provider Connections
**Goal:** A gym can fully register and get its own Neon + Sanity resources.

- Organization, Gym, Branch models in Central DB
- Tenant Resolver middleware (mandatory)
- Neon connection flow (Create New / Connect Existing)
- Sanity connection flow (Create New / Connect Existing)
- Secure encrypted credential storage
- Background provisioning engine (BullMQ)
- Automatic project/database/dataset creation
- Connection testing + tenant isolation check
- Complete guided registration flow

**Exit Criteria:** New gym can register end-to-end and receive working Neon + Sanity resources.

---

### Phase 3 — Storage Architecture
**Goal:** Data layer is correctly designed and ready.

- Design and implement Sanity schemas (primary data)
- Design minimal Neon schemas (essential operational data only)
- Tenant-aware data access layer
- Soft normalization implementation
- Object storage integration (if needed)

**Exit Criteria:** Clear separation of Sanity vs Neon. Data access is tenant-safe.

---

### Phase 4 — Core Gym Application Features
**Goal:** Gym owners can actually run their gym.

- Member management
- Membership plans & subscriptions
- Attendance system
- Trainer management
- Workout plans & exercise library
- Announcements and content

**Exit Criteria:** A gym can manage members, take attendance, and run basic operations.

---

### Phase 5 — Usage Monitoring & Billing Engine
**Goal:** Platform can measure usage and generate revenue.

- Neon usage collector
- Sanity usage collector
- Threshold alerts (70% / 80% / 90% / 100%)
- Cost calculation + configurable markup
- Invoice generation
- Payment integration (Razorpay / Stripe)
- Maintenance charges (separate)

**Exit Criteria:** System can track usage, alert, and bill gyms correctly.

---

### Phase 6 — Super Admin Dashboard
**Goal:** Full platform control.

- Global dashboard (stats, alerts, revenue)
- Gym & branch management
- Connection management
- Suspend / Reactivate gym
- View usage, invoices, payment history
- Controlled deletion workflows

**Exit Criteria:** Super Admin can fully control every gym's lifecycle.

---

### Phase 7 — Hardening & Enterprise Quality
**Goal:** Make the system strong and production-ready.

- Tenant isolation testing
- Security hardening & audit
- Performance and load testing
- Provider failure & recovery testing
- Code quality review
- Error handling and observability

**Exit Criteria:** System passes security, isolation, and reliability checks.

---

### Phase 8 — Production Go-Live
**Goal:** Launch the live system.

- Production environment setup
- Final security review
- Monitoring and alerting live
- Soft launch with limited gyms
- Full public release

**Exit Criteria:** Platform is live and stable.

---

## Execution Rules

- Never skip a phase
- Finish one phase completely → Review → Then move to next
- Every phase must meet its Exit Criteria before starting the next
- Architecture principles are non-negotiable
- Quality over speed — strong foundation first

---

## Current Status

| Phase | Status |
|-------|--------|
| Phase 0 | ✅ COMPLETED |
| Phase 1 | ✅ COMPLETED |
| Phase 2 | ✅ COMPLETED |
| Phase 3 | ✅ COMPLETED |
| Phase 4 | ✅ COMPLETED |
| Phase 5 | ✅ COMPLETED |
| Phase 6 | ✅ COMPLETED |
| Phase 7 | ✅ COMPLETED |
| Phase 8 | ✅ COMPLETED |

---

*Source: Project_Roadmap.docx*

