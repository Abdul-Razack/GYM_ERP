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

## Storage Strategy

### Sanity — Primary Layer (Always Prefer)

- Gym profiles & descriptions
- Member profiles
- Trainer profiles
- Membership plan definitions
- Workout plans & exercise library
- Announcements, banners, website content
- Promotional information
- Attendance records (where consistency allows)
- Media assets

### Neon — Minimal Operational Only

- Authentication references
- User permissions
- Organization / Gym / Branch IDs
- Provider connection mappings (encrypted)
- Critical payment transactions
- Subscription status
- Billing records
- System configuration
- Only data requiring strong relational transactions

### Normalization Rules

- Clean and practical — not over-normalized, not denormalized
- Strong relationships use proper references
- Avoid unlimited records inside one large document
- Every record scoped by `organizationId + gymId (+ branchId)`
- Do not sacrifice transactional reliability to reduce Neon usage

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

