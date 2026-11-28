# GymERP — Entity Relationship Diagram & Architecture V2.2
> **Platform:** Multi-tenant Gym Management SaaS  
> **Database:** Central Neon PostgreSQL (v18.6 locally / v16+ in Cloud)  
> **Schema Model:** 3NF-oriented transactional schema with non-identifying relationships, composite tenant isolation, strict auditability, and zero fake column annotations  
> **Version:** 2.2 — Final Integrity & Precision Release — November 2026

---

## 1. Complete V2.2 Production-Grade ER Diagram (Mermaid)

```mermaid
erDiagram

  %% ==========================================
  %% 1. TENANT HIERARCHY
  %% ==========================================

  ORGANIZATION {
    string   id              PK "cuid()"
    string   name
    string   slug            UK "organization slug"
    string   email           UK "contact email"
    string   phone           "nullable"
    string   address         "nullable"
    string   logoUrl         "nullable"
    enum     status          "ACTIVE|SUSPENDED|CANCELLED"
    datetime createdAt
    datetime updatedAt
  }

  GYM {
    string   id              PK "cuid(); UK(id, organizationId)"
    string   organizationId  FK "ORGANIZATION(id) ON DELETE RESTRICT; UK(id, organizationId)"
    string   name
    string   slug            "UK with organizationId"
    string   description     "nullable"
    string   logoUrl         "nullable"
    string   currency        "CHECK IN ('INR','USD','EUR','GBP')"
    string   timezone        "default: Asia/Kolkata"
    enum     status          "ACTIVE|SUSPENDED|TRIAL|CANCELLED"
    string   phone           "nullable"
    string   email           "nullable"
    string   address         "nullable"
    datetime createdAt
    datetime updatedAt
  }

  BRANCH {
    string   id              PK "cuid(); UK(id, gymId)"
    string   gymId           FK "GYM(id) ON DELETE RESTRICT; UK(id, gymId)"
    string   name
    string   slug            "UK with gymId (nullable)"
    string   address         "nullable"
    string   phone           "nullable"
    enum     status          "ACTIVE|INACTIVE|SUSPENDED"
    datetime createdAt
    datetime updatedAt
  }

  %% ==========================================
  %% 2. AUTH & ACCESS CONTROL
  %% ==========================================

  USER {
    string   id              PK "cuid(); UK(id, organizationId)"
    string   organizationId  FK "ORGANIZATION(id) ON DELETE RESTRICT (nullable; CHECK: NULL iff SUPER_ADMIN); UK(id, organizationId)"
    string   email           UK "case-insensitive lower index"
    string   name
    string   avatarUrl       "nullable"
    enum     platformRole    "SUPER_ADMIN|USER"
    enum     status          "ACTIVE|SUSPENDED|INACTIVE"
    datetime disabledAt      "nullable; CHECK: INACTIVE <=> disabledAt NOT NULL"
    datetime createdAt
    datetime updatedAt
  }

  USER_GYM_ACCESS {
    string   id              PK "cuid()"
    string   userId          FK "USER(id) ON DELETE RESTRICT"
    string   gymId           FK "GYM(id) ON DELETE RESTRICT"
    string   branchId        FK "BRANCH(id, gymId) ON DELETE RESTRICT (nullable)"
    enum     role            "OWNER|MANAGER|TRAINER|FRONT_DESK|MEMBER"
    datetime createdAt
    datetime updatedAt
  }

  %% ==========================================
  %% 3. GYM OPERATIONS & MEMBERSHIP
  %% ==========================================

  MEMBER {
    string   id                    PK "cuid(); UK(id, gymId)"
    string   gymId                 FK "GYM(id, organizationId) ON DELETE RESTRICT; UK(id, gymId)"
    string   organizationId        FK "GYM(id, organizationId) ON DELETE RESTRICT"
    string   branchId              FK "BRANCH(id, gymId) ON DELETE RESTRICT (nullable)"
    string   userId                FK "USER(id, organizationId) ON DELETE SET NULL (userId) (nullable)"
    string   memberCode            "UK with gymId"
    string   firstName
    string   lastName
    string   email                 "nullable"
    string   phone                 "nullable"
    datetime dateOfBirth           "nullable"
    enum     gender                "MALE|FEMALE|OTHER|PREFER_NOT_TO_SAY"
    string   address               "nullable"
    string   photoUrl              "nullable"
    string   emergencyContactName  "nullable"
    string   emergencyContactPhone "nullable"
    enum     status                "ACTIVE|INACTIVE|SUSPENDED|EXPIRED"
    datetime joinedAt
    datetime createdAt
    datetime updatedAt
  }

  MEMBERSHIP_PLAN {
    string   id             PK "cuid(); UK(id, gymId)"
    string   gymId          FK "GYM(id, organizationId) ON DELETE RESTRICT; UK(id, gymId)"
    string   organizationId FK "GYM(id, organizationId) ON DELETE RESTRICT"
    string   name
    string   description    "nullable"
    int      durationDays   "CHECK > 0"
    decimal  price          "NUMERIC(12,2) >= 0"
    string   currency       "CHECK IN ('INR','USD','EUR','GBP')"
    int      maxFreezeDays  "CHECK >= 0"
    boolean  isActive
    datetime createdAt
    datetime updatedAt
  }

  MEMBER_SUBSCRIPTION {
    string   id                   PK "cuid(); UK(id, gymId); UK(id, memberId, gymId)"
    string   gymId                FK "GYM(id, organizationId) ON DELETE RESTRICT; UK(id, gymId); UK(id, memberId, gymId)"
    string   organizationId       FK "GYM(id, organizationId) ON DELETE RESTRICT"
    string   branchId             FK "BRANCH(id, gymId) ON DELETE RESTRICT (nullable)"
    string   memberId             FK "MEMBER(id, gymId) ON DELETE RESTRICT; UK(id, memberId, gymId)"
    string   planId               FK "MEMBERSHIP_PLAN(id, gymId) ON DELETE RESTRICT"
    string   planNameSnapshot     "Historical snapshot"
    decimal  priceAtPurchase      "NUMERIC(12,2) >= 0 snapshot"
    string   currency             "CHECK IN ('INR','USD','EUR','GBP')"
    int      durationDaysSnapshot "CHECK > 0 snapshot"
    datetime startDate
    datetime endDate              "CHECK > startDate"
    enum     status               "ACTIVE|EXPIRED|CANCELLED|PENDING|PAUSED"
    string   notes                "nullable"
    datetime createdAt
    datetime updatedAt
  }

  SUBSCRIPTION_FREEZE {
    string   id             PK "cuid()"
    string   subscriptionId FK "MEMBER_SUBSCRIPTION(id, gymId) ON DELETE CASCADE"
    string   gymId          FK "MEMBER_SUBSCRIPTION(id, gymId) ON DELETE RESTRICT"
    datetime startDate
    datetime endDate        "CHECK > startDate"
    int      freezeDays     "CHECK freezeDays = EXTRACT(DAY FROM (endDate - startDate))"
    string   reason         "nullable"
    datetime createdAt
  }

  %% ==========================================
  %% 4. TRAINER DOMAIN (1NF Normalized)
  %% ==========================================

  TRAINER {
    string   id             PK "cuid(); UK(id, gymId)"
    string   gymId          FK "GYM(id, organizationId) ON DELETE RESTRICT; UK(id, gymId)"
    string   organizationId FK "GYM(id, organizationId) ON DELETE RESTRICT"
    string   userId         FK "USER(id, organizationId) ON DELETE SET NULL (userId) (nullable)"
    string   trainerCode    "UK with gymId"
    string   firstName
    string   lastName
    string   email                 "nullable"
    string   phone                 "nullable"
    datetime dateOfBirth           "nullable"
    enum     gender         "MALE|FEMALE|OTHER|PREFER_NOT_TO_SAY"
    string   photoUrl       "nullable"
    string   bio            "nullable"
    enum     status         "ACTIVE|INACTIVE|SUSPENDED"
    datetime hiredAt
    datetime createdAt
    datetime updatedAt
  }

  TRAINER_CERTIFICATION {
    string   id                   PK "cuid()"
    string   trainerId            FK "TRAINER(id, gymId) ON DELETE CASCADE"
    string   gymId                FK "TRAINER(id, gymId) ON DELETE RESTRICT"
    string   certificationName
    string   issuingOrganization
    datetime issuedAt             "UK(trainerId, certName, issuedAt) renewal safe"
    datetime expiresAt            "nullable (lifetime certs); CHECK expiresAt > issuedAt"
    datetime createdAt
  }

  SPECIALTY {
    string   id        PK "cuid()"
    string   name      UK "e.g. CrossFit, Yoga"
    datetime createdAt
  }

  TRAINER_SPECIALTY {
    string  id          PK "cuid()"
    string  trainerId   FK "TRAINER(id, gymId) ON DELETE CASCADE"
    string  gymId       FK "TRAINER(id, gymId) ON DELETE RESTRICT"
    string  specialtyId FK "SPECIALTY(id) ON DELETE RESTRICT"
  }

  TRAINER_ASSIGNMENT {
    string   id          PK "cuid()"
    string   gymId       FK "GYM(id) ON DELETE RESTRICT"
    string   trainerId   FK "TRAINER(id, gymId) ON DELETE RESTRICT"
    string   memberId    FK "MEMBER(id, gymId) ON DELETE RESTRICT"
    datetime startDate   "Effective coaching start date"
    datetime endDate     "nullable; CHECK > startDate"
    enum     status      "ACTIVE|COMPLETED|CANCELLED"
    string   notes       "nullable"
    datetime createdAt   "Audit creation timestamp"
    datetime updatedAt
  }

  %% ==========================================
  %% 5. ATTENDANCE & HARDWARE (HAL)
  %% ==========================================

  ATTENDANCE_RECORD {
    string   id              PK "cuid()"
    string   gymId           FK "GYM(id, organizationId) ON DELETE RESTRICT"
    string   organizationId  FK "GYM(id, organizationId) ON DELETE RESTRICT"
    string   branchId        FK "BRANCH(id, gymId) ON DELETE RESTRICT"
    string   memberId        FK "MEMBER(id, gymId) ON DELETE RESTRICT"
    string   deviceId        FK "ATTENDANCE_DEVICE(id, branchId) ON DELETE SET NULL (deviceId) (nullable)"
    enum     method          "MANUAL|QR_CODE|BIOMETRIC|RFID|FACE_RECOGNITION|MOBILE_APP"
    datetime checkInTime     "NOT NULL"
    datetime checkOutTime    "nullable (NULL = open check-in); CHECK > checkInTime"
    int      durationMinutes "CHECK: NULL iff checkOutTime IS NULL"
    string   notes           "nullable"
    datetime createdAt
    datetime updatedAt
  }

  ATTENDANCE_DEVICE {
    string   id            PK "cuid(); UK(id, branchId)"
    string   gymId         FK "GYM(id) ON DELETE RESTRICT"
    string   branchId      FK "BRANCH(id, gymId) ON DELETE RESTRICT; UK(id, branchId)"
    string   name
    enum     deviceType    "HIKVISION|GENERIC_WEBHOOK|RFID_READER|QR_SCANNER"
    string   identifier    "UK with gymId"
    string   apiEndpoint   "nullable"
    string   webhookPath   "UK tenant webhook routing"
    string   webhookSecret "nullable (AES-256-GCM encrypted + keyId for rotation)"
    boolean  isActive
    datetime lastSeenAt    "nullable"
    json     metadata      "AES-256 encrypted credentials"
    datetime createdAt
    datetime updatedAt
  }

  %% ==========================================
  %% 6. INFRASTRUCTURE CONNECTIONS
  %% ==========================================

  PROVIDER_CONNECTION {
    string   id               PK "cuid()"
    string   gymId            FK "GYM(id) ON DELETE RESTRICT"
    string   branchId         FK "BRANCH(id, gymId) ON DELETE RESTRICT (nullable)"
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
  %% 7. SAAS PLATFORM BILLING (Gym → SaaS Owner)
  %% ==========================================

  INVOICE {
    string   id                  PK "cuid(); UK(id, organizationId, currency); UK(id, currency)"
    string   organizationId      FK "ORGANIZATION(id) ON DELETE RESTRICT; UK(id, organizationId, currency)"
    string   gymId               FK "GYM(id, organizationId) ON DELETE RESTRICT (nullable)"
    string   invoiceNumber       UK "SaaS platform invoice number"
    enum     formulaVersion      "V1"
    datetime billingPeriodStart
    datetime billingPeriodEnd    "CHECK > billingPeriodStart"
    decimal  baseSubscription    "NUMERIC(12,2) >= 0"
    decimal  neonUsageCost       "NUMERIC(12,2) >= 0"
    decimal  sanityUsageCost     "NUMERIC(12,2) >= 0"
    decimal  maintenanceCost     "NUMERIC(12,2) >= 0"
    decimal  markupRate          "NUMERIC(5,4) between 0 and 1.0"
    decimal  totalAmount         "CHECK: CASE formulaVersion WHEN 'V1' THEN total = (subtotal)*(1+markup) ELSE false END"
    string   currency            "CHECK IN ('INR','USD','EUR','GBP'); UK(id, organizationId, currency); UK(id, currency)"
    enum     status              "DRAFT|PENDING|PAID|OVERDUE|CANCELLED|PARTIALLY_PAID"
    datetime dueDate
    datetime issuedAt            "nullable"
    datetime paidAt              "nullable"
    string   notes               "nullable"
    datetime createdAt
    datetime updatedAt
  }

  PAYMENT_TRANSACTION {
    string   id             PK "cuid()"
    string   invoiceId      FK "INVOICE(id, organizationId, currency) ON DELETE RESTRICT"
    string   organizationId FK "INVOICE(id, organizationId, currency) ON DELETE RESTRICT"
    decimal  amount         "NUMERIC(12,2) > 0"
    decimal  refundedAmount "NUMERIC(12,2) >= 0 AND <= amount, default 0"
    string   currency       "FK matched to INVOICE(currency)"
    enum     gateway        "RAZORPAY|STRIPE|MANUAL"
    string   gatewayRef     "UK with gateway (idempotency)"
    enum     status         "PENDING|SUCCESS|FAILED|REFUNDED"
    string   failureReason  "nullable"
    datetime paidAt         "nullable"
    datetime createdAt
    datetime updatedAt
  }

  %% ==========================================
  %% 8. GYM-MEMBER BILLING (Member → Gym)
  %% ==========================================

  MEMBER_INVOICE {
    string   id             PK "cuid(); UK(id, gymId, currency)"
    string   organizationId FK "ORGANIZATION(id) ON DELETE RESTRICT"
    string   gymId          FK "GYM(id, organizationId) ON DELETE RESTRICT; UK(id, gymId, currency)"
    string   memberId       FK "MEMBER(id, gymId) ON DELETE RESTRICT"
    string   subscriptionId FK "MEMBER_SUBSCRIPTION(id, memberId, gymId) ON DELETE SET NULL (subscriptionId) (nullable)"
    string   invoiceNumber  "UK with gymId (via sequence counter)"
    decimal  subtotal       "NUMERIC(12,2) >= 0"
    decimal  taxAmount      "NUMERIC(12,2) >= 0, default 0"
    decimal  discountAmount "NUMERIC(12,2) >= 0, default 0"
    decimal  totalAmount    "NUMERIC(12,2) >= 0; CHECK totalAmount = subtotal + taxAmount - discountAmount"
    string   currency       "CHECK IN ('INR','USD','EUR','GBP'); UK(id, gymId, currency)"
    datetime dueDate
    enum     status         "PENDING|PAID|OVERDUE|CANCELLED|PARTIALLY_PAID"
    datetime issuedAt
    string   notes          "nullable"
    datetime createdAt
    datetime updatedAt
  }

  MEMBER_PAYMENT {
    string   id              PK "cuid()"
    string   memberInvoiceId FK "MEMBER_INVOICE(id, gymId, currency) ON DELETE RESTRICT"
    string   gymId           FK "MEMBER_INVOICE(id, gymId, currency) ON DELETE RESTRICT"
    decimal  amount          "NUMERIC(12,2) > 0"
    decimal  refundedAmount  "NUMERIC(12,2) >= 0 AND <= amount, default 0"
    string   currency        "FK matched to MEMBER_INVOICE(currency)"
    enum     gateway         "RAZORPAY|STRIPE|MANUAL"
    string   gatewayRef      "UK with gymId, gateway (tenant idempotency)"
    enum     status          "PENDING|SUCCESS|FAILED|REFUNDED"
    string   failureReason   "nullable"
    datetime paidAt          "nullable"
    datetime createdAt
    datetime updatedAt
  }

  MEMBER_INVOICE_SEQUENCE {
    string   id            PK "cuid()"
    string   gymId         FK "GYM(id) ON DELETE CASCADE, UK"
    string   prefix        "default: 'MINV'"
    int      currentNumber "Atomic counter for gapless invoice generation"
    datetime updatedAt
  }

  %% ==========================================
  %% 9. AUDIT (Immutable Ledger)
  %% ==========================================

  AUDIT_LOG {
    string   id             PK "cuid()"
    string   organizationId FK "ORGANIZATION(id) ON DELETE RESTRICT (nullable for system)"
    string   gymId          FK "GYM(id, organizationId) ON DELETE RESTRICT (nullable for org-level)"
    string   userId         FK "USER(id) ON DELETE RESTRICT (nullable for cron/webhook)"
    string   action         "e.g. MEMBER_CREATED"
    string   resourceType   "e.g. Member"
    string   resourceId
    json     details        "JSONB audit state (no secrets/tokens)"
    string   ipAddress      "nullable"
    string   userAgent      "nullable"
    datetime createdAt      "Immutable trigger: blocks UPDATE/DELETE/TRUNCATE"
  }

  %% ==========================================
  %% NON-IDENTIFYING RELATIONSHIPS & CARDINALITIES
  %% ==========================================

  ORGANIZATION ||..o{ GYM : "has many"
  GYM ||..o{ BRANCH : "has many"

  ORGANIZATION |o..o{ USER : "platform users (null for SUPER_ADMIN)"
  USER ||..o{ USER_GYM_ACCESS : "gym permissions"
  GYM ||..o{ USER_GYM_ACCESS : "scoped to"
  BRANCH |o..o{ USER_GYM_ACCESS : "optional branch scope"

  GYM ||..o{ MEMBER : "composite (gymId, orgId)"
  BRANCH |o..o{ MEMBER : "assigned branch"
  USER |o..o{ MEMBER : "optional login per gym"

  GYM ||..o{ MEMBERSHIP_PLAN : "composite (gymId, orgId)"
  GYM ||..o{ MEMBER_SUBSCRIPTION : "composite (gymId, orgId)"
  BRANCH |o..o{ MEMBER_SUBSCRIPTION : "registered branch"
  MEMBER ||..o{ MEMBER_SUBSCRIPTION : "composite (memberId, gymId)"
  MEMBERSHIP_PLAN ||..o{ MEMBER_SUBSCRIPTION : "composite (planId, gymId)"

  MEMBER_SUBSCRIPTION ||..o{ SUBSCRIPTION_FREEZE : "composite (subscriptionId, gymId)"

  GYM ||..o{ TRAINER : "composite (gymId, orgId)"
  USER |o..o{ TRAINER : "optional login per gym"
  TRAINER ||..o{ TRAINER_CERTIFICATION : "composite (trainerId, gymId)"
  TRAINER ||..o{ TRAINER_SPECIALTY : "composite (trainerId, gymId)"
  SPECIALTY ||..o{ TRAINER_SPECIALTY : "lookup"

  GYM ||..o{ TRAINER_ASSIGNMENT : "scoped to"
  TRAINER ||..o{ TRAINER_ASSIGNMENT : "composite (trainerId, gymId)"
  MEMBER ||..o{ TRAINER_ASSIGNMENT : "composite (memberId, gymId)"

  GYM ||..o{ ATTENDANCE_RECORD : "composite (gymId, orgId)"
  BRANCH ||..o{ ATTENDANCE_RECORD : "composite (branchId, gymId)"
  MEMBER ||..o{ ATTENDANCE_RECORD : "composite (memberId, gymId)"
  ATTENDANCE_DEVICE |o..o{ ATTENDANCE_RECORD : "logging device"
  GYM ||..o{ ATTENDANCE_DEVICE : "registered devices"
  BRANCH ||..o{ ATTENDANCE_DEVICE : "composite (branchId, gymId)"

  GYM ||..o{ PROVIDER_CONNECTION : "creds mapping"
  BRANCH |o..o{ PROVIDER_CONNECTION : "optional branch creds"

  ORGANIZATION ||..o{ INVOICE : "SaaS invoices"
  GYM |o..o{ INVOICE : "optional gym scope"
  INVOICE ||..o{ PAYMENT_TRANSACTION : "composite (invoiceId, organizationId, currency)"

  ORGANIZATION ||..o{ MEMBER_INVOICE : "tenant owner"
  GYM ||..o{ MEMBER_INVOICE : "composite (gymId, orgId)"
  MEMBER ||..o{ MEMBER_INVOICE : "composite (memberId, gymId)"
  MEMBER_SUBSCRIPTION |o..o{ MEMBER_INVOICE : "billed subscription"
  MEMBER_INVOICE ||..o{ MEMBER_PAYMENT : "composite (invoiceId, gymId, currency)"
  GYM ||..o| MEMBER_INVOICE_SEQUENCE : "1:1 counter per gym"

  ORGANIZATION |o..o{ AUDIT_LOG : "RESTRICT on delete"
  GYM |o..o{ AUDIT_LOG : "composite RESTRICT"
  USER |o..o{ AUDIT_LOG : "actor RESTRICT"
```

---

## 2. PostgreSQL Constraint & Index Specification

To maintain 100% clean entity definitions without polluting Mermaid attributes with pseudo-columns, all database-level business constraints, partial indexes, and exclusion rules are specified below:

### A. Partial Unique Indexes
1. **UserGymAccess Gym-Wide Uniqueness:**
   ```sql
   CREATE UNIQUE INDEX uq_user_gym_access_gym_wide
   ON user_gym_accesses (user_id, gym_id)
   WHERE branch_id IS NULL;
   ```
2. **UserGymAccess Branch-Specific Uniqueness:**
   ```sql
   CREATE UNIQUE INDEX uq_user_gym_access_branch
   ON user_gym_accesses (user_id, gym_id, branch_id)
   WHERE branch_id IS NOT NULL;
   ```
3. **TrainerAssignment Active Exclusivity:**
   ```sql
   CREATE UNIQUE INDEX uq_trainer_assignment_active
   ON trainer_assignments (trainer_id, member_id)
   WHERE status = 'ACTIVE';
   ```
4. **Attendance Single Open Check-In:**
   ```sql
   CREATE UNIQUE INDEX attendance_one_open_checkin_per_member
   ON attendance_records (member_id)
   WHERE check_out_time IS NULL;
   ```

### B. Standard & Multi-Column Unique Constraints (Target Keys)
1. **`gyms`:** `UNIQUE (id, organization_id)`
2. **`branches`:** `UNIQUE (id, gym_id)`
3. **`users`:** `UNIQUE (id, organization_id)`
4. **`members`:** `UNIQUE (id, gym_id)`
5. **`membership_plans`:** `UNIQUE (id, gym_id)`
6. **`member_subscriptions`:** `UNIQUE (id, gym_id)` AND `UNIQUE (id, member_id, gym_id)`
7. **`trainers`:** `UNIQUE (id, gym_id)`
8. **`attendance_devices`:** `UNIQUE (id, branch_id)`
9. **`invoices`:** `UNIQUE (id, organization_id, currency)` AND `UNIQUE (id, currency)`
10. **`member_invoices`:** `UNIQUE (id, gym_id, currency)`
11. **`member_invoice_sequences`:** `UNIQUE (gym_id)`
12. **`trainer_certifications`:** `UNIQUE (trainer_id, certification_name, issued_at)`
13. **`provider_connections`:** `UNIQUE NULLS NOT DISTINCT (gym_id, branch_id, provider_type)`
14. **`invoices` Billing Period:** `UNIQUE NULLS NOT DISTINCT (organization_id, gym_id, billing_period_start, billing_period_end)`

### C. Exclusion & Freeze Validation Rules
1. **Subscription Freeze Overlap Exclusion (GiST):**
   ```sql
   ALTER TABLE subscription_freezes
   ADD CONSTRAINT no_overlapping_freezes
   EXCLUDE USING gist (
     subscription_id WITH =,
     tstzrange(start_date, end_date) WITH &&
   );
   ```
2. **Subscription Freeze Duration Check:**
   ```sql
   ALTER TABLE subscription_freezes
   ADD CONSTRAINT chk_freeze_duration
   CHECK (freeze_days = EXTRACT(DAY FROM (end_date - start_date)));
   ```

### D. Integrity & State Machine CHECK Constraints
1. **User Deactivation Consistency:**
   ```sql
   ALTER TABLE users
   ADD CONSTRAINT chk_user_disabled_status
   CHECK ((status = 'INACTIVE' AND disabled_at IS NOT NULL) OR (status != 'INACTIVE' AND disabled_at IS NULL));
   ```
2. **AuditLog Org-Gym Relationship:**
   ```sql
   ALTER TABLE audit_logs
   ADD CONSTRAINT chk_audit_log_org_gym_hierarchy
   CHECK (gym_id IS NULL OR organization_id IS NOT NULL);
   ```
3. **SaaS Invoice V1 Formula Reconciliation:**
   ```sql
   ALTER TABLE invoices
   ADD CONSTRAINT chk_invoice_total_reconciliation
   CHECK (
     CASE formula_version
       WHEN 'V1' THEN
         total_amount = ROUND(
           (base_subscription + neon_usage_cost + sanity_usage_cost + maintenance_cost) * (1 + markup_rate),
           2
         )
       ELSE false
     END
   );
   ```
4. **Member Invoice Financial Breakdown:**
   ```sql
   ALTER TABLE member_invoices
   ADD CONSTRAINT chk_member_invoice_financial_balance
   CHECK (total_amount = subtotal + tax_amount - discount_amount);
   ```
5. **Payment Transaction Refund Invariant:**
   ```sql
   ALTER TABLE payment_transactions
   ADD CONSTRAINT chk_payment_refund_state
   CHECK (
     (status = 'REFUNDED' AND refunded_amount = amount) OR
     (status IN ('PENDING', 'FAILED') AND refunded_amount = 0) OR
     (status = 'SUCCESS' AND refunded_amount >= 0 AND refunded_amount < amount)
   );
   ```
6. **Member Payment Refund Invariant:**
   ```sql
   ALTER TABLE member_payments
   ADD CONSTRAINT chk_member_payment_refund_state
   CHECK (
     (status = 'REFUNDED' AND refunded_amount = amount) OR
     (status IN ('PENDING', 'FAILED') AND refunded_amount = 0) OR
     (status = 'SUCCESS' AND refunded_amount >= 0 AND refunded_amount < amount)
   );
   ```

---

## 3. Entity Classification (23 Entities)

| Domain | Entity Count | Entities | Primary Key | Key Invariants & Scoping |
|:---|:---:|:---|:---|:---|
| **Tenant Hierarchy** | 3 | `Organization`, `Gym`, `Branch` | `cuid()` | `gyms(id, organizationId)` UK, `branches(id, gymId)` UK |
| **Auth & Access** | 2 | `User`, `UserGymAccess` | `cuid()` | `users(id, organizationId)` UK; Status/disabledAt consistency |
| **Gym Operations** | 4 | `Member`, `MembershipPlan`, `MemberSubscription`, `SubscriptionFreeze` | `cuid()` | `subs(id, gymId)` UK; Exclusion GiST constraint on freezes |
| **Trainer Domain** | 5 | `Trainer`, `TrainerCertification`, `Specialty`, `TrainerSpecialty`, `TrainerAssignment` | `cuid()` | Composite `(trainerId, gymId)` on certs and specialties; Active assignment UK |
| **Attendance & Hardware** | 2 | `AttendanceRecord`, `AttendanceDevice` | `cuid()` | `devices(id, branchId)` UK; Single open check-in partial UK |
| **Infrastructure** | 1 | `ProviderConnection` | `cuid()` | `(gymId, branchId, providerType)` NULLS NOT DISTINCT |
| **SaaS Platform Billing** | 2 | `Invoice`, `PaymentTransaction` | `cuid()` | `invoices(id, organizationId, currency)` UK; V1 formula CHECK with ELSE false |
| **Member Retail Billing** | 3 | `MemberInvoice`, `MemberPayment`, `MemberInvoiceSequence` | `cuid()` | `member_invoices(id, gymId, currency)` UK; 1:1 sequence counter per gym |
| **Audit Ledger** | 1 | `AuditLog` | `cuid()` | `(organizationId, gymId)` RESTRICT; Immutable trigger |
| **Total** | **23** | — | — | — |
