# 10 — Phase 6 Execution Plan
> Super Admin Dashboard & Platform Lifecycle Engine

---

## Phase Goal
Empower Super Admins with comprehensive control over the entire GYM SaaS ecosystem:
1. Real-time platform KPI dashboard (total revenue, markup earnings, active/suspended gyms, system-wide usage alerts).
2. Tenant lifecycle management: Inspect gyms, suspend accounts, reactivate, or perform controlled soft-deletion.
3. Strict enforcement of **Rule 7 (Suspension blocks access — never auto-deletes data)**:
   - When suspended, `TenantResolverGuard` blocks all tenant requests with 403 Forbidden.
   - Provider resources in Neon and Sanity remain completely intact.
   - Reactivation restores access instantaneously.
4. Provider connection oversight: Monitor Neon and Sanity health, connection statuses, and errors across all tenants.
5. Global billing and payment transaction auditing across all gyms.

---

## Strict Rules Enforced
1. **Rule 7 (Suspension Logic)**: Suspension blocks tenant API execution immediately; tenant data is NEVER deleted.
2. **Rule 14 (Super Admin Control)**: Full lifecycle control (view, suspend, reactivate, soft delete) over every gym.
3. **ID-Only Data Scoping**: All operations identified by IDs (`gymId`, `organizationId`, `userId`, `invoiceId`).
4. **RBAC Security (`AdminGuard`)**: Endpoints are restricted strictly to users with `UserRole.SUPER_ADMIN`.
5. **No Provider Secrets in Frontend**: Admin UI views connection health and status without exposing raw tokens.

---

## Deliverables

### 1. Shared Types & DTOs (`packages/shared`)
- `AdminPlatformOverview`: Global KPIs, stats, active alerts, and recent activities.
- `AdminGymDetail`: Comprehensive tenant breakdown (Gym, Org, Owner, Branches, Connections, Billing Summary).
- `UpdateGymStatusDto`: Payload to update status (`ACTIVE`, `SUSPENDED`, `DELETED`).

### 2. Admin Security Guard (`apps/api/src/common/admin.guard.ts`)
- Protects all `/admin` routes.
- Verifies requesting user has `UserRole.SUPER_ADMIN` in PostgreSQL.

### 3. TenantResolverGuard Hardening (`apps/api/src/common/tenant.guard.ts`)
- Enforces **Rule 7**: If gym status is `SUSPENDED`, reject tenant requests with `403 Forbidden: Gym account is SUSPENDED` (unless caller is a Super Admin).
- If gym status is `DELETED`, reject with `403 Forbidden: Gym account has been DELETED`.

### 4. Admin API Module (`apps/api/src/admin/`)
- `AdminService`:
  - `getOverview()`: Aggregates system metrics (gyms, branches, orgs, revenue, alerts, connections).
  - `getGyms()`: Returns full list of gyms with status, branch count, and owner info.
  - `getGymDetail(gymId)`: Returns deep drill-down for a tenant gym.
  - `updateGymStatus(gymId, dto)`: Transitions gym status (`ACTIVE` <-> `SUSPENDED` <-> `DELETED`).
  - `getAllInvoices()`: Returns system-wide invoices.
  - `getProviderHealth()`: Checks health of all Neon and Sanity connections.
- `AdminController`:
  - `GET /admin/overview`
  - `GET /admin/gyms`
  - `GET /admin/gyms/:gymId`
  - `PATCH /admin/gyms/:gymId/status`
  - `GET /admin/invoices`
  - `GET /admin/providers`

### 5. Super Admin Control Panel UI (`apps/web/src/app/admin/`)
- Interactive Next.js 15 dark-mode control panel.
- Live KPI cards: Active Gyms, Suspended Gyms, Total Revenue, Markup Revenue.
- Tabbed management interface:
  - **Gyms & Tenants**: Live table with status badges, Suspend / Reactivate action buttons.
  - **Revenue & Invoices**: Global invoice ledger showing collected revenue and markup.
  - **Infrastructure Health**: Neon and Sanity status across tenants.
  - **Global Alerts**: Multi-tenant threshold warnings (80%+, 90%+).

---

## Verification Criteria
- [x] `pnpm type-check` passes across all 5 packages (0 errors).
- [x] `pnpm build` succeeds with zero errors.
- [x] `AdminGuard` blocks unauthorized access (401 / 403).
- [x] Suspending a gym immediately causes `TenantResolverGuard` to return 403 Forbidden on tenant operations (Rule 7).
- [x] Reactivating the gym immediately restores tenant operations without data loss.
- [x] Global KPIs calculate accurate revenue and tenant counts from PostgreSQL.
- [x] Admin UI renders seamlessly with live API integration.
