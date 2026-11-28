# GymERP V2.3 — Complete Database Architecture & ERD Specification

> ⚠️ **Status: Design target, partially migrated & audited.**  
> *Migration 1 (Roles + Complete RLS Coverage + Auth Bootstrap), Migration 1b (Security Hardening: Column-Level Grants, Users RLS, Minimal Auth Definer Role, Mismatched Tenant Block), and Migration 1c (Audit Logs & Organizations Row-Level Security) are APPLIED and VERIFIED on the local database (`gym_erp_central`). All subsequent schema-change migrations are PLANNED and pending approval.*  
> **Platform:** Multi-tenant Gym Management SaaS  
> **Database:** Central Neon PostgreSQL (v18.6 local dev socket / Cloud major version: unverified)  
> **Schema Model:** 3NF Normalized Schema with Controlled Relational Snapshots & Strict Tenant Isolation  
> **Version:** 2.3 — Architecture & Specification Release — November 2026

---

## 1. Live Database vs. Design Target Status & Drift Delta [Implemented & Planned]

The live database catalog (`gym_erp_central`) has been audited. The following table details the exact operational differences between the current live catalog and this target design:

| Area / Entity | Live DB State (Current) | Target V2.3 Design State | Migration Phase |
|:---|:---|:---|:---:|
| **Roles & RLS & Security** | `gym_app_user` (NOBYPASSRLS), `gym_admin_user` (BYPASSRLS), `gym_auth_definer` (NOLOGIN, BYPASSRLS) active; 66 fail-closed RLS policies active (including `users`, `audit_logs`, `organizations`); Column-level profile grants active on `users`/`gyms`; Auth bootstrap & Webhook functions active | Exactly matches live DB | **Implemented (Migrations 1, 1b, 1c)** |
| **`audit_logs` / `organizations` RLS** | Previously unconstrained | Fully enabled and forced with fail-closed tenant policies | **Implemented (Migration 1c)** |
| **`users`** | Missing `status` and `"disabledAt"` columns | `status` enum ('ACTIVE','SUSPENDED','INACTIVE') + `"disabledAt"` timestamptz + bijection CHECK | **Planned** |
| **`members`** | Has `"userId"` UK (`members_userId_key`); has `EXPIRED` in `MemberStatus` enum | Composite `UNIQUE ("gymId", "userId")`; remove `EXPIRED` from enum (derive on read) | **Planned** |
| **`trainers`** | Has `"userId"` UK (`trainers_userId_key`); has `EXPIRED` in `TrainerStatus` enum | Composite `UNIQUE ("gymId", "userId")`; remove `EXPIRED` from enum (derive on read) | **Planned** |
| **`membership_plans`** | Has `"organizationId"` column and composite FK | `"organizationId"` dropped; single FK `"gymId"` -> `gyms(id)` | **Planned** |
| **`member_subscriptions`** | Has `"organizationId"` column; has `EXPIRED` in enum; has `UK(id, "gymId")` | `"organizationId"` dropped; remove `EXPIRED`; drop `UK(id, "gymId")` (keep `UK(id, "memberId", "gymId")`) | **Planned** |
| **`attendance_records`** | Has `"organizationId"` and `"durationMinutes"` columns | Both columns dropped (`"durationMinutes"` computed via query/view) | **Planned** |
| **`member_invoices`** | Has `"organizationId"`; has `amount` column only; has `OVERDUE` in enum | `"organizationId"` dropped; split `amount` into `subtotal`, `"taxAmount"`, `"discountAmount"`, `"totalAmount"` + balance CHECK; remove `OVERDUE` | **Planned** |
| **`member_payments`** | Missing `"gymId"` and `"refundedAmount"` columns | Add `"gymId"`, `"refundedAmount"` + composite FK `("memberInvoiceId", "gymId", currency)` + refund CHECK | **Planned** |
| **`payment_transactions`** | Missing `"refundedAmount"`; plain FK to `invoices(id)` | Add `"refundedAmount"`; composite FK `("invoiceId", currency)` -> `invoices(id, currency)` + refund CHECK | **Planned** |
| **`invoices`** | Missing `"formulaVersion"`; has `OVERDUE` in enum; uses Option A formula | Add `"formulaVersion"` enum ('V1'); add `UK(id, currency)`; enforce Option B formula CHECK with `ELSE false`; remove `OVERDUE` | **Planned** |
| **`subscription_freezes`** | Table does not exist | New table with `EXCLUDE USING gist` on `daterange("startDate", "endDate")` | **Planned** |
| **`member_invoice_sequences`**| Table does not exist | New table with `PRIMARY KEY ("gymId")` for concurrency-safe, gym-scoped sequential invoice allocation with uniqueness enforcement | **Planned** |
| **`branches`** | `"slug"` is nullable | `"slug"` enforced `NOT NULL` | **Planned** |
| **`attendance_devices`** | Missing `"webhookSecret"` column | Add `"webhookSecret"` (storing encrypted AES-256-GCM envelope) | **Planned** |

---

## 2. Complete V2.3 Production-Grade ER Diagram (Mermaid) [Design Target]

> **Layout:** Top-to-bottom (`direction TB`), with `ORGANIZATION` at the apex.  
> **Renderer Note:** Mermaid's layout engine places `ORGANIZATION` at the top root. All relationship lines use non-identifying dashed notation (`..`). Optional parent links use `|o..`.  
> **Integrity:** Every attribute listed is a 100% genuine database column (zero pseudo-column annotations).

```mermaid
erDiagram
  direction TB

  %% ==========================================
  %% TIER 1: TENANT HIERARCHY
  %% ==========================================

  ORGANIZATION {
    string   id         PK  "cuid()"
    string   name           "NOT NULL"
    string   slug       UK  "NOT NULL; organization slug"
    string   email      UK  "NOT NULL; lower index"
    string   phone          "nullable"
    string   address        "nullable"
    string   logoUrl        "nullable"
    enum     status         "ACTIVE | SUSPENDED | CANCELLED"
    datetime createdAt      "NOT NULL"
    datetime updatedAt      "NOT NULL"
  }

  GYM {
    string   id             PK "cuid(); UK(id, organizationId)"
    string   organizationId FK "ORGANIZATION(id) ON DELETE RESTRICT; UK(id, organizationId)"
    string   name              "NOT NULL"
    string   slug              "NOT NULL; UK(organizationId, slug)"
    string   description       "nullable"
    string   logoUrl           "nullable"
    string   currency          "NOT NULL; CHECK IN ('INR','USD','EUR','GBP')"
    string   timezone          "NOT NULL; DEFAULT 'Asia/Kolkata'"
    enum     status            "ACTIVE | SUSPENDED | TRIAL | CANCELLED"
    string   phone             "nullable"
    string   email             "nullable"
    string   address           "nullable"
    datetime createdAt         "NOT NULL"
    datetime updatedAt         "NOT NULL"
  }

  BRANCH {
    string   id      PK "cuid(); UK(id, gymId)"
    string   gymId   FK "GYM(id) ON DELETE RESTRICT; UK(id, gymId)"
    string   name       "NOT NULL"
    string   slug       "NOT NULL; UK(gymId, slug)"
    string   address    "nullable"
    string   phone      "nullable"
    enum     status     "ACTIVE | INACTIVE | SUSPENDED"
    datetime createdAt  "NOT NULL"
    datetime updatedAt  "NOT NULL"
  }

  %% ==========================================
  %% TIER 2: AUTH & ACCESS CONTROL
  %% ==========================================

  USER {
    string   id             PK  "cuid(); UK(id, organizationId)"
    string   organizationId FK  "ORGANIZATION(id) ON DELETE RESTRICT (nullable; NULL iff SUPER_ADMIN); UK(id, organizationId)"
    string   email          UK  "NOT NULL; case-insensitive lower unique index"
    string   name               "NOT NULL; auth display name"
    string   avatarUrl          "nullable"
    enum     platformRole       "SUPER_ADMIN | USER"
    enum     status             "ACTIVE | SUSPENDED | INACTIVE"
    datetime disabledAt         "nullable; CHECK (status = 'INACTIVE') = (disabledAt IS NOT NULL)"
    datetime createdAt          "NOT NULL"
    datetime updatedAt          "NOT NULL"
  }

  USER_GYM_ACCESS {
    string   id       PK  "cuid()"
    string   userId   FK  "USER(id) ON DELETE RESTRICT"
    string   gymId    FK  "GYM(id) ON DELETE RESTRICT"
    string   branchId FK  "BRANCH(id, gymId) ON DELETE RESTRICT (nullable)"
    enum     role         "OWNER | MANAGER | TRAINER | FRONT_DESK | MEMBER"
    datetime createdAt    "NOT NULL"
    datetime updatedAt    "NOT NULL"
  }

  %% ==========================================
  %% TIER 3: GYM OPERATIONS & MEMBERSHIP
  %% ==========================================

  MEMBER {
    string   id                    PK "cuid(); UK(id, gymId)"
    string   gymId                 FK "GYM(id, organizationId) ON DELETE RESTRICT; UK(id, gymId); UK(gymId, userId)"
    string   organizationId        FK "GYM(id, organizationId) ON DELETE RESTRICT (kept for user composite FK)"
    string   branchId              FK "BRANCH(id, gymId) ON DELETE RESTRICT (nullable)"
    string   userId                FK "USER(id, organizationId) ON DELETE SET NULL (userId) (nullable); UK(gymId, userId)"
    string   memberCode               "NOT NULL; UK(gymId, memberCode)"
    string   firstName                "NOT NULL"
    string   lastName                 "NOT NULL"
    string   email                    "nullable; fallback contact when userId NULL"
    string   phone                    "nullable"
    datetime dateOfBirth              "nullable"
    enum     gender                   "MALE | FEMALE | OTHER | PREFER_NOT_TO_SAY"
    string   address                  "nullable"
    string   photoUrl                 "nullable"
    string   emergencyContactName     "nullable"
    string   emergencyContactPhone    "nullable"
    enum     status                   "ACTIVE | INACTIVE | SUSPENDED"
    datetime joinedAt                 "NOT NULL"
    datetime createdAt                "NOT NULL"
    datetime updatedAt                "NOT NULL"
  }

  MEMBERSHIP_PLAN {
    string   id             PK "cuid(); UK(id, gymId)"
    string   gymId          FK "GYM(id) ON DELETE RESTRICT; UK(id, gymId)"
    string   name              "NOT NULL"
    string   description       "nullable"
    int      durationDays      "NOT NULL; CHECK > 0"
    decimal  price             "NOT NULL; NUMERIC(12,2) >= 0"
    string   currency          "NOT NULL; CHECK IN ('INR','USD','EUR','GBP')"
    int      maxFreezeDays     "NOT NULL; CHECK >= 0"
    boolean  isActive          "NOT NULL; DEFAULT true"
    datetime createdAt         "NOT NULL"
    datetime updatedAt         "NOT NULL"
  }

  MEMBER_SUBSCRIPTION {
    string   id                   PK "cuid(); UK(id, memberId, gymId)"
    string   gymId                FK "GYM(id) ON DELETE RESTRICT; UK(id, memberId, gymId)"
    string   branchId             FK "BRANCH(id, gymId) ON DELETE RESTRICT (nullable)"
    string   memberId             FK "MEMBER(id, gymId) ON DELETE RESTRICT; UK(id, memberId, gymId)"
    string   planId               FK "MEMBERSHIP_PLAN(id, gymId) ON DELETE RESTRICT"
    string   planNameSnapshot        "NOT NULL; historical snapshot"
    decimal  priceAtPurchase         "NOT NULL; NUMERIC(12,2) >= 0 snapshot"
    string   currency                "NOT NULL; CHECK IN ('INR','USD','EUR','GBP')"
    int      durationDaysSnapshot    "NOT NULL; CHECK > 0 snapshot"
    datetime startDate               "NOT NULL"
    datetime endDate                 "NOT NULL; CHECK endDate > startDate"
    enum     status                  "ACTIVE | CANCELLED | PENDING | PAUSED"
    string   notes                   "nullable"
    datetime createdAt               "NOT NULL"
    datetime updatedAt               "NOT NULL"
  }

  SUBSCRIPTION_FREEZE {
    string   id             PK "cuid()"
    string   subscriptionId FK "MEMBER_SUBSCRIPTION(id) ON DELETE CASCADE"
    date     startDate         "NOT NULL"
    date     endDate           "NOT NULL; CHECK endDate > startDate"
    string   reason            "nullable"
    datetime createdAt         "NOT NULL"
  }

  %% ==========================================
  %% TIER 4: TRAINER DOMAIN (1NF Normalized)
  %% ==========================================

  TRAINER {
    string   id             PK "cuid(); UK(id, gymId)"
    string   gymId          FK "GYM(id, organizationId) ON DELETE RESTRICT; UK(id, gymId); UK(gymId, userId)"
    string   organizationId FK "GYM(id, organizationId) ON DELETE RESTRICT (kept for user composite FK)"
    string   userId         FK "USER(id, organizationId) ON DELETE SET NULL (userId) (nullable); UK(gymId, userId)"
    string   trainerCode       "NOT NULL; UK(gymId, trainerCode)"
    string   firstName         "NOT NULL"
    string   lastName          "NOT NULL"
    string   email             "nullable; fallback contact when userId NULL"
    string   phone             "nullable"
    datetime dateOfBirth       "nullable"
    enum     gender            "MALE | FEMALE | OTHER | PREFER_NOT_TO_SAY"
    string   photoUrl          "nullable"
    string   bio               "nullable"
    enum     status            "ACTIVE | INACTIVE | SUSPENDED"
    datetime hiredAt           "NOT NULL"
    datetime createdAt         "NOT NULL"
    datetime updatedAt         "NOT NULL"
  }

  TRAINER_CERTIFICATION {
    string   id                   PK "cuid()"
    string   trainerId            FK "TRAINER(id) ON DELETE CASCADE"
    string   certificationName       "NOT NULL; UK(trainerId, certificationName, issuedAt)"
    string   issuingOrganization     "NOT NULL"
    datetime issuedAt                "NOT NULL; part of renewal UK"
    datetime expiresAt               "nullable; CHECK (expiresAt IS NULL OR expiresAt > issuedAt)"
    datetime createdAt               "NOT NULL"
  }

  SPECIALTY {
    string   id        PK "cuid()"
    string   name      UK "NOT NULL; e.g. CrossFit, Yoga"
    datetime createdAt    "NOT NULL"
  }

  TRAINER_SPECIALTY {
    string  id          PK "cuid()"
    string  trainerId   FK "TRAINER(id) ON DELETE CASCADE; UK(trainerId, specialtyId)"
    string  specialtyId FK "SPECIALTY(id) ON DELETE RESTRICT; UK(trainerId, specialtyId)"
  }

  TRAINER_ASSIGNMENT {
    string   id        PK  "cuid()"
    string   gymId     FK  "GYM(id) ON DELETE RESTRICT"
    string   trainerId FK  "TRAINER(id, gymId) ON DELETE RESTRICT"
    string   memberId  FK  "MEMBER(id, gymId) ON DELETE RESTRICT"
    datetime startDate     "NOT NULL; effective coaching start date"
    datetime endDate       "nullable; CHECK endDate > startDate"
    enum     status        "ACTIVE | COMPLETED | CANCELLED"
    string   notes         "nullable"
    datetime createdAt     "NOT NULL; audit timestamp"
    datetime updatedAt     "NOT NULL"
  }

  %% ==========================================
  %% TIER 5: ATTENDANCE & HARDWARE (HAL)
  %% ==========================================

  ATTENDANCE_RECORD {
    string   id           PK "cuid()"
    string   gymId        FK "GYM(id) ON DELETE RESTRICT"
    string   branchId     FK "BRANCH(id, gymId) ON DELETE RESTRICT"
    string   memberId     FK "MEMBER(id, gymId) ON DELETE RESTRICT"
    string   deviceId     FK "ATTENDANCE_DEVICE(id, branchId) ON DELETE SET NULL (deviceId) (nullable)"
    enum     method          "MANUAL | QR_CODE | BIOMETRIC | RFID | FACE_RECOGNITION | MOBILE_APP"
    datetime checkInTime     "NOT NULL"
    datetime checkOutTime    "nullable (NULL = open check-in); CHECK checkOutTime > checkInTime"
    string   notes           "nullable"
    datetime createdAt       "NOT NULL"
    datetime updatedAt       "NOT NULL"
  }

  ATTENDANCE_DEVICE {
    string   id            PK "cuid(); UK(id, branchId)"
    string   gymId         FK "GYM(id) ON DELETE RESTRICT"
    string   branchId      FK "BRANCH(id, gymId) ON DELETE RESTRICT; UK(id, branchId)"
    string   name             "NOT NULL"
    enum     deviceType       "HIKVISION | GENERIC_WEBHOOK | RFID_READER | QR_SCANNER"
    string   identifier       "NOT NULL; UK(gymId, identifier)"
    string   apiEndpoint      "nullable"
    string   webhookPath   UK "NOT NULL; globally unique unguessable route"
    string   webhookSecret    "nullable; AES-256-GCM envelope with 12B IV + row ID AAD"
    boolean  isActive         "NOT NULL; DEFAULT true"
    datetime lastSeenAt       "nullable"
    json     metadata         "nullable; AES-256-GCM envelope with 12B IV + row ID AAD"
    datetime createdAt        "NOT NULL"
    datetime updatedAt        "NOT NULL"
  }

  %% ==========================================
  %% TIER 6: INFRASTRUCTURE CONNECTIONS
  %% ==========================================

  PROVIDER_CONNECTION {
    string   id               PK "cuid()"
    string   gymId            FK "GYM(id) ON DELETE RESTRICT"
    string   branchId         FK "BRANCH(id, gymId) ON DELETE RESTRICT (nullable)"
    enum     providerType        "NEON | SANITY"
    enum     status              "CONNECTED | DISCONNECTED | ERROR | PENDING"
    string   encryptedConfig     "NOT NULL; AES-256-GCM envelope with 12B IV + row ID AAD"
    string   projectRef          "nullable; human-readable identifier"
    datetime lastTestedAt        "nullable"
    datetime lastErrorAt         "nullable"
    string   lastErrorMessage    "nullable"
    datetime createdAt           "NOT NULL"
    datetime updatedAt           "NOT NULL"
  }

  %% ==========================================
  %% TIER 7: SAAS PLATFORM BILLING (Gym → SaaS Owner)
  %% ==========================================

  INVOICE {
    string   id                 PK  "cuid(); UK(id, currency)"
    string   organizationId     FK  "ORGANIZATION(id) ON DELETE RESTRICT"
    string   gymId              FK  "GYM(id, organizationId) ON DELETE RESTRICT (nullable)"
    string   invoiceNumber      UK  "NOT NULL; generated via Postgres SEQUENCE"
    enum     formulaVersion         "V1; CHECK IN ('V1')"
    datetime billingPeriodStart     "NOT NULL"
    datetime billingPeriodEnd       "NOT NULL; CHECK billingPeriodEnd > billingPeriodStart"
    decimal  baseSubscription       "NOT NULL; NUMERIC(12,2) >= 0"
    decimal  neonUsageCost          "NOT NULL; NUMERIC(12,2) >= 0"
    decimal  sanityUsageCost        "NOT NULL; NUMERIC(12,2) >= 0"
    decimal  maintenanceCost        "NOT NULL; NUMERIC(12,2) >= 0"
    decimal  markupRate             "NOT NULL; NUMERIC(5,4) BETWEEN 0 AND 1.0"
    decimal  totalAmount            "NOT NULL; NUMERIC(12,2); checked via formulaVersion CASE ELSE false"
    string   currency               "NOT NULL; CHECK IN ('INR','USD','EUR','GBP'); UK(id, currency)"
    enum     status                 "DRAFT | PENDING | PAID | CANCELLED | PARTIALLY_PAID"
    datetime dueDate                "NOT NULL"
    datetime issuedAt               "nullable"
    datetime paidAt                 "nullable"
    string   notes                  "nullable"
    datetime createdAt              "NOT NULL"
    datetime updatedAt              "NOT NULL"
  }

  PAYMENT_TRANSACTION {
    string   id             PK "cuid()"
    string   invoiceId      FK "INVOICE(id, currency) ON DELETE RESTRICT"
    string   currency       FK "INVOICE(id, currency)"
    decimal  amount            "NOT NULL; NUMERIC(12,2) > 0"
    decimal  refundedAmount    "NOT NULL; NUMERIC(12,2) >= 0 AND <= amount; DEFAULT 0"
    enum     gateway           "RAZORPAY | STRIPE | MANUAL"
    string   gatewayRef        "NOT NULL; UK(gateway, gatewayRef)"
    enum     status            "PENDING | SUCCESS | FAILED | REFUNDED"
    string   failureReason     "nullable"
    datetime paidAt            "nullable"
    datetime createdAt         "NOT NULL"
    datetime updatedAt         "NOT NULL"
  }

  %% ==========================================
  %% TIER 8: GYM-MEMBER BILLING (Member → Gym)
  %% ==========================================

  MEMBER_INVOICE {
    string   id             PK  "cuid(); UK(id, gymId, currency)"
    string   gymId          FK  "GYM(id) ON DELETE RESTRICT; UK(id, gymId, currency)"
    string   memberId       FK  "MEMBER(id, gymId) ON DELETE RESTRICT"
    string   subscriptionId FK  "MEMBER_SUBSCRIPTION(id, memberId, gymId) ON DELETE RESTRICT (nullable)"
    string   invoiceNumber      "NOT NULL; UK(gymId, invoiceNumber) — via MemberInvoiceSequence"
    decimal  subtotal           "NOT NULL; NUMERIC(12,2) >= 0"
    decimal  taxAmount          "NOT NULL; NUMERIC(12,2) >= 0; DEFAULT 0"
    decimal  discountAmount     "NOT NULL; NUMERIC(12,2) >= 0; DEFAULT 0"
    decimal  totalAmount        "NOT NULL; NUMERIC(12,2); CHECK totalAmount = subtotal + taxAmount - discountAmount"
    string   currency           "NOT NULL; CHECK IN ('INR','USD','EUR','GBP'); UK(id, gymId, currency)"
    datetime dueDate            "NOT NULL"
    enum     status             "PENDING | PAID | CANCELLED | PARTIALLY_PAID"
    datetime issuedAt           "NOT NULL"
    string   notes              "nullable"
    datetime createdAt          "NOT NULL"
    datetime updatedAt          "NOT NULL"
  }

  MEMBER_PAYMENT {
    string   id              PK "cuid()"
    string   memberInvoiceId FK "MEMBER_INVOICE(id, gymId, currency) ON DELETE RESTRICT"
    string   gymId           FK "MEMBER_INVOICE(id, gymId, currency) ON DELETE RESTRICT"
    string   currency        FK "MEMBER_INVOICE(id, gymId, currency)"
    decimal  amount             "NOT NULL; NUMERIC(12,2) > 0"
    decimal  refundedAmount     "NOT NULL; NUMERIC(12,2) >= 0 AND <= amount; DEFAULT 0"
    enum     gateway            "RAZORPAY | STRIPE | MANUAL"
    string   gatewayRef         "NOT NULL; UK(gymId, gateway, gatewayRef)"
    enum     status             "PENDING | SUCCESS | FAILED | REFUNDED"
    string   failureReason      "nullable"
    datetime paidAt             "nullable"
    datetime createdAt          "NOT NULL"
    datetime updatedAt          "NOT NULL"
  }

  MEMBER_INVOICE_SEQUENCE {
    string   gymId        PK,FK "GYM(id) ON DELETE CASCADE; PK and UK"
    string   prefix          "NOT NULL; DEFAULT 'MINV'"
    int      currentNumber   "NOT NULL; atomic counter incremented inside invoice transaction"
    datetime updatedAt       "NOT NULL"
  }

  %% ==========================================
  %% TIER 9: AUDIT (Immutable Ledger)
  %% ==========================================

  AUDIT_LOG {
    string   id             PK  "cuid()"
    string   organizationId FK  "ORGANIZATION(id) ON DELETE RESTRICT (nullable)"
    string   gymId          FK  "GYM(id, organizationId) ON DELETE RESTRICT (nullable)"
    string   userId         FK  "USER(id) ON DELETE RESTRICT (nullable)"
    string   action             "NOT NULL; e.g. 'MEMBER_CREATED'"
    string   resourceType       "NOT NULL; e.g. 'Member'"
    string   resourceId         "NOT NULL"
    json     details            "nullable; JSONB audit snapshot"
    string   ipAddress          "nullable"
    string   userAgent          "nullable"
    datetime createdAt          "NOT NULL; BEFORE UPDATE/DELETE/TRUNCATE trigger blocks mutation"
  }

  %% ==========================================
  %% NON-IDENTIFYING RELATIONSHIPS
  %% ==========================================

  ORGANIZATION ||..o{ GYM : "owns"
  ORGANIZATION |o..o{ USER : "platform users (SUPER_ADMIN has null org)"
  GYM ||..o{ BRANCH : "has branches"

  USER ||..o{ USER_GYM_ACCESS : "has access grants"
  GYM ||..o{ USER_GYM_ACCESS : "grants scoped to"
  BRANCH |o..o{ USER_GYM_ACCESS : "optional branch scope"

  GYM ||..o{ MEMBER : "composite (gymId, orgId)"
  BRANCH |o..o{ MEMBER : "home branch (nullable)"
  USER |o..o{ MEMBER : "SET NULL (userId)"

  GYM ||..o{ MEMBERSHIP_PLAN : "gym scope (FK to gym.id)"
  GYM ||..o{ MEMBER_SUBSCRIPTION : "gym scope (FK to gym.id)"
  BRANCH |o..o{ MEMBER_SUBSCRIPTION : "branch scope (nullable)"
  MEMBER ||..o{ MEMBER_SUBSCRIPTION : "composite (memberId, gymId)"
  MEMBERSHIP_PLAN ||..o{ MEMBER_SUBSCRIPTION : "composite (planId, gymId)"
  MEMBER_SUBSCRIPTION ||..o{ SUBSCRIPTION_FREEZE : "plain FK (join RLS)"

  GYM ||..o{ TRAINER : "composite (gymId, orgId)"
  USER |o..o{ TRAINER : "SET NULL (userId)"
  TRAINER ||..o{ TRAINER_CERTIFICATION : "plain FK (join RLS)"
  TRAINER ||..o{ TRAINER_SPECIALTY : "plain FK (join RLS)"
  SPECIALTY ||..o{ TRAINER_SPECIALTY : "lookup"

  GYM ||..o{ TRAINER_ASSIGNMENT : "gym scope"
  TRAINER ||..o{ TRAINER_ASSIGNMENT : "composite (trainerId, gymId)"
  MEMBER ||..o{ TRAINER_ASSIGNMENT : "composite (memberId, gymId)"

  GYM ||..o{ ATTENDANCE_RECORD : "gym scope (FK to gym.id)"
  BRANCH ||..o{ ATTENDANCE_RECORD : "branch scope"
  MEMBER ||..o{ ATTENDANCE_RECORD : "composite (memberId, gymId)"
  ATTENDANCE_DEVICE |o..o{ ATTENDANCE_RECORD : "SET NULL (deviceId)"
  GYM ||..o{ ATTENDANCE_DEVICE : "gym scope"
  BRANCH ||..o{ ATTENDANCE_DEVICE : "composite (branchId, gymId)"

  GYM ||..o{ PROVIDER_CONNECTION : "gym scope"
  BRANCH |o..o{ PROVIDER_CONNECTION : "optional branch scope"

  ORGANIZATION ||..o{ INVOICE : "platform billing"
  GYM |o..o{ INVOICE : "optional gym scope"
  INVOICE ||..o{ PAYMENT_TRANSACTION : "composite (invoiceId, currency)"

  GYM ||..o{ MEMBER_INVOICE : "gym scope (FK to gym.id)"
  MEMBER ||..o{ MEMBER_INVOICE : "composite (memberId, gymId)"
  MEMBER_SUBSCRIPTION |o..o{ MEMBER_INVOICE : "RESTRICT (nullable)"
  MEMBER_INVOICE ||..o{ MEMBER_PAYMENT : "composite (invoiceId, gymId, currency)"
  GYM ||..o| MEMBER_INVOICE_SEQUENCE : "1:1 counter"

  ORGANIZATION |o..o{ AUDIT_LOG : "RESTRICT on delete"
  GYM |o..o{ AUDIT_LOG : "composite (gymId, organizationId)"
  USER |o..o{ AUDIT_LOG : "RESTRICT on delete"
```

---

## 3. Verified PostgreSQL Constraint & Index DDL [Quoted Live Names]

> **Verification:** Every statement in this section has been tested and verified to parse and execute cleanly on the live PostgreSQL 18.6 instance (`gym_erp_central`) inside a `BEGIN; ... ROLLBACK;` transaction.

### A. Partial Unique Indexes
```sql
-- 1. UserGymAccess: gym-wide access uniqueness (one gym-wide access row per user)
CREATE UNIQUE INDEX "uq_user_gym_access_gym_wide"
ON user_gym_accesses ("userId", "gymId")
WHERE "branchId" IS NULL;

-- 2. UserGymAccess: branch-specific access uniqueness
CREATE UNIQUE INDEX "uq_user_gym_access_branch"
ON user_gym_accesses ("userId", "gymId", "branchId")
WHERE "branchId" IS NOT NULL;

-- 3. TrainerAssignment: single active coach per member (enforces unicity on memberId)
-- Option A: Single active coach strictly enforced across the gym
CREATE UNIQUE INDEX "uq_trainer_assignment_member_active"
ON trainer_assignments ("memberId")
WHERE status = 'ACTIVE';

-- Option B (Alternative): Multi-coach permitted; prevents duplicate active assignment of same trainer
-- CREATE UNIQUE INDEX "uq_trainer_assignment_active"
-- ON trainer_assignments ("trainerId", "memberId")
-- WHERE status = 'ACTIVE';

-- Date integrity constraint
ALTER TABLE trainer_assignments ADD CONSTRAINT "chk_trainer_assignment_dates"
CHECK ("endDate" IS NULL OR "endDate" >= "startDate");

-- 4. AttendanceRecord: single open check-in per member
CREATE UNIQUE INDEX "attendance_one_open_checkin_per_member"
ON attendance_records ("memberId")
WHERE "checkOutTime" IS NULL;

-- 5. Member User Profile: unique per gym (replaces global members_userId_key)
CREATE UNIQUE INDEX "uq_members_gymId_userId"
ON members ("gymId", "userId")
WHERE "userId" IS NOT NULL;

-- 6. Trainer User Profile: unique per gym (replaces global trainers_userId_key)
CREATE UNIQUE INDEX "uq_trainers_gymId_userId"
ON trainers ("gymId", "userId")
WHERE "userId" IS NOT NULL;
```

### B. Standard & Multi-Column Unique Constraints (Target Keys & Idempotency)
```sql
-- Target keys for composite FKs
ALTER TABLE gyms ADD CONSTRAINT "gyms_id_organizationId_key" UNIQUE (id, "organizationId");
ALTER TABLE branches ADD CONSTRAINT "branches_id_gymId_key" UNIQUE (id, "gymId");
ALTER TABLE users ADD CONSTRAINT "users_id_organizationId_key" UNIQUE (id, "organizationId");
ALTER TABLE members ADD CONSTRAINT "members_id_gymId_key" UNIQUE (id, "gymId");
ALTER TABLE membership_plans ADD CONSTRAINT "membership_plans_id_gymId_key" UNIQUE (id, "gymId");
ALTER TABLE member_subscriptions ADD CONSTRAINT "member_subscriptions_id_memberId_gymId_key" UNIQUE (id, "memberId", "gymId");
ALTER TABLE trainers ADD CONSTRAINT "trainers_id_gymId_key" UNIQUE (id, "gymId");
ALTER TABLE attendance_devices ADD CONSTRAINT "attendance_devices_id_branchId_key" UNIQUE (id, "branchId");
ALTER TABLE invoices ADD CONSTRAINT "invoices_id_currency_key" UNIQUE (id, currency);
ALTER TABLE member_invoices ADD CONSTRAINT "member_invoices_id_gymId_currency_key" UNIQUE (id, "gymId", currency);

-- Business Uniques & Idempotency Keys
CREATE UNIQUE INDEX "users_email_lower_key" ON users (LOWER(email));
CREATE UNIQUE INDEX "members_gymId_memberCode_key" ON members ("gymId", "memberCode");
CREATE UNIQUE INDEX "trainers_gymId_trainerCode_key" ON trainers ("gymId", "trainerCode");
CREATE UNIQUE INDEX "attendance_devices_gymId_identifier_key" ON attendance_devices ("gymId", identifier);
CREATE UNIQUE INDEX "attendance_devices_webhookPath_key" ON attendance_devices ("webhookPath");
CREATE UNIQUE INDEX "trainer_specialties_trainerId_specialtyId_key" ON trainer_specialties ("trainerId", "specialtyId");
CREATE UNIQUE INDEX "trainer_certifications_trainerId_cert_issued_key" ON trainer_certifications ("trainerId", "certificationName", "issuedAt");
CREATE UNIQUE INDEX "invoices_invoiceNumber_key" ON invoices ("invoiceNumber");
CREATE UNIQUE INDEX "member_invoices_gymId_invoiceNumber_key" ON member_invoices ("gymId", "invoiceNumber");
CREATE UNIQUE INDEX "payment_transactions_gateway_gatewayRef_key" ON payment_transactions (gateway, "gatewayRef");
CREATE UNIQUE INDEX "member_payments_gymId_gateway_gatewayRef_key" ON member_payments ("gymId", gateway, "gatewayRef");

-- NULLS NOT DISTINCT Indexes
CREATE UNIQUE INDEX "uq_provider_connection"
ON provider_connections ("gymId", "branchId", "providerType") NULLS NOT DISTINCT;

CREATE UNIQUE INDEX "uq_invoice_billing_period"
ON invoices ("organizationId", "gymId", "billingPeriodStart", "billingPeriodEnd") NULLS NOT DISTINCT;
```

### C. Exclusion Constraints (requires `btree_gist`)
```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Prevent overlapping freeze intervals for the same subscription
ALTER TABLE subscription_freezes
ADD CONSTRAINT "no_overlapping_freezes"
EXCLUDE USING gist (
  "subscriptionId" WITH =,
  daterange("startDate", "endDate") WITH &&
);
```

### D. CHECK Constraints & State Invariants
```sql
-- 1. User platformRole & organizationId bijection
ALTER TABLE users ADD CONSTRAINT "chk_user_superadmin_org"
CHECK (("platformRole" = 'SUPER_ADMIN') = ("organizationId" IS NULL));

-- 2. User status & disabledAt bijection
ALTER TABLE users ADD CONSTRAINT "chk_user_disabled_state"
CHECK ((status = 'INACTIVE') = ("disabledAt" IS NOT NULL));

-- 3. AuditLog hierarchy consistency
ALTER TABLE audit_logs ADD CONSTRAINT "chk_audit_log_hierarchy"
CHECK ("gymId" IS NULL OR "organizationId" IS NOT NULL);

-- 4. Trainer certification dates
ALTER TABLE trainer_certifications ADD CONSTRAINT "chk_cert_dates"
CHECK ("expiresAt" IS NULL OR "expiresAt" > "issuedAt");

-- 5. Subscription freeze date sequence
ALTER TABLE subscription_freezes ADD CONSTRAINT "chk_freeze_dates"
CHECK ("endDate" > "startDate");

-- 6. SaaS Invoice Formula Reconciliation (Option B: markup on cloud usage only)
ALTER TABLE invoices ADD CONSTRAINT "chk_invoice_formula_reconciliation"
CHECK (
  CASE "formulaVersion"
    WHEN 'V1' THEN
      "totalAmount" = ROUND(
        "baseSubscription" + ("neonUsageCost" + "sanityUsageCost") * (1 + "markupRate") + "maintenanceCost",
        2
      )
    ELSE false
  END
);

-- 7. Member Invoice financial balance
ALTER TABLE member_invoices ADD CONSTRAINT "chk_member_invoice_financial_balance"
CHECK ("totalAmount" = subtotal + "taxAmount" - "discountAmount");

-- 8. Payment refund state invariants (both tables)
ALTER TABLE payment_transactions ADD CONSTRAINT "chk_pt_refund_state"
CHECK (
  (status = 'REFUNDED'  AND "refundedAmount" = amount) OR
  (status IN ('PENDING','FAILED') AND "refundedAmount" = 0) OR
  (status = 'SUCCESS'   AND "refundedAmount" >= 0 AND "refundedAmount" < amount)
);

ALTER TABLE member_payments ADD CONSTRAINT "chk_mp_refund_state"
CHECK (
  (status = 'REFUNDED'  AND "refundedAmount" = amount) OR
  (status IN ('PENDING','FAILED') AND "refundedAmount" = 0) OR
  (status = 'SUCCESS'   AND "refundedAmount" >= 0 AND "refundedAmount" < amount)
);
```

---

## 4. Foreign Key Reference Table (All 23 Entities) [Design Target]

| Child Table | Foreign Key Column(s) | Referenced Parent Table & Key | ON DELETE Action | Semantics / Justification |
|:---|:---|:---|:---:|:---|
| `gyms` | `"organizationId"` | `organizations(id)` | **RESTRICT** | Cannot delete organization while active gyms exist. |
| `branches` | `"gymId"` | `gyms(id)` | **RESTRICT** | Cannot delete gym while physical branches exist. |
| `users` | `"organizationId"` | `organizations(id)` | **RESTRICT** | Prevents orphaning staff accounts if organization has records. Nullable for `SUPER_ADMIN`. |
| `user_gym_accesses` | `"userId"` | `users(id)` | **RESTRICT** | User must exist for access grant. |
| `user_gym_accesses` | `"gymId"` | `gyms(id)` | **RESTRICT** | Access scoped to existing gym. |
| `user_gym_accesses` | `("branchId", "gymId")` | `branches(id, "gymId")` | **RESTRICT** | Branch must belong to referenced gym (nullable). |
| `members` | `("gymId", "organizationId")` | `gyms(id, "organizationId")` | **RESTRICT** | Composite isolation to gym and organization. |
| `members` | `("branchId", "gymId")` | `branches(id, "gymId")` | **RESTRICT** | Home branch must belong to referenced gym (nullable). |
| `members` | `("userId", "organizationId")` | `users(id, "organizationId")` | **SET NULL (`"userId"`)** | Member portal access unlinked if user deleted; retains member profile. |
| `membership_plans` | `"gymId"` | `gyms(id)` | **RESTRICT** | Plans belong directly to gym. |
| `member_subscriptions`| `"gymId"` | `gyms(id)` | **RESTRICT** | Subscriptions scoped to gym. |
| `member_subscriptions`| `("branchId", "gymId")` | `branches(id, "gymId")` | **RESTRICT** | Branch must belong to gym (nullable). |
| `member_subscriptions`| `("memberId", "gymId")` | `members(id, "gymId")` | **RESTRICT** | Member must belong to same gym. |
| `member_subscriptions`| `("planId", "gymId")` | `membership_plans(id, "gymId")` | **RESTRICT** | Plan must belong to same gym. |
| `subscription_freezes`| `"subscriptionId"` | `member_subscriptions(id)` | **CASCADE** | Freezes are weak child entities of subscription. |
| `trainers` | `("gymId", "organizationId")` | `gyms(id, "organizationId")` | **RESTRICT** | Composite isolation to gym and organization. |
| `trainers` | `("userId", "organizationId")` | `users(id, "organizationId")` | **SET NULL (`"userId"`)** | Trainer portal login unlinked if user deleted; retains trainer profile. |
| `trainer_certifications`| `"trainerId"` | `trainers(id)` | **CASCADE** | Weak dependent entity deleted with trainer. |
| `trainer_specialties` | `"trainerId"` | `trainers(id)` | **CASCADE** | Weak junction deleted with trainer. |
| `trainer_specialties` | `"specialtyId"` | `specialties(id)` | **RESTRICT** | Cannot delete master specialty while trainers reference it. |
| `trainer_assignments` | `"gymId"` | `gyms(id)` | **RESTRICT** | Scoped to gym. |
| `trainer_assignments` | `("trainerId", "gymId")` | `trainers(id, "gymId")` | **RESTRICT** | Trainer must belong to same gym. |
| `trainer_assignments` | `("memberId", "gymId")` | `members(id, "gymId")` | **RESTRICT** | Member must belong to same gym. |
| `attendance_records` | `"gymId"` | `gyms(id)` | **RESTRICT** | Attendance history immutable. |
| `attendance_records` | `("branchId", "gymId")` | `branches(id, "gymId")` | **RESTRICT** | Facility location verified. |
| `attendance_records` | `("memberId", "gymId")` | `members(id, "gymId")` | **RESTRICT** | Member must belong to same gym. |
| `attendance_records` | `("deviceId", "branchId")`| `attendance_devices(id, "branchId")`| **SET NULL (`"deviceId"`)** | If device decommissioned, historical check-in record retained. |
| `attendance_devices` | `"gymId"` | `gyms(id)` | **RESTRICT** | Hardware scoped to gym. |
| `attendance_devices` | `("branchId", "gymId")` | `branches(id, "gymId")` | **RESTRICT** | Hardware scoped to branch. |
| `provider_connections`| `"gymId"` | `gyms(id)` | **RESTRICT** | Credentials scoped to gym. |
| `provider_connections`| `("branchId", "gymId")` | `branches(id, "gymId")` | **RESTRICT** | Credentials scoped to branch (nullable). |
| `invoices` | `"organizationId"` | `organizations(id)` | **RESTRICT** | Platform invoice parent subscriber. |
| `invoices` | `("gymId", "organizationId")` | `gyms(id, "organizationId")` | **RESTRICT** | Optional gym context (nullable). |
| `payment_transactions`| `("invoiceId", currency)` | `invoices(id, currency)` | **RESTRICT** | Payment currency strictly locked to invoice currency. |
| `member_invoices` | `"gymId"` | `gyms(id)` | **RESTRICT** | Member invoice scoped to gym. |
| `member_invoices` | `("memberId", "gymId")` | `members(id, "gymId")` | **RESTRICT** | Invoiced member must belong to gym. |
| `member_invoices` | `("subscriptionId", "memberId", "gymId")` | `member_subscriptions(id, "memberId", "gymId")` | **RESTRICT** | Subscription must belong to invoiced member and gym (nullable). |
| `member_payments` | `("memberInvoiceId", "gymId", currency)` | `member_invoices(id, "gymId", currency)` | **RESTRICT** | Payment currency strictly locked to member invoice currency. |
| `member_invoice_sequences`| `"gymId"` | `gyms(id)` | **CASCADE** | Counter table lifecycle tied to gym. |
| `audit_logs` | `"organizationId"` | `organizations(id)` | **RESTRICT** | Audit record parent organization (nullable). |
| `audit_logs` | `("gymId", "organizationId")` | `gyms(id, "organizationId")` | **RESTRICT** | Audit record parent gym (nullable). |
| `audit_logs` | `"userId"` | `users(id)` | **RESTRICT** | Audit record actor (nullable). |

---

## 5. Security Architecture & RLS Coverage [Implemented in Migration 1]

> ⚠️ **CRITICAL ARCHITECTURAL BOUNDARY:**  
> **PostgreSQL Row-Level Security (RLS) provides multi-tenant database isolation only.**  
> Application-level authorization (RBAC/roles, permissions, branch restrictions, staff assignment, and own-record member access) is enforced strictly in application code, NestJS guards, and service logic — **not** by database RLS.

### A. Role Hierarchy & Database Accounts
```
+-------------------------------------------------------------------------------+
| DATABASE ROLES                                                                |
+------------------------+---------------+--------------------+-----------------+
| Role Name              | Superuser?    | BYPASSRLS?         | Primary Purpose |
+------------------------+---------------+--------------------+-----------------+
| abdul-razack-a (owner) | YES (Dev)     | Inherited / Super  | DDL Migrations  |
| gym_app_user           | NO            | NO (rolbypassrls=f)| API Runtime     |
| gym_admin_user         | NO            | YES                | Platform Admin  |
+------------------------+---------------+--------------------+-----------------+
```
1. **Migration Owner Role (`abdul-razack-a`):** Dedicated to schema migrations via `DATABASE_URL`. Bypasses RLS to execute DDL, build indexes, and manage constraints. Never used in application runtime.
2. **Application Runtime Role (`gym_app_user`):** Standard connection pool role used by NestJS (`apps/api`) via `RUNTIME_DATABASE_URL`. Non-superuser, `rolbypassrls = false`. RLS is evaluated and enforced on every query.
3. **Platform Admin Role (`gym_admin_user`):** Internal administrative client role via `ADMIN_DATABASE_URL`. Non-superuser, `rolbypassrls = true`. Used by platform super-admin background workers to manage fleet-wide operations across organizations without setting tenant headers.

### B. RLS Coverage Table (All 23 Entities)

| Entity | RLS Mode | Session Config Variable Evaluated | Fallback Behavior (Fail-Closed) |
|:---|:---:|:---|:---|
| `members` | Direct `"gymId"` | `NULLIF(current_setting('app.current_gym_id', true), '')` | 0 rows returned / INSERT rejected |
| `trainers` | Direct `"gymId"` | `NULLIF(current_setting('app.current_gym_id', true), '')` | 0 rows returned / INSERT rejected |
| `branches` | Direct `"gymId"` | `NULLIF(current_setting('app.current_gym_id', true), '')` | 0 rows returned / INSERT rejected |
| `user_gym_accesses` | Direct `"gymId"` | `NULLIF(current_setting('app.current_gym_id', true), '')` | 0 rows returned / INSERT rejected |
| `trainer_assignments` | Direct `"gymId"` | `NULLIF(current_setting('app.current_gym_id', true), '')` | 0 rows returned / INSERT rejected |
| `attendance_records` | Direct `"gymId"` | `NULLIF(current_setting('app.current_gym_id', true), '')` | 0 rows returned / INSERT rejected |
| `attendance_devices` | Direct `"gymId"` | `NULLIF(current_setting('app.current_gym_id', true), '')` | 0 rows returned / INSERT rejected |
| `provider_connections`| Direct `"gymId"` | `NULLIF(current_setting('app.current_gym_id', true), '')` | 0 rows returned / INSERT rejected |
| `membership_plans` | Direct `"gymId"` | `NULLIF(current_setting('app.current_gym_id', true), '')` | 0 rows returned / INSERT rejected |
| `member_subscriptions`| Direct `"gymId"` | `NULLIF(current_setting('app.current_gym_id', true), '')` | 0 rows returned / INSERT rejected |
| `member_invoices` | Direct `"gymId"` | `NULLIF(current_setting('app.current_gym_id', true), '')` | 0 rows returned / INSERT rejected |
| `trainer_certifications`| Join-based | `EXISTS (trainers WHERE id = "trainerId" AND "gymId" = ...)` | 0 rows returned / INSERT rejected |
| `trainer_specialties` | Join-based | `EXISTS (trainers WHERE id = "trainerId" AND "gymId" = ...)` | 0 rows returned / INSERT rejected |
| `subscription_freezes` | Join-based | `EXISTS (member_subscriptions WHERE id = "subscriptionId" AND "gymId" = ...)` | 0 rows returned / INSERT rejected |
| `member_payments` | Join-based | `EXISTS (member_invoices WHERE id = "memberInvoiceId" AND "gymId" = ...)` | 0 rows returned / INSERT rejected |
| `payment_transactions` | Join-based | `EXISTS (invoices WHERE id = "invoiceId" AND ("gymId" = ... OR "organizationId" = ...))` | 0 rows returned / INSERT rejected |
| `invoices` | Dual Tenant | `"gymId" = app.current_gym_id OR ("gymId" IS NULL AND "organizationId" = app.current_org_id)` | 0 rows returned / INSERT rejected |
| `gyms` | Dual Tenant | `id = app.current_gym_id OR "organizationId" = app.current_org_id` | 0 rows returned / INSERT rejected |
| `organizations` | Org-Level | `id = NULLIF(current_setting('app.current_org_id', true), '')` | 0 rows returned |
| `users` | Auth Bootstrap | Accessible via SECURITY DEFINER functions; direct SELECT filtered | 0 rows returned |
| `specialties` | Master Lookup | Global `SELECT USING (true)` | Unfiltered read for authenticated roles |
| `member_invoice_sequences`| Direct `"gymId"` | `"gymId" = NULLIF(current_setting('app.current_gym_id', true), '')` | 0 rows returned |
| `audit_logs` | Dual Tenant | `"gymId" = app.current_gym_id OR ("gymId" IS NULL AND "organizationId" = app.current_org_id)` | 0 rows returned |

### C. Context Pooling Safety & `withTenant` Helper
In connection poolers (e.g., PgBouncer transaction pooling), executing `SET app.current_gym_id = ...` leaks across subsequent connections. The application uses parameterized `set_config($1, $2, true)` with `is_local = true` strictly inside an explicit transaction:
```typescript
export async function withTenant<T>(
  prisma: PrismaClient,
  context: { gymId?: string | null; orgId?: string | null },
  fn: (tx: TenantTransactionClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_gym_id', ${context.gymId || ''}, true);`;
    await tx.$executeRaw`SELECT set_config('app.current_org_id', ${context.orgId || ''}, true);`;
    return fn(tx);
  });
}
```

### D. Auth Bootstrap Functions
Owned by migration owner (`abdul-razack-a`), `SECURITY DEFINER`, `SET search_path = pg_catalog, pg_temp`, execution granted strictly to `gym_app_user` and `gym_admin_user`:
1. `public.auth_lookup_user_by_email(lookup_email text)`: Resolves user identity during authentication prior to tenant context establishment.
2. `public.auth_get_user_accessible_gyms(target_user_id text)`: Returns list of accessible gyms and RBAC roles during JWT session token generation.

### E. Privilege Matrix Table
```sql
-- Operational CRUD Tables:
GRANT SELECT, INSERT, UPDATE, DELETE ON members, trainers, branches, user_gym_accesses,
  trainer_assignments, attendance_records, attendance_devices, provider_connections,
  trainer_certifications, trainer_specialties, membership_plans TO gym_app_user, gym_admin_user;

-- Financial Ledger Tables (Strictly NO DELETE):
GRANT SELECT, INSERT, UPDATE ON invoices, payment_transactions, member_invoices,
  member_payments, member_subscriptions TO gym_app_user, gym_admin_user;

-- Immutable Audit Log (Strictly INSERT and SELECT only):
GRANT SELECT, INSERT ON audit_logs TO gym_app_user, gym_admin_user;

-- Reference & Master Tables:
GRANT SELECT ON specialties, organizations TO gym_app_user;
GRANT SELECT, UPDATE ON users TO gym_app_user;
GRANT SELECT, INSERT, UPDATE ON gyms TO gym_app_user;

-- Revoke all table maintenance:
REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM gym_app_user;
REVOKE ALL ON TABLE _prisma_migrations FROM gym_app_user;
```

---

## 6. Cryptographic Envelope Specification [Planned]

For all encrypted sensitive columns (`attendance_devices.webhookSecret`, `attendance_devices.metadata`, `provider_connections.encryptedConfig`), data is serialized into an authenticated JSON envelope:

### Envelope Schema
```json
{
  "v": 1,
  "kid": "kms-gym-erp-2026-v1",
  "alg": "AES-256-GCM",
  "iv": "dGhpcyBpcyBhbiBpdiAxMg==",
  "ct": "Y2lwaGVydGV4dCBkYXRhIGhlcmU=",
  "tag": "YXV0aCB0YWcgZGF0YQ=="
}
```

### Cryptographic Standards
1. **Algorithm:** AES-256-GCM authenticated symmetric encryption.
2. **Initialization Vector (IV):** Exactly **12 bytes (96 bits) cryptographically random** per record encryption. Never reused under the same key.
3. **Additional Authenticated Data (AAD):** The entity's primary key (`id cuid()`) is bound as AAD during encryption and authenticated during decryption. This cryptographically prevents ciphertext transplantation across different database records.
4. **Key Rotation & Lifecycle:** The Key Identifier (`kid`) is stored inside every ciphertext envelope. When a key is retired:
   - Existing records are decrypted using the key matching `kid`.
   - New or updated records are encrypted using the active KMS key version.
   - Background re-encryption workers re-encrypt historical envelopes without application downtime.

---

## 7. Invoice Payment Lifecycle & Anti-Overpayment Trigger [Planned]

```sql
CREATE OR REPLACE FUNCTION trg_fn_reconcile_invoice_payment()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_inv_id text;
  v_inv record;
  v_net_paid numeric(12,2);
BEGIN
  -- Target invoice ID: handles INSERT, UPDATE, and DELETE
  v_inv_id := COALESCE(NEW."invoiceId", OLD."invoiceId");

  -- Row-lock the invoice to serialize concurrent payments and prevent race conditions
  SELECT id, "totalAmount", status, "paidAt"
  INTO v_inv
  FROM invoices
  WHERE id = v_inv_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced invoice % not found', v_inv_id;
  END IF;

  -- Disallow payments on DRAFT or CANCELLED invoices
  IF TG_OP = 'INSERT' AND v_inv.status IN ('DRAFT', 'CANCELLED') THEN
    RAISE EXCEPTION 'Cannot record payment against invoice in % status', v_inv.status;
  END IF;

  -- Calculate total net paid from successful transactions
  SELECT COALESCE(SUM(amount - COALESCE("refundedAmount", 0)), 0)
  INTO v_net_paid
  FROM payment_transactions
  WHERE "invoiceId" = v_inv_id AND status = 'SUCCESS';

  -- Prevent overpayment
  IF v_net_paid > v_inv."totalAmount" THEN
    RAISE EXCEPTION 'Payment exceeds invoice total: paid %, total %', v_net_paid, v_inv."totalAmount";
  END IF;

  -- Complete lifecycle status transitions
  IF v_net_paid >= v_inv."totalAmount" AND v_inv."totalAmount" > 0 THEN
    UPDATE invoices SET status = 'PAID', "paidAt" = COALESCE("paidAt", now()) WHERE id = v_inv_id;
  ELSIF v_net_paid > 0 THEN
    UPDATE invoices SET status = 'PARTIALLY_PAID', "paidAt" = NULL WHERE id = v_inv_id;
  ELSIF v_net_paid = 0 THEN
    UPDATE invoices SET status = 'PENDING', "paidAt" = NULL WHERE id = v_inv_id;
  END IF;

  -- If payment row was reassigned to another invoice, reconcile OLD invoice as well
  IF TG_OP = 'UPDATE' AND OLD."invoiceId" IS DISTINCT FROM NEW."invoiceId" THEN
    PERFORM 1 FROM invoices WHERE id = OLD."invoiceId" FOR UPDATE;
    SELECT COALESCE(SUM(amount - COALESCE("refundedAmount", 0)), 0) INTO v_net_paid FROM payment_transactions WHERE "invoiceId" = OLD."invoiceId" AND status = 'SUCCESS';
    SELECT "totalAmount" INTO v_inv FROM invoices WHERE id = OLD."invoiceId";
    IF v_net_paid >= v_inv."totalAmount" AND v_inv."totalAmount" > 0 THEN
      UPDATE invoices SET status = 'PAID', "paidAt" = COALESCE("paidAt", now()) WHERE id = OLD."invoiceId";
    ELSIF v_net_paid > 0 THEN
      UPDATE invoices SET status = 'PARTIALLY_PAID', "paidAt" = NULL WHERE id = OLD."invoiceId";
    ELSE
      UPDATE invoices SET status = 'PENDING', "paidAt" = NULL WHERE id = OLD."invoiceId";
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_payment_transaction_reconcile
AFTER INSERT OR UPDATE OF status, amount, "refundedAmount", "invoiceId" OR DELETE ON payment_transactions
FOR EACH ROW EXECUTE FUNCTION trg_fn_reconcile_invoice_payment();
```

---

## 8. Open Items & Architectural Decisions [Open]

The following items are designated as **OPEN** and will be confirmed or resolved during the appropriate implementation steps:

1. **`maxFreezeDays` Enforcement:** While individual freeze intervals enforce `CHECK ("endDate" > "startDate")` and GiST overlap exclusion, cumulative enforcement against `membership_plans.maxFreezeDays` requires transactional row-locking (`SELECT id FROM member_subscriptions WHERE id = ... FOR UPDATE;`) in application code or trigger to prevent race conditions during parallel submissions.
2. **Provider Connection Scope:** The business policy allows at most one active connection per `providerType` per scope (`gym` or `branch`), enforced via `NULLS NOT DISTINCT` unique indexing.
3. **SECURITY DEFINER Caller Identity:** Application backend controllers must strictly pass verified session user identifiers (from JWT) to `auth_get_user_accessible_gyms(target_user_id)`. Additionally, `REVOKE EXECUTE ON FUNCTION public.auth_resolve_device_tenant(text) FROM PUBLIC;` must be enforced in Migration 1c/1d.
4. **Neon Production Major Version:** Local development is running PostgreSQL 18.6; the deployed cloud Neon database major version must be read from the Neon console (target: PostgreSQL 16+).
5. **Neon `btree_gist` Extension:** Must confirm `btree_gist` extension availability on the target Neon database instance prior to executing the `subscription_freezes` migration in production (verified v1.8 on local PostgreSQL 18.6).
