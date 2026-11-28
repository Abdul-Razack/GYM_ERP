# 07 — Phase 3 Execution Plan
> Storage Architecture: Neon PostgreSQL (21 Core Operational Entities) + Sanity CMS Layer + Tenant-Aware Data Access Layer

---

## Phase Goal
Establish the dual-system enterprise storage architecture:
1. **Neon PostgreSQL Core Storage** (21 fully normalized 3NF models: tenant hierarchy, access control, members, plans, subscriptions, trainers, attendance, billing, hardware registry, audit ledger).
2. **Sanity CMS Content Layer** (Editorial and media content: workouts, exercises, announcements, marketing media).
3. **Tenant-Aware Data Access Layer** (Composite foreign-key validation, PostgreSQL Row-Level Security, and decrypted credentials management).

---

## Strict ID & Data Flow Rules (Enforced)
- **ID-Only Identification**: All entities referenced by IDs (`organizationId`, `gymId`, `branchId`, `memberId`, etc.). No names or arbitrary strings.
- **Mandatory Tenant Context**: Every function and query starts with IDs (`gymId`, `branchId`).
- **Composite Key Isolation**: Child tables validate parent scope via composite references `(gymId, organizationId)` and `(branchId, gymId)`.

---

## Deliverables
- [x] Full Neon PostgreSQL schema in `packages/database/prisma/schema.prisma` (21 models):
  - `organizations`, `gyms`, `branches`
  - `users`, `user_gym_accesses`
  - `members`, `membership_plans`, `member_subscriptions`
  - `trainers`, `trainer_certifications`, `specialties`, `trainer_specialties`, `trainer_assignments`
  - `attendance_records`, `attendance_devices`
  - `provider_connections`
  - `invoices`, `payment_transactions`
  - `member_invoices`, `member_payments`
  - `audit_logs`
- [x] Integrity constraints and triggers:
  - Single open check-in constraint (`attendance_one_open_checkin_per_member`)
  - Check-out validation (`chk_checkout_after_checkin`)
  - Cross-organization access prevention trigger (`trg_user_gym_access_org_consistency`)
  - Immutable audit logs trigger (`trg_audit_logs_immutable`)
  - Invoice formula reconciliation constraint (`chk_invoice_total_reconciliation`)
  - PostgreSQL Row-Level Security (RLS) policies on tenant tables
- [x] Sanity document schemas (CMS content):
  - `workoutPlan` (title, routines, difficulty, target level)
  - `exercise` (name, muscle group, video guides, instructions)
  - `announcement` (title, body, banner image, publishing schedule)
  - `mediaAsset` (gallery assets, branding assets)
- [x] Tenant-Aware Data Access Services in `apps/api`:
  - `TenantNeonService`: Scoped relational access via Prisma Client with composite context.
  - `TenantSanityService`: Scoped GROQ query engine resolving decrypted gym credentials.
- [x] Automated database integrity test suite passing 21/21 checks.
