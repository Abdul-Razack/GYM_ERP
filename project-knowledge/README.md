# GYM Management SaaS — Project Knowledge Base

> Single source of truth for the development team and code agent.

---

## Documents

| # | File | Description |
|---|------|-------------|
| 01 | [Full Project Knowledge Transfer](./01_Full_Project_Knowledge_Transfer.md) | Architecture, storage strategy, tech stack, 15 non-negotiable rules, definition of done |
| 02 | [Project Roadmap](./02_Project_Roadmap.md) | Phase-by-phase roadmap with exit criteria and current status |
| 03 | [Provider Connection Flow](./03_Provider_Connection_Flow.md) | How Neon + Sanity are connected, API key handling, mapping, tenant resolution |
| 04 | [Modules & Data Flow Rules](./04_Modules_and_Data_Flow_Rules.md) | 20 system modules, ID-only data transfer rules, module communication map |
| 05 | [Phase 1 Execution Plan](./05_Phase1_Execution_Plan.md) | Step-by-step tasks, exit criteria, tech stack, and DoD for Phase 1 |
| 06 | [Phase 2 Execution Plan](./06_Phase2_Execution_Plan.md) | Multi-tenant core, Neon/Sanity integrations, provisioning, and onboarding |
| 07 | [Phase 3 Execution Plan](./07_Phase3_Execution_Plan.md) | Storage architecture: Neon PostgreSQL (21 Core Models), Sanity CMS layer, and tenant data access |
| 08 | [Phase 4 Execution Plan](./08_Phase4_Execution_Plan.md) | Core gym operations: Members, Attendance, Plans, Trainers, Workouts, Announcements |
| 09 | [Phase 5 Execution Plan](./09_Phase5_Execution_Plan.md) | Usage Monitoring & Billing Engine: Neon/Sanity usage, markup, invoicing, payments |
| 10 | [Phase 6 Execution Plan](./10_Phase6_Execution_Plan.md) | Super Admin Control Panel: Global KPIs, gym lifecycle, suspension engine, revenue audit |
| 11 | [Phase 7 Execution Plan](./11_Phase7_Execution_Plan.md) | Hardening & Enterprise Quality: Security, isolation test suite, resilience, health observability |
| 12 | [Phase 8 Execution Plan](./12_Phase8_Execution_Plan.md) | Production Go-Live: Containerization, multi-stage Docker builds, orchestration, production checklist |

---

## Core Philosophy

> **SANITY-FIRST STORAGE + MINIMAL NEON + CENTRALIZED SAAS CONTROL + GYM-SPECIFIC BILLING**

---

## Current Status

| Phase | Status | Focus |
|-------|--------|-------|
| Phase 0 — Foundation & Planning | ✅ COMPLETED | Dual Portal Architecture, 16 Rules, Tech Specs |
| Phase 1 — Project Skeleton | 🚀 Ready for Implementation | Clean Monorepo, Auth.js, Core Application Shells |
| Phase 2 — Multi-Tenant & Providers | ⏳ Pending | Neon (API Key + URI) & Sanity Provisioning |
| Phase 3 — Storage Architecture | ⏳ Pending | Neon PostgreSQL Core (21 Entities) + Sanity CMS Layer |
| Phase 4 — Core Gym Application | ⏳ Pending | Members Directory, Front-Desk, Plans, Coaches |
| Phase 5 — Usage Monitoring & Billing | ⏳ Pending | Resource Telemetry, Invoicing, Payment Gateway |
| Phase 6 — Super Admin Control | ⏳ Pending | Fleet Management, Suspension Engine |
| Phase 7 — Hardening & Enterprise Quality | ⏳ Pending | 16-Rule Enterprise Isolation Test Suite |
| Phase 8 — Production Go-Live | ⏳ Pending | Production Containerization & Deployment |

---

## Quick Reference — 16 Non-Negotiable Rules

1. Tenant isolation is mandatory on every request
2. Sanity-first — Neon stays minimal
3. No secrets or tokens in the frontend — ever
4. No passwords — OAuth or API tokens only
5. Support both separate + shared franchise branch accounts
6. Do not activate gym until provisioning is fully successful
7. Suspension blocks access — never auto-deletes data
8. All provider credentials encrypted at rest (support both API Key and Direct Database URI)
9. Every record scoped by `organizationId / gymId / branchId`
10. Soft normalization — clean, practical, maintainable
11. TypeScript strict mode — enterprise quality, no shortcuts
12. Background jobs must support retry, timeout, partial failure recovery
13. Usage monitoring and billing must be accurate and configurable
14. Super Admin must have full control over every gym lifecycle
15. Optimize total infrastructure cost, not just Neon usage
16. Dual-portal separation — Gym Owner Portal (`/dashboard`) must be pure business operations without developer plumbing; Super Admin Control (`/admin`) manages the platform fleet.

