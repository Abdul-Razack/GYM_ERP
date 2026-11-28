# Live Database vs V2.3 ERD Comparison (All 23 Entities)

> Generated: 2026-11-23T08:03:26.761Z
> Live DB: PostgreSQL 18.6 on socket /var/run/postgresql:5432 (database: gym_erp_central)

### Entity: `organizations` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 10 columns<br>(`id`, `name`, `slug`, `email`, `phone`, `address`, `logoUrl`, `status`, `createdAt`, `updatedAt`) | Total: 10 columns<br>(`status`, `createdAt`, `updatedAt`, `id`, `name`, `slug`, `email`, `phone`, `address`, `logoUrl`) | ✅ 100% Match |
| **Foreign Keys** | *None* | *None* | Compare per migration phase |
| **Unique Keys** | organizations_pkey (id)<br>organizations_slug_key (slug)<br>organizations_email_key (email) | organizations_pkey<br>organizations_slug_key<br>organizations_email_key | Compare per migration phase |
| **CHECK Constraints** | status in OrganizationStatus | *None* | Compare per migration phase |

---

### Entity: `gyms` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 14 columns<br>(`id`, `organizationId`, `name`, `slug`, `description`, `logoUrl`, `currency`, `timezone`, `status`, `phone`, `email`, `address`, `createdAt`, `updatedAt`) | Total: 14 columns<br>(`status`, `createdAt`, `updatedAt`, `id`, `organizationId`, `name`, `slug`, `description`, `logoUrl`, `currency`, `timezone`, `phone`, `email`, `address`) | ✅ 100% Match |
| **Foreign Keys** | organizationId -> organizations(id) ON DELETE RESTRICT | organizationId -> organizations(id) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | gyms_pkey (id)<br>gyms_id_organizationId_key (id, organizationId)<br>gyms_organizationId_slug_key (organizationId, slug) | gyms_pkey<br>gyms_organizationId_slug_key<br>gyms_id_organizationId_key | Compare per migration phase |
| **CHECK Constraints** | currency IN (INR,USD,EUR,GBP)<br>status in GymStatus | *None* | Compare per migration phase |

---

### Entity: `branches` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 9 columns<br>(`id`, `gymId`, `name`, `slug`, `address`, `phone`, `status`, `createdAt`, `updatedAt`) | Total: 9 columns<br>(`status`, `createdAt`, `updatedAt`, `id`, `gymId`, `name`, `slug`, `address`, `phone`) | ✅ 100% Match |
| **Foreign Keys** | gymId -> gyms(id) ON DELETE RESTRICT | gymId -> gyms(id) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | branches_pkey (id)<br>branches_id_gymId_key (id, gymId)<br>branches_gymId_slug_key (gymId, slug) | branches_pkey<br>branches_id_gymId_key<br>branches_gymId_slug_key | Compare per migration phase |
| **CHECK Constraints** | status in BranchStatus | *None* | Compare per migration phase |

---

### Entity: `users` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 10 columns<br>(`id`, `organizationId`, `email`, `name`, `avatarUrl`, `platformRole`, `status`, `disabledAt`, `createdAt`, `updatedAt`) | Total: 8 columns<br>(`platformRole`, `createdAt`, `updatedAt`, `id`, `organizationId`, `email`, `name`, `avatarUrl`) | ⚠️ Missing in DB: `status`, `disabledAt` |
| **Foreign Keys** | organizationId -> organizations(id) ON DELETE RESTRICT | organizationId -> organizations(id) ON DELETE SET NULL | Compare per migration phase |
| **Unique Keys** | users_pkey (id)<br>users_email_key (lower email)<br>users_id_organizationId_key (id, organizationId) | users_pkey<br>users_email_key<br>users_email_lower_unique | Compare per migration phase |
| **CHECK Constraints** | (platformRole = SUPER_ADMIN) = (organizationId IS NULL)<br>(status = INACTIVE) = (disabledAt IS NOT NULL) | *None* | Compare per migration phase |

---

### Entity: `user_gym_accesses` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 7 columns<br>(`id`, `userId`, `gymId`, `branchId`, `role`, `createdAt`, `updatedAt`) | Total: 7 columns<br>(`role`, `createdAt`, `updatedAt`, `id`, `userId`, `gymId`, `branchId`) | ✅ 100% Match |
| **Foreign Keys** | userId -> users(id) ON DELETE RESTRICT<br>gymId -> gyms(id) ON DELETE RESTRICT<br>(branchId, gymId) -> branches(id, gymId) ON DELETE RESTRICT | userId -> users(id) ON DELETE RESTRICT<br>gymId -> gyms(id) ON DELETE RESTRICT<br>branchId -> branches(gymId) ON DELETE RESTRICT<br>branchId -> branches(id) ON DELETE RESTRICT<br>gymId -> branches(gymId) ON DELETE RESTRICT<br>gymId -> branches(id) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | user_gym_accesses_pkey (id)<br>uq_user_gym_access_gym_wide (userId, gymId) WHERE branchId IS NULL<br>uq_user_gym_access_branch (userId, gymId, branchId) WHERE branchId IS NOT NULL | user_gym_accesses_pkey<br>user_gym_accesses_userId_gymId_branchId_key<br>user_gym_access_gym_wide_unique | Compare per migration phase |
| **CHECK Constraints** | role in GymRole | *None* | Compare per migration phase |

---

### Entity: `members` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 20 columns<br>(`id`, `gymId`, `organizationId`, `branchId`, `userId`, `memberCode`, `firstName`, `lastName`, `email`, `phone`, `dateOfBirth`, `gender`, `address`, `photoUrl`, `emergencyContactName`, `emergencyContactPhone`, `status`, `joinedAt`, `createdAt`, `updatedAt`) | Total: 20 columns<br>(`dateOfBirth`, `gender`, `status`, `joinedAt`, `createdAt`, `updatedAt`, `id`, `gymId`, `organizationId`, `branchId`, `userId`, `memberCode`, `firstName`, `lastName`, `email`, `phone`, `address`, `photoUrl`, `emergencyContactName`, `emergencyContactPhone`) | ✅ 100% Match |
| **Foreign Keys** | (gymId, organizationId) -> gyms(id, organizationId) ON DELETE RESTRICT<br>(branchId, gymId) -> branches(id, gymId) ON DELETE RESTRICT<br>(userId, organizationId) -> users(id, organizationId) ON DELETE SET NULL (userId) | userId -> users(id) ON DELETE SET NULL<br>gymId -> gyms(id) ON DELETE RESTRICT<br>gymId -> gyms(organizationId) ON DELETE RESTRICT<br>organizationId -> gyms(id) ON DELETE RESTRICT<br>organizationId -> gyms(organizationId) ON DELETE RESTRICT<br>branchId -> branches(gymId) ON DELETE RESTRICT<br>branchId -> branches(id) ON DELETE RESTRICT<br>gymId -> branches(gymId) ON DELETE RESTRICT<br>gymId -> branches(id) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | members_pkey (id)<br>members_id_gymId_key (id, gymId)<br>members_gymId_memberCode_key (gymId, memberCode)<br>members_userId_gymId_key (gymId, userId) | members_pkey<br>members_userId_key<br>members_gymId_memberCode_key<br>members_id_gymId_key | Compare per migration phase |
| **CHECK Constraints** | status in MemberStatus (ACTIVE, INACTIVE, SUSPENDED) | *None* | Compare per migration phase |

---

### Entity: `membership_plans` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 11 columns<br>(`id`, `gymId`, `name`, `description`, `durationDays`, `price`, `currency`, `maxFreezeDays`, `isActive`, `createdAt`, `updatedAt`) | Total: 12 columns<br>(`durationDays`, `price`, `maxFreezeDays`, `isActive`, `createdAt`, `updatedAt`, `id`, `gymId`, `organizationId`, `name`, `description`, `currency`) | 🔻 Extra in DB (to drop): `organizationId` |
| **Foreign Keys** | gymId -> gyms(id) ON DELETE RESTRICT | gymId -> gyms(id) ON DELETE RESTRICT<br>gymId -> gyms(organizationId) ON DELETE RESTRICT<br>organizationId -> gyms(id) ON DELETE RESTRICT<br>organizationId -> gyms(organizationId) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | membership_plans_pkey (id)<br>membership_plans_id_gymId_key (id, gymId) | membership_plans_pkey<br>membership_plans_id_gymId_key | Compare per migration phase |
| **CHECK Constraints** | durationDays > 0<br>price >= 0<br>currency IN (INR,USD,EUR,GBP)<br>maxFreezeDays >= 0 | chk_membership_plan_price: (price >= (0)::numeric)<br>chk_membership_plan_currency_valid: (currency = ANY (ARRAY['INR'::text, 'USD'::text, 'EUR'::text, 'GBP'::text])) | Compare per migration phase |

---

### Entity: `member_subscriptions` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 15 columns<br>(`id`, `gymId`, `branchId`, `memberId`, `planId`, `planNameSnapshot`, `priceAtPurchase`, `currency`, `durationDaysSnapshot`, `startDate`, `endDate`, `status`, `notes`, `createdAt`, `updatedAt`) | Total: 16 columns<br>(`priceAtPurchase`, `durationDaysSnapshot`, `startDate`, `endDate`, `status`, `createdAt`, `updatedAt`, `id`, `gymId`, `organizationId`, `branchId`, `memberId`, `planId`, `planNameSnapshot`, `currency`, `notes`) | 🔻 Extra in DB (to drop): `organizationId` |
| **Foreign Keys** | gymId -> gyms(id) ON DELETE RESTRICT<br>(branchId, gymId) -> branches(id, gymId) ON DELETE RESTRICT<br>(memberId, gymId) -> members(id, gymId) ON DELETE RESTRICT<br>(planId, gymId) -> membership_plans(id, gymId) ON DELETE RESTRICT | gymId -> gyms(id) ON DELETE RESTRICT<br>gymId -> gyms(organizationId) ON DELETE RESTRICT<br>organizationId -> gyms(id) ON DELETE RESTRICT<br>organizationId -> gyms(organizationId) ON DELETE RESTRICT<br>branchId -> branches(gymId) ON DELETE RESTRICT<br>branchId -> branches(id) ON DELETE RESTRICT<br>gymId -> branches(gymId) ON DELETE RESTRICT<br>gymId -> branches(id) ON DELETE RESTRICT<br>memberId -> members(gymId) ON DELETE RESTRICT<br>memberId -> members(id) ON DELETE RESTRICT<br>gymId -> members(gymId) ON DELETE RESTRICT<br>gymId -> members(id) ON DELETE RESTRICT<br>planId -> membership_plans(gymId) ON DELETE RESTRICT<br>planId -> membership_plans(id) ON DELETE RESTRICT<br>gymId -> membership_plans(gymId) ON DELETE RESTRICT<br>gymId -> membership_plans(id) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | member_subscriptions_pkey (id)<br>member_subscriptions_id_memberId_gymId_key (id, memberId, gymId) | member_subscriptions_pkey<br>member_subscriptions_id_gymId_key | Compare per migration phase |
| **CHECK Constraints** | endDate > startDate<br>priceAtPurchase >= 0<br>durationDaysSnapshot > 0<br>currency IN (INR,USD,EUR,GBP)<br>status in SubscriptionStatus (ACTIVE, CANCELLED, PENDING, PAUSED) | chk_member_subscription_price_snapshot: ("priceAtPurchase" >= (0)::numeric)<br>chk_member_subscription_currency_valid: (currency = ANY (ARRAY['INR'::text, 'USD'::text, 'EUR'::text, 'GBP'::text])) | Compare per migration phase |

---

### Entity: `subscription_freezes` (NEW TABLE — Not yet in DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 6 columns<br>(`id`, `subscriptionId`, `startDate`, `endDate`, `reason`, `createdAt`) | *Table does not exist* | ⚠️ New Table: create via migration |
| **Foreign Keys** | subscriptionId -> member_subscriptions(id) ON DELETE CASCADE | *None* | ⚠️ New FKs to create |
| **Unique Keys** | subscription_freezes_pkey (id)<br>EXCLUDE USING gist (subscriptionId WITH =, daterange(startDate, endDate) WITH &&) | *None* | ⚠️ New UKs to create |
| **CHECK Constraints** | endDate > startDate | *None* | ⚠️ New CHECKs to create |

---

### Entity: `trainers` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 17 columns<br>(`id`, `gymId`, `organizationId`, `userId`, `trainerCode`, `firstName`, `lastName`, `email`, `phone`, `dateOfBirth`, `gender`, `photoUrl`, `bio`, `status`, `hiredAt`, `createdAt`, `updatedAt`) | Total: 17 columns<br>(`dateOfBirth`, `gender`, `status`, `hiredAt`, `createdAt`, `updatedAt`, `phone`, `photoUrl`, `bio`, `id`, `gymId`, `organizationId`, `userId`, `trainerCode`, `firstName`, `lastName`, `email`) | ✅ 100% Match |
| **Foreign Keys** | (gymId, organizationId) -> gyms(id, organizationId) ON DELETE RESTRICT<br>(userId, organizationId) -> users(id, organizationId) ON DELETE SET NULL (userId) | userId -> users(id) ON DELETE SET NULL<br>gymId -> gyms(id) ON DELETE RESTRICT<br>gymId -> gyms(organizationId) ON DELETE RESTRICT<br>organizationId -> gyms(id) ON DELETE RESTRICT<br>organizationId -> gyms(organizationId) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | trainers_pkey (id)<br>trainers_id_gymId_key (id, gymId)<br>trainers_gymId_trainerCode_key (gymId, trainerCode)<br>trainers_userId_gymId_key (gymId, userId) | trainers_pkey<br>trainers_userId_key<br>trainers_gymId_trainerCode_key<br>trainers_id_gymId_key | Compare per migration phase |
| **CHECK Constraints** | status in TrainerStatus (ACTIVE, INACTIVE, SUSPENDED) | *None* | Compare per migration phase |

---

### Entity: `trainer_certifications` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 7 columns<br>(`id`, `trainerId`, `certificationName`, `issuingOrganization`, `issuedAt`, `expiresAt`, `createdAt`) | Total: 7 columns<br>(`issuedAt`, `expiresAt`, `createdAt`, `id`, `trainerId`, `certificationName`, `issuingOrganization`) | ✅ 100% Match |
| **Foreign Keys** | trainerId -> trainers(id) ON DELETE CASCADE | trainerId -> trainers(id) ON DELETE CASCADE | Compare per migration phase |
| **Unique Keys** | trainer_certifications_pkey (id)<br>uq_trainer_cert_renewal (trainerId, certificationName, issuedAt) | trainer_certifications_pkey<br>trainer_certifications_trainerId_certificationName_issuedAt_key | Compare per migration phase |
| **CHECK Constraints** | expiresAt IS NULL OR expiresAt > issuedAt | *None* | Compare per migration phase |

---

### Entity: `specialties` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 3 columns<br>(`id`, `name`, `createdAt`) | Total: 3 columns<br>(`createdAt`, `id`, `name`) | ✅ 100% Match |
| **Foreign Keys** | *None* | *None* | Compare per migration phase |
| **Unique Keys** | specialties_pkey (id)<br>specialties_name_key (name) | specialties_pkey<br>specialties_name_key | Compare per migration phase |
| **CHECK Constraints** | *None* | *None* | Compare per migration phase |

---

### Entity: `trainer_specialties` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 3 columns<br>(`id`, `trainerId`, `specialtyId`) | Total: 3 columns<br>(`id`, `trainerId`, `specialtyId`) | ✅ 100% Match |
| **Foreign Keys** | trainerId -> trainers(id) ON DELETE CASCADE<br>specialtyId -> specialties(id) ON DELETE RESTRICT | trainerId -> trainers(id) ON DELETE CASCADE<br>specialtyId -> specialties(id) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | trainer_specialties_pkey (id)<br>trainer_specialties_trainerId_specialtyId_key (trainerId, specialtyId) | trainer_specialties_pkey<br>trainer_specialties_trainerId_specialtyId_key | Compare per migration phase |
| **CHECK Constraints** | *None* | *None* | Compare per migration phase |

---

### Entity: `trainer_assignments` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 10 columns<br>(`id`, `gymId`, `trainerId`, `memberId`, `startDate`, `endDate`, `status`, `notes`, `createdAt`, `updatedAt`) | Total: 11 columns<br>(`startDate`, `endDate`, `status`, `assignedAt`, `createdAt`, `updatedAt`, `id`, `gymId`, `trainerId`, `memberId`, `notes`) | 🔻 Extra in DB (to drop): `assignedAt` |
| **Foreign Keys** | gymId -> gyms(id) ON DELETE RESTRICT<br>(trainerId, gymId) -> trainers(id, gymId) ON DELETE RESTRICT<br>(memberId, gymId) -> members(id, gymId) ON DELETE RESTRICT | gymId -> gyms(id) ON DELETE RESTRICT<br>trainerId -> trainers(gymId) ON DELETE RESTRICT<br>trainerId -> trainers(id) ON DELETE RESTRICT<br>gymId -> trainers(gymId) ON DELETE RESTRICT<br>gymId -> trainers(id) ON DELETE RESTRICT<br>memberId -> members(gymId) ON DELETE RESTRICT<br>memberId -> members(id) ON DELETE RESTRICT<br>gymId -> members(gymId) ON DELETE RESTRICT<br>gymId -> members(id) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | trainer_assignments_pkey (id)<br>uq_trainer_assignment_active (trainerId, memberId) WHERE status = ACTIVE | trainer_assignments_pkey | Compare per migration phase |
| **CHECK Constraints** | status in AssignmentStatus<br>endDate IS NULL OR endDate > startDate | *None* | Compare per migration phase |

---

### Entity: `attendance_records` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 11 columns<br>(`id`, `gymId`, `branchId`, `memberId`, `deviceId`, `method`, `checkInTime`, `checkOutTime`, `notes`, `createdAt`, `updatedAt`) | Total: 13 columns<br>(`method`, `checkInTime`, `checkOutTime`, `durationMinutes`, `createdAt`, `updatedAt`, `id`, `gymId`, `organizationId`, `branchId`, `memberId`, `deviceId`, `notes`) | 🔻 Extra in DB (to drop): `durationMinutes`, `organizationId` |
| **Foreign Keys** | gymId -> gyms(id) ON DELETE RESTRICT<br>(branchId, gymId) -> branches(id, gymId) ON DELETE RESTRICT<br>(memberId, gymId) -> members(id, gymId) ON DELETE RESTRICT<br>(deviceId, branchId) -> attendance_devices(id, branchId) ON DELETE SET NULL (deviceId) | gymId -> gyms(id) ON DELETE RESTRICT<br>gymId -> gyms(organizationId) ON DELETE RESTRICT<br>organizationId -> gyms(id) ON DELETE RESTRICT<br>organizationId -> gyms(organizationId) ON DELETE RESTRICT<br>branchId -> branches(gymId) ON DELETE RESTRICT<br>branchId -> branches(id) ON DELETE RESTRICT<br>gymId -> branches(gymId) ON DELETE RESTRICT<br>gymId -> branches(id) ON DELETE RESTRICT<br>memberId -> members(gymId) ON DELETE RESTRICT<br>memberId -> members(id) ON DELETE RESTRICT<br>gymId -> members(gymId) ON DELETE RESTRICT<br>gymId -> members(id) ON DELETE RESTRICT<br>deviceId -> attendance_devices(branchId) ON DELETE RESTRICT<br>deviceId -> attendance_devices(id) ON DELETE RESTRICT<br>branchId -> attendance_devices(branchId) ON DELETE RESTRICT<br>branchId -> attendance_devices(id) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | attendance_records_pkey (id)<br>attendance_one_open_checkin_per_member (memberId) WHERE checkOutTime IS NULL | attendance_records_pkey<br>attendance_one_open_checkin_per_member | Compare per migration phase |
| **CHECK Constraints** | checkOutTime IS NULL OR checkOutTime > checkInTime | chk_checkout_after_checkin: (("checkOutTime" IS NULL) OR ("checkOutTime" > "checkInTime")) | Compare per migration phase |

---

### Entity: `attendance_devices` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 14 columns<br>(`id`, `gymId`, `branchId`, `name`, `deviceType`, `identifier`, `apiEndpoint`, `webhookPath`, `webhookSecret`, `isActive`, `lastSeenAt`, `metadata`, `createdAt`, `updatedAt`) | Total: 13 columns<br>(`metadata`, `isActive`, `lastSeenAt`, `createdAt`, `updatedAt`, `id`, `gymId`, `branchId`, `name`, `deviceType`, `identifier`, `apiEndpoint`, `webhookPath`) | ⚠️ Missing in DB: `webhookSecret` |
| **Foreign Keys** | gymId -> gyms(id) ON DELETE RESTRICT<br>(branchId, gymId) -> branches(id, gymId) ON DELETE RESTRICT | gymId -> gyms(id) ON DELETE RESTRICT<br>branchId -> branches(gymId) ON DELETE RESTRICT<br>branchId -> branches(id) ON DELETE RESTRICT<br>gymId -> branches(gymId) ON DELETE RESTRICT<br>gymId -> branches(id) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | attendance_devices_pkey (id)<br>attendance_devices_id_branchId_key (id, branchId)<br>attendance_devices_gymId_identifier_key (gymId, identifier)<br>attendance_devices_webhookPath_key (webhookPath) | attendance_devices_pkey<br>attendance_devices_branchId_identifier_key<br>attendance_devices_id_branchId_key<br>attendance_devices_gymId_identifier_key | Compare per migration phase |
| **CHECK Constraints** | deviceType in AttendanceDeviceType | *None* | Compare per migration phase |

---

### Entity: `provider_connections` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 12 columns<br>(`id`, `gymId`, `branchId`, `providerType`, `status`, `encryptedConfig`, `projectRef`, `lastTestedAt`, `lastErrorAt`, `lastErrorMessage`, `createdAt`, `updatedAt`) | Total: 12 columns<br>(`providerType`, `status`, `lastTestedAt`, `lastErrorAt`, `createdAt`, `updatedAt`, `gymId`, `branchId`, `encryptedConfig`, `projectRef`, `lastErrorMessage`, `id`) | ✅ 100% Match |
| **Foreign Keys** | gymId -> gyms(id) ON DELETE RESTRICT<br>(branchId, gymId) -> branches(id, gymId) ON DELETE RESTRICT | gymId -> gyms(id) ON DELETE RESTRICT<br>branchId -> branches(gymId) ON DELETE RESTRICT<br>branchId -> branches(id) ON DELETE RESTRICT<br>gymId -> branches(gymId) ON DELETE RESTRICT<br>gymId -> branches(id) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | provider_connections_pkey (id)<br>uq_provider_connection (gymId, branchId, providerType) NULLS NOT DISTINCT | provider_connections_pkey<br>provider_connections_gymId_branchId_providerType_key<br>provider_connections_gym_level_unique<br>provider_connections_branch_level_unique | Compare per migration phase |
| **CHECK Constraints** | providerType in ProviderType<br>status in ConnectionStatus | *None* | Compare per migration phase |

---

### Entity: `invoices` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 21 columns<br>(`id`, `organizationId`, `gymId`, `invoiceNumber`, `formulaVersion`, `billingPeriodStart`, `billingPeriodEnd`, `baseSubscription`, `neonUsageCost`, `sanityUsageCost`, `maintenanceCost`, `markupRate`, `totalAmount`, `currency`, `status`, `dueDate`, `issuedAt`, `paidAt`, `notes`, `createdAt`, `updatedAt`) | Total: 20 columns<br>(`billingPeriodStart`, `billingPeriodEnd`, `baseSubscription`, `neonUsageCost`, `sanityUsageCost`, `maintenanceCost`, `markupRate`, `totalAmount`, `status`, `dueDate`, `issuedAt`, `paidAt`, `createdAt`, `updatedAt`, `notes`, `id`, `organizationId`, `gymId`, `invoiceNumber`, `currency`) | ⚠️ Missing in DB: `formulaVersion` |
| **Foreign Keys** | organizationId -> organizations(id) ON DELETE RESTRICT<br>(gymId, organizationId) -> gyms(id, organizationId) ON DELETE RESTRICT | organizationId -> organizations(id) ON DELETE RESTRICT<br>gymId -> gyms(id) ON DELETE RESTRICT<br>gymId -> gyms(organizationId) ON DELETE RESTRICT<br>organizationId -> gyms(id) ON DELETE RESTRICT<br>organizationId -> gyms(organizationId) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | invoices_pkey (id)<br>invoices_invoiceNumber_key (invoiceNumber)<br>invoices_id_currency_key (id, currency)<br>uq_invoice_billing_period (organizationId, gymId, billingPeriodStart, billingPeriodEnd) NULLS NOT DISTINCT | invoices_pkey<br>invoices_invoiceNumber_key | Compare per migration phase |
| **CHECK Constraints** | billingPeriodEnd > billingPeriodStart<br>formulaVersion in (V1)<br>chk_invoice_formula_reconciliation (Option B)<br>currency IN (INR,USD,EUR,GBP)<br>status in InvoiceStatus (DRAFT, PENDING, PAID, CANCELLED, PARTIALLY_PAID) | chk_invoice_amounts_non_negative: (("totalAmount" >= (0)::numeric) AND ("baseSubscription" >= (0)::numeric) AND ("neonUsageCost" >= (0)::numeric) AND ("sanityUsageCost" >= (0)::numeric) AND ("maintenanceCost" >= (0)::numeric))<br>chk_invoice_markup_rate: (("markupRate" >= (0)::numeric) AND ("markupRate" <= 1.0000))<br>chk_invoice_currency_valid: (currency = ANY (ARRAY['INR'::text, 'USD'::text, 'EUR'::text, 'GBP'::text]))<br>chk_invoice_total_reconciliation: ("totalAmount" = round((((("baseSubscription" + "neonUsageCost") + "sanityUsageCost") + "maintenanceCost") * ((1)::numeric + "markupRate")), 2)) | Compare per migration phase |

---

### Entity: `payment_transactions` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 12 columns<br>(`id`, `invoiceId`, `amount`, `refundedAmount`, `currency`, `gateway`, `gatewayRef`, `status`, `failureReason`, `paidAt`, `createdAt`, `updatedAt`) | Total: 11 columns<br>(`amount`, `status`, `paidAt`, `createdAt`, `updatedAt`, `id`, `invoiceId`, `currency`, `gateway`, `gatewayRef`, `failureReason`) | ⚠️ Missing in DB: `refundedAmount` |
| **Foreign Keys** | (invoiceId, currency) -> invoices(id, currency) ON DELETE RESTRICT | invoiceId -> invoices(id) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | payment_transactions_pkey (id)<br>payment_transactions_gateway_gatewayRef_key (gateway, gatewayRef) | payment_transactions_pkey<br>payment_transactions_gateway_gatewayRef_key | Compare per migration phase |
| **CHECK Constraints** | amount > 0<br>chk_pt_refund_state<br>status in PaymentStatus | chk_payment_transaction_positive: (amount > (0)::numeric)<br>chk_payment_transaction_currency_valid: (currency = ANY (ARRAY['INR'::text, 'USD'::text, 'EUR'::text, 'GBP'::text])) | Compare per migration phase |

---

### Entity: `member_invoices` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 16 columns<br>(`id`, `gymId`, `memberId`, `subscriptionId`, `invoiceNumber`, `subtotal`, `taxAmount`, `discountAmount`, `totalAmount`, `currency`, `dueDate`, `status`, `issuedAt`, `notes`, `createdAt`, `updatedAt`) | Total: 14 columns<br>(`amount`, `dueDate`, `status`, `issuedAt`, `createdAt`, `updatedAt`, `id`, `gymId`, `organizationId`, `memberId`, `subscriptionId`, `invoiceNumber`, `currency`, `notes`) | ⚠️ Missing in DB: `subtotal`, `taxAmount`, `discountAmount`, `totalAmount`<br>🔻 Extra in DB (to drop): `amount`, `organizationId` |
| **Foreign Keys** | gymId -> gyms(id) ON DELETE RESTRICT<br>(memberId, gymId) -> members(id, gymId) ON DELETE RESTRICT<br>(subscriptionId, memberId, gymId) -> member_subscriptions(id, memberId, gymId) ON DELETE RESTRICT | organizationId -> organizations(id) ON DELETE RESTRICT<br>gymId -> gyms(id) ON DELETE RESTRICT<br>gymId -> gyms(organizationId) ON DELETE RESTRICT<br>organizationId -> gyms(id) ON DELETE RESTRICT<br>organizationId -> gyms(organizationId) ON DELETE RESTRICT<br>memberId -> members(gymId) ON DELETE RESTRICT<br>memberId -> members(id) ON DELETE RESTRICT<br>gymId -> members(gymId) ON DELETE RESTRICT<br>gymId -> members(id) ON DELETE RESTRICT<br>subscriptionId -> member_subscriptions(gymId) ON DELETE RESTRICT<br>subscriptionId -> member_subscriptions(id) ON DELETE RESTRICT<br>gymId -> member_subscriptions(gymId) ON DELETE RESTRICT<br>gymId -> member_subscriptions(id) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | member_invoices_pkey (id)<br>member_invoices_gymId_invoiceNumber_key (gymId, invoiceNumber)<br>member_invoices_id_gymId_currency_key (id, gymId, currency) | member_invoices_pkey<br>member_invoices_gymId_invoiceNumber_key | Compare per migration phase |
| **CHECK Constraints** | subtotal >= 0<br>taxAmount >= 0<br>discountAmount >= 0<br>chk_member_invoice_financial_balance<br>currency IN (INR,USD,EUR,GBP)<br>status in MemberInvoiceStatus (PENDING, PAID, CANCELLED, PARTIALLY_PAID) | chk_member_invoice_positive: (amount >= (0)::numeric)<br>chk_member_invoice_currency_valid: (currency = ANY (ARRAY['INR'::text, 'USD'::text, 'EUR'::text, 'GBP'::text])) | Compare per migration phase |

---

### Entity: `member_payments` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 13 columns<br>(`id`, `memberInvoiceId`, `gymId`, `amount`, `refundedAmount`, `currency`, `gateway`, `gatewayRef`, `status`, `failureReason`, `paidAt`, `createdAt`, `updatedAt`) | Total: 11 columns<br>(`amount`, `status`, `paidAt`, `createdAt`, `updatedAt`, `id`, `memberInvoiceId`, `currency`, `gateway`, `gatewayRef`, `failureReason`) | ⚠️ Missing in DB: `gymId`, `refundedAmount` |
| **Foreign Keys** | (memberInvoiceId, gymId, currency) -> member_invoices(id, gymId, currency) ON DELETE RESTRICT | memberInvoiceId -> member_invoices(id) ON DELETE RESTRICT | Compare per migration phase |
| **Unique Keys** | member_payments_pkey (id)<br>member_payments_gymId_gateway_gatewayRef_key (gymId, gateway, gatewayRef) | member_payments_pkey<br>member_payments_gateway_gatewayRef_key | Compare per migration phase |
| **CHECK Constraints** | amount > 0<br>chk_mp_refund_state<br>status in MemberPaymentStatus | chk_member_payment_positive: (amount > (0)::numeric)<br>chk_member_payment_currency_valid: (currency = ANY (ARRAY['INR'::text, 'USD'::text, 'EUR'::text, 'GBP'::text])) | Compare per migration phase |

---

### Entity: `member_invoice_sequences` (NEW TABLE — Not yet in DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 4 columns<br>(`gymId`, `prefix`, `currentNumber`, `updatedAt`) | *Table does not exist* | ⚠️ New Table: create via migration |
| **Foreign Keys** | gymId -> gyms(id) ON DELETE CASCADE | *None* | ⚠️ New FKs to create |
| **Unique Keys** | member_invoice_sequences_pkey (gymId) | *None* | ⚠️ New UKs to create |
| **CHECK Constraints** | currentNumber >= 0 | *None* | ⚠️ New CHECKs to create |

---

### Entity: `audit_logs` (Exists in Live DB)

| Attribute Type | V2.3 Target ERD Specification | Live Database Catalog State | Drift Status / Action Needed |
|:---|:---|:---|:---|
| **Columns** | Total: 11 columns<br>(`id`, `organizationId`, `gymId`, `userId`, `action`, `resourceType`, `resourceId`, `details`, `ipAddress`, `userAgent`, `createdAt`) | Total: 11 columns<br>(`details`, `createdAt`, `id`, `organizationId`, `gymId`, `userId`, `action`, `resourceType`, `resourceId`, `ipAddress`, `userAgent`) | ✅ 100% Match |
| **Foreign Keys** | organizationId -> organizations(id) ON DELETE RESTRICT<br>(gymId, organizationId) -> gyms(id, organizationId) ON DELETE RESTRICT<br>userId -> users(id) ON DELETE RESTRICT | organizationId -> organizations(id) ON DELETE SET NULL<br>userId -> users(id) ON DELETE SET NULL<br>gymId -> gyms(id) ON DELETE SET NULL<br>gymId -> gyms(organizationId) ON DELETE SET NULL<br>organizationId -> gyms(id) ON DELETE SET NULL<br>organizationId -> gyms(organizationId) ON DELETE SET NULL | Compare per migration phase |
| **Unique Keys** | audit_logs_pkey (id) | audit_logs_pkey | Compare per migration phase |
| **CHECK Constraints** | chk_audit_log_hierarchy (gymId IS NULL OR organizationId IS NOT NULL) | *None* | Compare per migration phase |

---

