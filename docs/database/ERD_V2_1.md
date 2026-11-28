# GymERP — Entity Relationship Diagram & Architecture V2.1
> **Platform:** Multi-tenant Gym Management SaaS  
> **Database:** Central Neon PostgreSQL  
> **Schema Model:** 3NF-oriented transactional schema with deliberate historical snapshots and derived-value storage  
> **Status:** Fully Migrated & Live Tested (21/21 Automated Tests Passing)  
> **Version:** 2.1 — Final Integrity Release — November 2026

---

## 1. Complete ER Diagram (Mermaid)

```mermaid
erDiagram

  %% ==========================================
  %% TENANT HIERARCHY
  %% ==========================================

  ORGANIZATION {
    string  id              PK "cuid()"
    string  name
    string  slug            UK
    string  email           UK
    string  phone
    string  address
    string  logoUrl
    enum    status          "ACTIVE|SUSPENDED|CANCELLED"
    datetime createdAt
    datetime updatedAt
  }

  GYM {
    string  id              PK "cuid()"
    string  organizationId  FK "ORGANIZATION.id"
    string  name
    string  slug            "UK with organizationId"
    string  description
    string  logoUrl
    string  currency        "default: INR"
    string  timezone        "default: Asia/Kolkata"
    enum    status          "ACTIVE|SUSPENDED|TRIAL|CANCELLED"
    string  phone
    string  email
    string  address
    datetime createdAt
    datetime updatedAt
  }

  BRANCH {
    string  id              PK "cuid()"
    string  gymId           FK "GYM.id"
    string  name
    string  slug            "UK with gymId"
    string  address
    string  phone
    enum    status          "ACTIVE|INACTIVE|SUSPENDED"
    datetime createdAt
    datetime updatedAt
  }

  %% ==========================================
  %% AUTH & ACCESS CONTROL
  %% ==========================================

  USER {
    string  id              PK "cuid()"
    string  organizationId  FK "ORGANIZATION.id (nullable — null for SUPER_ADMIN)"
    string  email           UK "case-insensitive lower index"
    string  name
    string  avatarUrl
    enum    platformRole    "SUPER_ADMIN|USER"
    datetime createdAt
    datetime updatedAt
  }

  USER_GYM_ACCESS {
    string  id              PK "cuid()"
    string  userId          FK "USER.id"
    string  gymId           FK "GYM.id"
    string  branchId        FK "BRANCH(id, gymId) (nullable)"
    enum    role            "OWNER|MANAGER|TRAINER|FRONT_DESK|MEMBER"
    datetime createdAt
    datetime updatedAt
  }

  %% ==========================================
  %% GYM OPERATIONS & MEMBERSHIP
  %% ==========================================

  MEMBER {
    string  id                    PK "cuid()"
    string  gymId                 FK "GYM(id, organizationId)"
    string  organizationId        FK "GYM(id, organizationId)"
    string  branchId              FK "BRANCH(id, gymId) (nullable)"
    string  userId                FK "USER.id (nullable, unique where not null)"
    string  memberCode            "unique per gym (gymId, memberCode)"
    string  firstName
    string  lastName
    string  email
    string  phone
    datetime dateOfBirth
    enum    gender                "MALE|FEMALE|OTHER|PREFER_NOT_TO_SAY"
    string  address
    string  photoUrl
    string  emergencyContactName
    string  emergencyContactPhone
    enum    status                "ACTIVE|INACTIVE|SUSPENDED|EXPIRED"
    datetime joinedAt
    datetime createdAt
    datetime updatedAt
  }

  MEMBERSHIP_PLAN {
    string   id             PK "cuid()"
    string   gymId          FK "GYM(id, organizationId)"
    string   organizationId FK "GYM(id, organizationId)"
    string   name
    string   description
    int      durationDays
    decimal  price          "NUMERIC(12,2) >= 0"
    string   currency       "CHECK IN ('INR','USD','EUR','GBP')"
    int      maxFreezeDays
    boolean  isActive
    datetime createdAt
    datetime updatedAt
  }

  MEMBER_SUBSCRIPTION {
    string   id                   PK "cuid()"
    string   gymId                FK "GYM(id, organizationId)"
    string   organizationId       FK "GYM(id, organizationId)"
    string   branchId             FK "BRANCH(id, gymId) (nullable)"
    string   memberId             FK "MEMBER(id, gymId)"
    string   planId               FK "MEMBERSHIP_PLAN(id, gymId)"
    string   planNameSnapshot     "Historical snapshot"
    decimal  priceAtPurchase      "NUMERIC(12,2) >= 0 snapshot"
    string   currency             "CHECK IN ('INR','USD','EUR','GBP')"
    int      durationDaysSnapshot "Historical snapshot"
    datetime startDate
    datetime endDate
    enum     status               "ACTIVE|EXPIRED|CANCELLED|PENDING|PAUSED"
    string   notes
    datetime createdAt
    datetime updatedAt
  }

  %% ==========================================
  %% TRAINER DOMAIN (1NF Normalized)
  %% ==========================================

  TRAINER {
    string   id             PK "cuid()"
    string   gymId          FK "GYM(id, organizationId)"
    string   organizationId FK "GYM(id, organizationId)"
    string   userId         FK "USER.id (nullable, unique where not null)"
    string   trainerCode    "unique per gym (gymId, trainerCode)"
    string   firstName
    string   lastName
    string   email
    string   phone
    datetime dateOfBirth
    enum     gender         "MALE|FEMALE|OTHER|PREFER_NOT_TO_SAY"
    string   photoUrl
    string   bio
    enum     status         "ACTIVE|INACTIVE|SUSPENDED"
    datetime hiredAt
    datetime createdAt
    datetime updatedAt
  }

  TRAINER_CERTIFICATION {
    string   id                   PK "cuid()"
    string   trainerId            FK "TRAINER.id (Cascade)"
    string   certificationName
    string   issuingOrganization
    datetime issuedAt             "UK with trainerId, certName (renewal tracking)"
    datetime expiresAt
    datetime createdAt
  }

  SPECIALTY {
    string   id        PK "cuid()"
    string   name      UK
    datetime createdAt
  }

  TRAINER_SPECIALTY {
    string  id          PK "cuid()"
    string  trainerId   FK "TRAINER.id (Cascade)"
    string  specialtyId FK "SPECIALTY.id"
  }

  TRAINER_ASSIGNMENT {
    string   id          PK "cuid()"
    string   gymId       FK "GYM.id"
    string   trainerId   FK "TRAINER(id, gymId)"
    string   memberId    FK "MEMBER(id, gymId)"
    datetime startDate
    datetime endDate     "nullable"
    enum     status      "ACTIVE|COMPLETED|CANCELLED"
    string   notes
    datetime assignedAt
    datetime createdAt
    datetime updatedAt
  }

  %% ==========================================
  %% ATTENDANCE DOMAIN (Integrity Enforced)
  %% ==========================================

  ATTENDANCE_RECORD {
    string   id              PK "cuid()"
    string   gymId           FK "GYM(id, organizationId)"
    string   organizationId  FK "GYM(id, organizationId)"
    string   branchId        FK "BRANCH(id, gymId)"
    string   memberId        FK "MEMBER(id, gymId)"
    string   deviceId        FK "ATTENDANCE_DEVICE(id, branchId) (nullable)"
    enum     method          "MANUAL|QR_CODE|BIOMETRIC|RFID|FACE_RECOGNITION|MOBILE_APP"
    datetime checkInTime     "NOT NULL"
    datetime checkOutTime    "NULL = open check-in; CHECK > checkInTime"
    int      durationMinutes "computed on checkout"
    string   notes
    datetime createdAt
    datetime updatedAt
  }

  ATTENDANCE_DEVICE {
    string   id           PK "cuid()"
    string   gymId        FK "GYM.id"
    string   branchId     FK "BRANCH(id, gymId)"
    string   name
    string   deviceType   "HIKVISION|GENERIC_WEBHOOK|RFID_READER|QR_SCANNER"
    string   identifier   "UK with branchId AND UK with gymId"
    string   apiEndpoint  "nullable"
    string   webhookPath  "nullable"
    boolean  isActive
    datetime lastSeenAt   "nullable"
    json     metadata     "AES-256 encrypted credentials"
    datetime createdAt
    datetime updatedAt
  }

  %% ==========================================
  %% PROVIDER CONNECTIONS
  %% ==========================================

  PROVIDER_CONNECTION {
    string   id               PK "cuid()"
    string   gymId            FK "GYM.id"
    string   branchId         FK "BRANCH(id, gymId) (nullable)"
    enum     providerType     "NEON|SANITY"
    enum     status           "CONNECTED|DISCONNECTED|ERROR|PENDING"
    string   encryptedConfig  "AES-256-GCM encrypted JSON"
    string   projectRef       "human-readable"
    datetime lastTestedAt     "nullable"
    datetime lastErrorAt      "nullable"
    string   lastErrorMessage "nullable"
    datetime createdAt
    datetime updatedAt
  }

  %% ==========================================
  %% SAAS PLATFORM BILLING (Gym → SaaS Owner)
  %% ==========================================

  INVOICE {
    string   id                  PK "cuid()"
    string   organizationId      FK "ORGANIZATION.id"
    string   gymId               FK "GYM(id, organizationId) (nullable)"
    string   invoiceNumber       UK
    datetime billingPeriodStart
    datetime billingPeriodEnd
    decimal  baseSubscription    "NUMERIC(12,2) >= 0"
    decimal  neonUsageCost       "NUMERIC(12,2) >= 0"
    decimal  sanityUsageCost     "NUMERIC(12,2) >= 0"
    decimal  maintenanceCost     "NUMERIC(12,2) >= 0"
    decimal  markupRate          "NUMERIC(5,4) between 0 and 1.0"
    decimal  totalAmount         "CHECK formula = (subtotal) * (1 + markup)"
    string   currency            "CHECK IN ('INR','USD','EUR','GBP')"
    enum     status              "DRAFT|PENDING|PAID|OVERDUE|CANCELLED|PARTIALLY_PAID"
    datetime dueDate
    datetime issuedAt            "nullable"
    datetime paidAt              "nullable"
    string   notes
    datetime createdAt
    datetime updatedAt
  }

  PAYMENT_TRANSACTION {
    string   id            PK "cuid()"
    string   invoiceId     FK "INVOICE.id"
    decimal  amount        "NUMERIC(12,2) > 0"
    string   currency      "CHECK IN ('INR','USD','EUR','GBP')"
    string   gateway       "RAZORPAY|STRIPE|MANUAL"
    string   gatewayRef    "UK with gateway (idempotency)"
    enum     status        "PENDING|SUCCESS|FAILED|REFUNDED"
    string   failureReason "nullable"
    datetime paidAt        "nullable"
    datetime createdAt
    datetime updatedAt
  }

  %% ==========================================
  %% GYM-MEMBER BILLING (Member → Gym)
  %% ==========================================

  MEMBER_INVOICE {
    string   id             PK "cuid()"
    string   organizationId FK "ORGANIZATION.id"
    string   gymId          FK "GYM(id, organizationId)"
    string   memberId       FK "MEMBER(id, gymId)"
    string   subscriptionId FK "MEMBER_SUBSCRIPTION(id, gymId) (nullable)"
    string   invoiceNumber  "UK with gymId"
    decimal  amount         "NUMERIC(12,2) >= 0"
    string   currency       "CHECK IN ('INR','USD','EUR','GBP')"
    datetime dueDate
    enum     status         "PENDING|PAID|OVERDUE|CANCELLED|PARTIALLY_PAID"
    datetime issuedAt
    string   notes
    datetime createdAt
    datetime updatedAt
  }

  MEMBER_PAYMENT {
    string   id              PK "cuid()"
    string   memberInvoiceId FK "MEMBER_INVOICE.id"
    decimal  amount          "NUMERIC(12,2) > 0"
    string   currency        "CHECK IN ('INR','USD','EUR','GBP')"
    string   gateway         "default: MANUAL"
    string   gatewayRef      "UK with gateway (idempotency)"
    enum     status          "PENDING|SUCCESS|FAILED|REFUNDED"
    string   failureReason   "nullable"
    datetime paidAt          "nullable"
    datetime createdAt
    datetime updatedAt
  }

  %% ==========================================
  %% AUDIT (Immutable Ledger)
  %% ==========================================

  AUDIT_LOG {
    string   id             PK "cuid()"
    string   organizationId FK "ORGANIZATION.id (nullable)"
    string   gymId          FK "GYM(id, organizationId) (nullable)"
    string   userId         FK "USER.id (nullable — system events)"
    string   action         "e.g. MEMBER_CREATED"
    string   resourceType   "e.g. Member"
    string   resourceId
    json     details        "JSONB audit state"
    string   ipAddress      "nullable"
    string   userAgent      "nullable"
    datetime createdAt      "Immutable trigger: blocks UPDATE/DELETE"
  }

  %% ==========================================
  %% RELATIONSHIPS
  %% ==========================================

  ORGANIZATION ||--o{ GYM : "has many"
  GYM ||--o{ BRANCH : "has many"

  ORGANIZATION ||--o{ USER : "platform users"
  USER ||--o{ USER_GYM_ACCESS : "gym permissions"
  GYM ||--o{ USER_GYM_ACCESS : "scoped to"
  BRANCH ||--o{ USER_GYM_ACCESS : "optional branch scope"

  GYM ||--o{ MEMBER : "composite (gymId, orgId)"
  BRANCH ||--o{ MEMBER : "composite (branchId, gymId)"
  USER ||--o| MEMBER : "optional user login"

  GYM ||--o{ MEMBERSHIP_PLAN : "composite (gymId, orgId)"
  GYM ||--o{ MEMBER_SUBSCRIPTION : "composite (gymId, orgId)"
  BRANCH ||--o{ MEMBER_SUBSCRIPTION : "composite (branchId, gymId)"
  MEMBER ||--o{ MEMBER_SUBSCRIPTION : "composite (memberId, gymId)"
  MEMBERSHIP_PLAN ||--o{ MEMBER_SUBSCRIPTION : "composite (planId, gymId)"

  GYM ||--o{ TRAINER : "composite (gymId, orgId)"
  USER ||--o| TRAINER : "optional staff login"
  TRAINER ||--o{ TRAINER_CERTIFICATION : "1NF cascade"
  TRAINER ||--o{ TRAINER_SPECIALTY : "1NF junction"
  SPECIALTY ||--o{ TRAINER_SPECIALTY : "lookup"

  GYM ||--o{ TRAINER_ASSIGNMENT : "scoped to"
  TRAINER ||--o{ TRAINER_ASSIGNMENT : "composite (trainerId, gymId)"
  MEMBER ||--o{ TRAINER_ASSIGNMENT : "composite (memberId, gymId)"

  GYM ||--o{ ATTENDANCE_RECORD : "composite (gymId, orgId)"
  BRANCH ||--o{ ATTENDANCE_RECORD : "composite (branchId, gymId)"
  MEMBER ||--o{ ATTENDANCE_RECORD : "composite (memberId, gymId)"
  ATTENDANCE_DEVICE ||--o{ ATTENDANCE_RECORD : "composite (deviceId, branchId)"
  GYM ||--o{ ATTENDANCE_DEVICE : "registered devices"
  BRANCH ||--o{ ATTENDANCE_DEVICE : "composite (branchId, gymId)"

  GYM ||--o{ PROVIDER_CONNECTION : "creds mapping"
  BRANCH ||--o{ PROVIDER_CONNECTION : "composite (branchId, gymId)"

  ORGANIZATION ||--o{ INVOICE : "SaaS invoices"
  GYM ||--o{ INVOICE : "composite (gymId, orgId)"
  INVOICE ||--o{ PAYMENT_TRANSACTION : "SaaS payments"

  ORGANIZATION ||--o{ MEMBER_INVOICE : "tenant owner"
  GYM ||--o{ MEMBER_INVOICE : "composite (gymId, orgId)"
  MEMBER ||--o{ MEMBER_INVOICE : "composite (memberId, gymId)"
  MEMBER_SUBSCRIPTION ||--o{ MEMBER_INVOICE : "composite (subId, gymId)"
  MEMBER_INVOICE ||--o{ MEMBER_PAYMENT : "member payments"

  ORGANIZATION ||--o{ AUDIT_LOG : "audit entries"
  GYM ||--o{ AUDIT_LOG : "composite (gymId, orgId)"
  USER ||--o{ AUDIT_LOG : "actor"
```

---

## 2. Integrity Verification Matrix

| Area | Rule Enforced | Implementation | Test Status |
|------|---------------|----------------|-------------|
| **1. User Access** | No cross-organization staff access | PostgreSQL Trigger `trg_user_gym_access_org_consistency` | ✅ Passed |
| **2. Audit Log FK** | AuditLog references Gym | `FOREIGN KEY ("gymId", "organizationId") REFERENCES gyms("id", "organizationId")` | ✅ Passed |
| **3. Audit Immutability** | Audit records cannot be modified/deleted | PostgreSQL Trigger `trg_audit_logs_immutable` | ✅ Passed |
| **4. Dual Login Links** | Account can be Member and Trainer | Unique `userId` on Member & Trainer separately | ✅ Passed |
| **5. Trainer Certs** | Renewal vs. duplicate distinction | `@@unique([trainerId, certificationName, issuedAt])` | ✅ Passed |
| **6. Device Scoping** | Unique identifier per Gym & per Branch | `@@unique([branchId, identifier])` and `@@unique([gymId, identifier])` | ✅ Passed |
| **7. Provider Connections** | Exactly 1 connection per type at gym level | Partial UNIQUE index `WHERE branch_id IS NULL` | ✅ Passed |
| **8. Currency Check** | Valid ISO Currency codes | `CHECK (currency IN ('INR','USD','EUR','GBP'))` | ✅ Passed |
| **9. Invoice Reconciliation** | Total matches exact formula | `CHECK (totalAmount = ROUND((subtotal) * (1 + markupRate), 2))` | ✅ Passed |
| **10. Multi-Subscriptions** | Allow multiple active subscriptions | No artificial single-sub DB constraint | ✅ Passed |
| **11. Row-Level Security** | Zero data leakage across tenants | PostgreSQL RLS on `members`, `member_subscriptions`, `attendance_records`, `member_invoices`, `trainers` | ✅ Passed |
| **12. Concurrency Check-in** | Parallel check-ins cannot double check-in | Single open check-in partial index `WHERE checkOutTime IS NULL` | ✅ Passed |
| **13. Concurrency Payment** | Parallel webhooks cannot double credit | `@@unique([gateway, gatewayRef])` idempotency key | ✅ Passed |

---

## 3. Live Test Execution Results (21/21 Passing)

```
================================================================
GymERP Database Architecture V2.1 — Final Integrity & RLS Suite
================================================================

Cleaning test sandbox...

--- Test Group 1: Multi-Tenant Hierarchy Setup ---
✅ Base tenant hierarchy created (Org A, Gym A, Branch A1 & Org B, Gym B, Branch B1)

--- Test Group 2: User Access & Cross-Org Isolation ---
✅ PASSED: Duplicate gym-wide access assignment (null branchId) must be rejected
✅ PASSED: Cross-Organization access assignment must be rejected by consistency trigger

--- Test Group 3: Audit Log Composite FK & Immutability ---
✅ Audit log created with composite reference to Gym(id, orgId)
✅ PASSED: Audit log UPDATE must be rejected by immutability trigger
✅ PASSED: Audit log DELETE must be rejected by immutability trigger

--- Test Group 4: Member & Trainer Login Links ---
✅ Same user account successfully holds both Member and Trainer profiles
✅ PASSED: Second Member profile for same userId must be rejected

--- Test Group 5: Trainer Certifications & Renewals ---
✅ PASSED: Duplicate Trainer Certification with identical name and issue date must be rejected
✅ Trainer certification renewal with updated issuedAt date succeeded

--- Test Group 6: Attendance Device Scoping ---
✅ PASSED: Duplicate device identifier within same Gym must be rejected

--- Test Group 7: Provider Connections Unicity ---
✅ PASSED: Second Gym-level ProviderConnection for same ProviderType must be rejected

--- Test Group 8: Financial Validation & Reconciliation ---
✅ PASSED: MembershipPlan with invalid currency (e.g. XYZ) must be rejected
✅ Multiple subscriptions for same member successfully allowed
✅ PASSED: Invoice with unreconciled totalAmount must be rejected by check constraint
✅ Invoice formula reconciliation verified (total matches base + usage * markup)

--- Test Group 9: PostgreSQL Row-Level Security (RLS) ---
✅ RLS SELECT Isolation PASSED: Gym A context cannot view Gym B members
✅ RLS UPDATE Isolation PASSED: Gym A context cannot update Gym B members (0 rows affected)
✅ RLS DELETE Isolation PASSED: Gym A context cannot delete Gym B members (0 rows affected)

--- Test Group 10: Real Concurrency Tests ---
Running concurrent attendance check-in test...
✅ CONCURRENCY PASSED: Exactly 1 open check-in succeeded, conflicting check-in rejected
Running concurrent payment webhook idempotency test...
✅ CONCURRENCY PASSED: Exactly 1 payment webhook processed, race condition rejected by idempotency key

================================================================
FINAL RESULTS: 21 PASSED | 0 FAILED
================================================================
```
