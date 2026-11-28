# 09 — Phase 5 Execution Plan
> Usage Monitoring & Billing Engine (Neon/Sanity Metrics, Markup, Invoicing, Payment Reconciliation)

---

## Phase Goal
Turn the GYM SaaS into an automated revenue-generating engine:
1. Periodically collect usage statistics for each tenant from Neon & Sanity provider APIs.
2. Monitor usage against thresholds (70%, 80%, 90%, 100%) and trigger warnings/alerts.
3. Calculate monthly costs applying configurable platform markups (e.g. 20% standard markup).
4. Separate base subscription, infrastructure pass-through (Neon + Sanity), and maintenance charges.
5. Generate verifiable monthly invoices (`invoices` for SaaS platform; `member_invoices` for gym members).
6. Reconcile payment transactions via payment gateways (`payment_transactions` & `member_payments`).

---

## Strict Rules Enforced
1. **ID-Only Data Scoping**: All usage and billing operations scoped by `organizationId`, `gymId`, and optional `branchId`.
2. **No Hardcoded Values**: Thresholds and markup percentages must be configurable per tenant / global tier.
3. **No Secrets in Frontend**: Provider metric tokens and gateway secret keys remain encrypted in the backend.
4. **Relational Transaction Safety**: All financial and billing entities stored strictly in PostgreSQL (`Invoice`, `PaymentTransaction`, `MemberInvoice`, `MemberPayment`).
5. **Billing Domain Separation**: SaaS platform invoices (gym pays SaaS owner) and member invoices (member pays gym) never share tables or foreign keys.
6. **Immutable Financial Calculation**: Invoice totals reconciled via DB constraint: `totalAmount = ROUND((base + usage) * (1 + markupRate), 2)`.

---

## Deliverables

### 1. Shared Types & DTOs (`packages/shared`)
- Metric telemetry types: `TenantUsageMetrics`, `NeonUsageMetrics`, `SanityUsageMetrics`
- Threshold alert types: `UsageAlertStatus`, `ThresholdLevel` (70%, 80%, 90%, 100%)
- Billing DTOs: `InvoiceDto`, `PaymentTransactionDto`, `MemberInvoiceDto`, `MemberPaymentDto`

### 2. Usage Monitoring Module (`apps/api/src/billing/`)
- `UsageCollectorService`: Queries Neon & Sanity usage endpoints (or falls back to tenant activity calculation if sandbox credentials).
- `ThresholdService`: Checks collected metrics against configured thresholds, logging alerts when tenants cross 70%, 80%, 90%, and 100%.

### 3. Billing Engine (`apps/api/src/billing/`)
- `BillingService`:
  - `computeMonthlyInvoice(gymId, month, year)`: Gathers base fee, infrastructure costs + markup, and maintenance fees into an `Invoice`.
  - `getInvoices(gymId)`: Retrieves billing history for a tenant.
  - `recordPayment(gymId, invoiceId, paymentDto)`: Reconciles payments and updates invoice status to `PAID`.
- `BillingController`:
  - `GET /billing/usage`: Real-time usage and quota metrics for active gym.
  - `GET /billing/invoices`: Monthly invoices list.
  - `POST /billing/invoices/generate`: Generates invoice for specified month.
  - `POST /billing/payments`: Records payment transaction.

### 4. Frontend Billing & Telemetry UI (`apps/web/src/app/dashboard/`)
- Real-time resource usage gauges (Neon storage/compute, Sanity documents/bandwidth).
- Threshold alert badges (Warning at 80%, Critical at 90%+).
- Invoices & Cost Breakdown table (Base subscription, Neon cost + markup, Sanity cost + markup, Maintenance).
- Simulated Payment action (Pay invoice via Razorpay/Stripe mock webhook).

---

## Verification Criteria
- [x] `pnpm type-check` passes across packages (0 errors).
- [x] `pnpm build` succeeds with zero errors.
- [x] Live API returns usage telemetry with `-H "x-gym-id: gym_ironpulse_main"`.
- [x] Invoices generate accurately with markup and store in PostgreSQL (`invoices`).
- [x] Payment transactions record in PostgreSQL (`payment_transactions`) and update invoice status to `PAID`.
