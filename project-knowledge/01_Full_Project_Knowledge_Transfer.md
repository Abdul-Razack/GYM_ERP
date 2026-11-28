# 01 — Full Project Knowledge Transfer
> Version 1.0 | November 2026 | Status: Ready for Implementation

---

## What We Are Building

A **multi-tenant Gym Management SaaS** platform.

- Individual gyms and gym franchises register and manage operations through our interface
- Each gym connects its own **Neon** (database) and **Sanity** (CMS) accounts
- Infrastructure is auto-provisioned after authorization
- Gym owner never needs to understand Neon or Sanity directly

### Core Philosophy (Never Break This)

> **SANITY-FIRST STORAGE + MINIMAL NEON + CENTRALIZED SAAS CONTROL + GYM-SPECIFIC BILLING**

---

## High-Level Architecture

### Three Main Systems

| # | System | Role |
|---|--------|------|
| 1 | Gym SaaS Platform (Next.js + NestJS) | Central control plane |
| 2 | Neon PostgreSQL | Minimal operational DB (per gym/branch) |
| 3 | Sanity.io | Primary data & content layer (per gym/branch) |

### Dual-Portal Surface Architecture

The system strictly divides user surfaces into two completely isolated environments:

| Portal | URL Route | Target Audience | Primary Responsibility |
|--------|-----------|-----------------|------------------------|
| **Super Admin Control Plane** | `/admin` | SaaS Platform Owner | Fleet oversight: monitor all platform gyms, aggregate MRR, tenant database health, provider status, suspension/reactivation engine. |
| **Single Gym Owner Portal** | `/dashboard` | Gym Owner & Front-Desk Staff | Daily business operations: members directory, front-desk check-in station, membership plans, coaching staff, member notices, and SaaS billing. |

> **UX Golden Rule**: The Single Gym Owner Portal (`/dashboard`) must strictly focus on running **that single gym**. It must NEVER display internal developer architecture terms (e.g. "Tenant Resolver", "Neon Provider Engine", "(Sanity)") or expose raw internal database UUIDs. It must look and behave like professional gym management software.

### Request Flow

```
Gym Application → SaaS Backend → Tenant Resolver → Correct Neon + Correct Sanity
```

> Every request must resolve **Organization + Gym + Branch** before touching any provider resource.
> Frontend **never** receives unrestricted provider credentials.

### ID Model

| Entity | Format |
|--------|--------|
| User | `USER-xxx` |
| Organization | `ORG-xxx` |
| Gym | `GYM-xxx` |
| Branch | `BR-xxx` |

Central DB stores only: mappings, billing, usage, permissions, control data.

### Branch Infrastructure Options

When creating a branch:
- **Option A** — Separate Accounts: branch connects its own Neon + Sanity
- **Option B** — Use Existing Franchise Accounts: create separate projects inside parent's accounts

---

## Storage Strategy (Architecture V2.1)

### Neon PostgreSQL — Operational & Transactional Core (21 Entities)
All relational, transactional, and tenant-isolated operations reside in central Neon PostgreSQL:
- **Tenant Hierarchy**: `Organization`, `Gym`, `Branch`
- **Auth & Access**: `User`, `UserGymAccess` (with cross-organization protection trigger)
- **Members & Subscriptions**: `Member`, `MembershipPlan`, `MemberSubscription` (with historical plan/price snapshots)
- **Trainers**: `Trainer`, `TrainerCertification` (1NF normalized with renewal tracking), `Specialty`, `TrainerSpecialty`, `TrainerAssignment` (composite-locked to gym)
- **Attendance & Hardware**: `AttendanceRecord` (single open check-in constraint & duration validation), `AttendanceDevice` (HAL device registry)
- **Infrastructure**: `ProviderConnection` (encrypted Neon & Sanity credentials)
- **SaaS Platform Billing**: `Invoice`, `PaymentTransaction` (reconciled formula & idempotency)
- **Gym-Member Billing**: `MemberInvoice`, `MemberPayment` (isolated member billing domain)
- **Audit Ledger**: `AuditLog` (append-only immutable audit trail)

### Sanity.io — Editorial CMS & Media Layer
- Workout plans & routines (CMS-managed templates)
- Exercise library (descriptions, video links, instructions)
- Announcements, member notices, and marketing banners
- Promotional media assets, gym galleries, and rich text content

### Normalization & Security Rules
- **3NF-oriented transactional schema with deliberate historical snapshots and derived-value storage**
- Strict composite foreign keys (`gymId, organizationId` and `branchId, gymId`) enforce tenant isolation at database level
- PostgreSQL Row-Level Security (RLS) policies enforce zero data leakage across gyms
- All monetary fields use `NUMERIC(12,2)` (never Float) with CHECK constraints
- All inter-module communication is strictly ID-only (`gymId`, `branchId`, `memberId`)

---

## Major Features

| Feature | Key Points |
|---------|-----------|
| **A. Registration & Onboarding** | Google OAuth → collect gym info → generate IDs → guided Neon + Sanity connection → auto-provision → test → activate |
| **B. Multi-Tenant Core** | Org/Gym/Branch models, Tenant Resolver, RBAC, strict isolation |
| **C. Provider Integration** | OAuth/API token for Neon + Sanity, encrypted credentials, BullMQ provisioning jobs |
| **D. Core Gym App** | Members, memberships, attendance, trainers, workouts, content |
| **E. Usage Monitoring** | Neon + Sanity usage via APIs, alert at 70% / 80% / 90% / 100% |
| **F. Billing Engine** | Provider cost → markup → invoice → payment (Razorpay/Stripe) |
| **G. Super Admin Dashboard** | Global overview, activate/suspend/reactivate, usage + invoices |
| **H. Suspension Logic** | Block login → revoke sessions → block backend → stop jobs. Data never auto-deleted |

---

## Technology Stack

| Layer | Technology |
|-------|------------|
| Frontend | Next.js 15 (App Router) + React + TypeScript + Tailwind + shadcn/ui |
| Backend | NestJS + TypeScript |
| Central DB | Neon PostgreSQL + Prisma |
| Gym DB | Neon PostgreSQL (minimal, per gym/branch) |
| Primary Data / CMS | Sanity.io |
| Auth | Auth.js (NextAuth) + Google OAuth |
| Jobs | BullMQ + Redis |
| Object Storage | Cloudflare R2 or AWS S3 |
| Payments | Razorpay (primary) / Stripe |
| Monorepo | pnpm workspaces + Turborepo |
| Hosting | Vercel (Frontend) + Railway / Render / Fly.io (API) |

---

## Monorepo Structure

```
gym-saas/
├── apps/
│   ├── web/           → Next.js (Gym Owner + Super Admin)
│   └── api/           → NestJS backend
├── packages/
│   ├── database/      → Prisma schema (Central Control DB)
│   ├── shared/        → Shared types, constants, utils
│   └── config/        → ESLint, TypeScript, Prettier
├── infra/             → Docker, deployment configs
├── docs/              → All documentation
└── .github/workflows/ → CI/CD
```

---

## Development Phases

| Phase | Name | Outcome |
|-------|------|---------|
| 1 | Project Skeleton | Login working |
| 2 | Multi-Tenant + Providers | Gym can fully register |
| 3 | Storage Architecture | Data layer ready |
| 4 | Core Gym Features | Gym can operate |
| 5 | Usage + Billing | Revenue engine ready |
| 6 | Super Admin | Platform controllable |
| 7 | Hardening | Enterprise ready |
| 8 | Go-Live | Live system |

---

## 16 Non-Negotiable Rules

1. Multi-tenant — tenant isolation mandatory on every request
2. Sanity-first — Neon stays minimal
3. No secrets in frontend — ever
4. No passwords — OAuth or API tokens only
5. Support both separate + shared franchise branch accounts
6. Do not activate gym until provisioning is fully successful
7. Suspension blocks access — never auto-deletes data
8. All provider credentials encrypted at rest (support both Management API tokens and direct PostgreSQL connection strings)
9. Every record scoped by `organizationId / gymId / branchId`
10. Soft normalization — clean, practical, maintainable
11. TypeScript strict mode — enterprise quality, no shortcuts
12. Background jobs must support retry, timeout, partial failure recovery
13. Usage monitoring and billing must be accurate and configurable
14. Super Admin must have full control over every gym lifecycle
15. Optimize total infrastructure cost, not just Neon usage
16. Dual-portal separation — Gym Owner Portal (`/dashboard`) must remain strictly business-operational without developer plumbing; Super Admin Control (`/admin`) manages the platform fleet.

---

## Definition of Done

- [ ] New gym registers → gets own Neon + Sanity resources automatically
- [ ] Franchise branches work with separate or shared provider accounts
- [ ] All gym data properly isolated
- [ ] Sanity holds majority of content and documents
- [ ] Neon holds only essential operational data
- [ ] Usage monitored and alerts work
- [ ] Infrastructure billing with markup works
- [ ] Super Admin can suspend/reactivate any gym
- [ ] No provider secrets ever reach the frontend
- [ ] Code is clean, typed, tested, follows the architecture

---

*Source: Full_Project_Knowledge_Transfer.docx*

