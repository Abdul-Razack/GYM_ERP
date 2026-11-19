# 07 — Phase 3 Execution Plan
> Storage Architecture: Sanity Schemas + Minimal Neon Schemas + Tenant-Aware Data Access Layer

---

## Phase Goal
Design and establish the dual-layer storage architecture:
1. **Sanity-First Storage** (Primary CMS layer for member profiles, trainers, membership plans, workouts, exercises, announcements, attendance).
2. **Minimal Neon Storage** (Essential operational and transactional records: transactions, subscriptions, billing).
3. **Tenant-Aware Data Access Layer** (Scoped clients that resolve credentials using IDs only and strictly enforce tenant boundary filters).

---

## Strict ID & Data Flow Rules (Enforced)
- **ID-Only Identification**: All entities referenced by UUIDs (`organizationId`, `gymId`, `branchId`, `memberId`, etc.). No names or arbitrary strings.
- **Mandatory Tenant Context**: Every function and query starts with the IDs (`gymId`, `branchId`).
- **Soft Normalization**: Clean document references with `organizationId + gymId (+ branchId)` scoping every record.

---

## Deliverables
- [x] Sanity document schemas defined:
  - `member` (profile, contact, emergency contact, joined date, IDs)
  - `trainer` (profile, specialties, bio, certifications, IDs)
  - `membershipPlan` (plan name, pricing, duration, benefits, IDs)
  - `workoutPlan` (title, routines, difficulty, IDs)
  - `exercise` (name, muscle group, instructions, media, IDs)
  - `announcement` (title, content, banner, visibility, IDs)
  - `attendanceRecord` (memberId, timestamp, check-in, check-out, IDs)
- [x] Minimal Neon operational models in `schema.prisma`:
  - `PaymentTransaction` (gymId, branchId, memberId, amount, status, gatewayRef)
  - `SubscriptionRecord` (gymId, branchId, memberId, planId, status, startDate, endDate)
  - `BillingRecord` (gymId, month, year, infraCost, markup, totalAmount, status)
- [x] Tenant-Aware Data Access Services in `apps/api`:
  - `TenantSanityService`: Scoped GROQ query engine resolving decrypted gym credentials.
  - `TenantNeonService`: Scoped relational access for transactional operations.
- [x] TypeScript strict mode verification and monorepo build check.
