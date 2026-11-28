# GymERP Database Migration Notes

## 1. Partial Unique Index — Open Check-In Guard

Prisma does not support partial (filtered) unique indexes via schema DSL.
**Add this index manually** in the SQL migration file after `prisma migrate dev --create-only`:

```sql
-- Prevent a member from having more than one open (un-checked-out) attendance
-- record per branch at a time.
CREATE UNIQUE INDEX attendance_records_open_checkin_unique
  ON attendance_records (member_id, branch_id)
  WHERE check_out_time IS NULL;
```

## 2. CHECK Constraint — Checkout After Check-In

Also add this CHECK constraint in the same migration:

```sql
ALTER TABLE attendance_records
  ADD CONSTRAINT chk_checkout_after_checkin
  CHECK (check_out_time IS NULL OR check_out_time > check_in_time);
```

## 3. Composite FK Enforcement Strategy

Prisma enforces referential integrity via single-column FKs only.
To guarantee cross-column tenant consistency (e.g. a `Member` row's `gymId`
always belongs to the same `Organization` as the `Member`), parent tables
expose **composite unique constraints** that child tables can reference:

| Parent table | Composite unique exposed        | Used by                          |
|--------------|---------------------------------|----------------------------------|
| `gyms`       | `(id, organizationId)`          | `members`, `member_subscriptions`, `trainers`, `attendance_records` |
| `branches`   | `(id, gymId)`                   | `members`, `attendance_records`, `attendance_devices` |

> **Note**: Prisma `@relation` syntax does not natively support composite FK
> references. The constraints above are documented here for manual enforcement
> via raw SQL migrations or PostgreSQL RLS policies. The application layer
> MUST always pass both `gymId` / `organizationId` when inserting child rows
> and validate consistency in service-layer code.

## 4. Row-Level Security (RLS) — Recommended Next Step

For strict multi-tenant isolation at the database layer, enable RLS on
the following tables and create policies based on `gym_id` / `organization_id`:

- `members`
- `member_subscriptions`
- `membership_plans`
- `trainers`
- `trainer_assignments`
- `attendance_records`
- `member_invoices`
- `member_payments`
- `provider_connections`

Example policy (adapt per table):

```sql
ALTER TABLE members ENABLE ROW LEVEL SECURITY;

CREATE POLICY members_gym_isolation ON members
  USING (gym_id = current_setting('app.current_gym_id')::text);
```

Set `app.current_gym_id` at the start of each database session in the NestJS
service layer (e.g. via a Prisma middleware or a custom transaction wrapper).

## 5. Financial Fields

All monetary amounts use `NUMERIC(12, 2)` (mapped via `Decimal @db.Decimal(12, 2)`
in Prisma). **Never use `Float`/`DOUBLE PRECISION`** for financial data — floating-
point rounding errors will cause cents-level discrepancies in invoices.

The `markupRate` field on `Invoice` uses `NUMERIC(5, 4)` to store up to 4 decimal
places (e.g. `0.1500` = 15%).

## 6. Sensitive Data Encryption

`ProviderConnection.encryptedConfig` stores a JSON blob with Neon/Sanity
credentials. **Encrypt with AES-256-GCM before inserting** and decrypt in the
application layer. Never store raw API keys or connection strings in plaintext.

Similarly, `AttendanceDevice.metadata` may contain device credentials —
encrypt any sensitive sub-fields before storage.
