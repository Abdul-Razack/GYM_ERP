# GymERP Operations Runbook

Short step-by-step checklists for deploying, maintaining, and troubleshooting GymERP.

---

## 1. First Deploy

1. Complete Google OAuth setup by following `gym-erp/apps/web/GOOGLE_SETUP.md` (add `https://<your-web-domain>/api/auth/callback/google` in Google Cloud Console).
2. Provision production PostgreSQL with two roles:
   - `gym_app_user` (`NOSUPERUSER`, `NOBYPASSRLS`) for `DATABASE_URL`
   - `gym_admin_user` (`NOSUPERUSER`, `BYPASSRLS`) for `ADMIN_DATABASE_URL`
3. Create deployment `.env` files from `gym-erp/apps/api/.env.example` and `gym-erp/apps/web/.env.example`:
   - Generate secrets with `openssl rand -hex 32` for `AUTH_JWT_SECRET`, `AUTH_SECRET`, and `PROVIDER_ENCRYPTION_KEY`.
   - Set `NODE_ENV=production`, `AUTH_MODE=jwt`, `DEV_AUTH=false`, `FAKE_CONTENT_STORE=false`, `SWAGGER_ENABLED=false`.
   - Set `CORS_ORIGINS=https://<your-web-domain>` (no `*`), and set `TRUST_PROXY=1` (or your reverse-proxy CIDR/hop count).
   - Set Web `NEXT_PUBLIC_AUTH_MODE=google` and `NEXT_PUBLIC_API_URL` (`https://<your-web-domain>/api/v1` when proxied or `https://<your-api-domain>/api/v1`).
4. Apply DB migrations (see Section 2 if upgrading an existing database).
5. Build and start the stack using `infra/docker-compose.prod.example.yml` behind an HTTPS reverse proxy (Nginx/Caddy/ALB forwarding `X-Forwarded-For` and `X-Forwarded-Proto`).
6. Verify `GET /api/v1/health/live` returns `200` and `GET /api/v1/health/ready` returns `200` with `status: "ok"`.

---

## 2. Production DB Cutover (Human Operator Only)

Run these steps manually in a maintenance window against `gym_erp_central`.

1. **Take a full backup first:**
   ```bash
   pg_dump -Fc --no-owner --no-acl "$PROD_ADMIN_DATABASE_URL" -f "gym_erp_central_pre_cutover_$(date +%Y%m%d_%H%M%S).dump"
   ```
2. **Check already-applied migrations:**
   ```bash
   psql "$PROD_ADMIN_DATABASE_URL" -c "SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY started_at;"
   ```
3. **Verify runtime and admin roles exist:**
   ```bash
   psql "$PROD_ADMIN_DATABASE_URL" -c "SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname IN ('gym_app_user', 'gym_admin_user');"
   ```
   Expected: `gym_app_user` (`rolsuper = f`, `rolbypassrls = f`) and `gym_admin_user` (`rolsuper = f`, `rolbypassrls = t`).
4. **Apply pending migrations (10 through 14) in order:**
   Pending folders in `gym-erp/packages/database/prisma/migrations/`:
   - `20261125150000_v2_3_hardening_and_attendance_tenant_key`
   - `20261125173000_v2_3_utc_column_grants_and_invoice_sequence`
   - `20261125182000_v2_3_auth_lookup_by_id`
   - `20261125203000_v2_3_billing_guards_cancel_and_gst`
   - `20261125210000_v2_3_reconcile_invoice_total_update`
   ```bash
   cd gym-erp
   DATABASE_URL="$PROD_ADMIN_DATABASE_URL" pnpm --filter @gym-erp/database exec prisma migrate deploy
   ```
5. **Run post-cutover verification checks:**
   ```bash
   psql "$PROD_ADMIN_DATABASE_URL" \
     -c "SELECT count(*) AS migrations FROM _prisma_migrations WHERE finished_at IS NOT NULL;" \
     -c "SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname IN ('gym_app_user', 'gym_admin_user');" \
     -c "SELECT count(*) AS rls_tables FROM pg_tables WHERE schemaname = 'public' AND rowsecurity = true;" \
     -c "SELECT count(*) AS custom_triggers FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal;"
   ```
   Expected counts:
   - `migrations` = `14`
   - `gym_app_user`: `rolsuper = f`, `rolbypassrls = f`
   - `gym_admin_user`: `rolsuper = f`, `rolbypassrls = t`
   - `rls_tables` = `23`
   - `custom_triggers` = `23`
6. **Clean residual test data (if `gym_erp_central` has old test script rows):** follow Section 4.
7. **Rollback plan if cutover fails:** stop API traffic, restore the pre-cutover dump into a clean database with `pg_restore --clean --if-exists --no-owner --no-acl -d "$PROD_ADMIN_DATABASE_URL" gym_erp_central_pre_cutover_*.dump`, or apply the rollback SQL comments listed at the top of the failed `migration.sql`.

---

## 3. Staging Live Content Smoke Test

Never run this against production; `apps/api/scripts/live-content-smoke.mjs` refuses to run when `NODE_ENV=production`.

1. Ensure staging API is running and `SMOKE_GYM_ID` has an active Sanity connection configured in `/admin/providers`.
2. Export staging variables and run:
   ```bash
   cd gym-erp
   NODE_ENV=staging \
   SMOKE_API_URL="http://127.0.0.1:3001" \
   SMOKE_GYM_ID="<staging-gym-id>" \
   SMOKE_BEARER_TOKEN="<jwt-for-owner-or-trainer>" \
     node apps/api/scripts/live-content-smoke.mjs
   ```
   (In local `AUTH_MODE=dev` environments, you may pass `SMOKE_USER_ID` instead of `SMOKE_BEARER_TOKEN`.)
3. Confirm it creates, reads, and deletes one smoke exercise and exits `0` printing `PASS`.

---

## 4. Cleaning Test Data

Use `docs/sql/cleanup-production-test-data.sql` to remove leftover test organizations (`RLS Org Alpha/Beta`, `Audit Org A/B`, `Norm Org A/B`, `BatchA/B/C`, `Pay Org`, `Race Org`, `Apex Fitness Group`, `Titan Gyms Ltd`).

1. Take a `pg_dump` backup first.
2. Run as-is first (`psql "$TARGET_ADMIN_URL" -v ON_ERROR_STOP=1 -f docs/sql/cleanup-production-test-data.sql`). The script defaults to `ROLLBACK;` and prints matching organizations and deleted counts.
3. Inspect the printed `organizations` rows carefully to ensure no customer organization matches.
4. Copy to a temporary file, replace final `ROLLBACK;` with `COMMIT;`, execute once, and remove the temporary file.

---

## 5. Backup and Restore

1. **Backup (automated daily snapshot before changes):**
   ```bash
   pg_dump -Fc --no-owner --no-acl "$PROD_ADMIN_DATABASE_URL" -f "gym_erp_$(date +%Y%m%d_%H%M%S).dump"
   ```
2. **Restore verification (test regularly against staging, never prod):**
   ```bash
   pg_restore --clean --if-exists --no-owner --no-acl -d "$STAGING_ADMIN_DATABASE_URL" gym_erp_YYYYMMDD_HHMMSS.dump
   ```

---

## 6. Secret Rotation

1. **`AUTH_JWT_SECRET` (API & Web shared secret):**
   - Schedule a brief rotation window (tokens are short-lived, 15 min).
   - Update `AUTH_JWT_SECRET` in both `apps/api` and `apps/web` to the same new 64-hex string (`openssl rand -hex 32`) and restart both services together. Existing users re-mint tokens cleanly on next session refresh.
2. **`AUTH_SECRET` (Auth.js v5 session cookie encryption):**
   - Update `AUTH_SECRET` in `apps/web` (`openssl rand -hex 32`) and restart `apps/web` (invalidates existing cookies; users click "Continue with Google" again).
3. **`PROVIDER_ENCRYPTION_KEY` (AES-256-GCM for Sanity/Neon credentials):**
   - Stored ciphertexts use AAD `${gymId}:${providerType}` (`gymId:SANITY`, `gymId:NEON`).
   - Generate a new 64-hex key, run an admin script against a DB backup first that decrypts each row in `provider_connections` (`encryptedConfig`) using the old key + `${gymId}:${providerType}` AAD and re-encrypts with the new key inside a single transaction, then deploy the new `PROVIDER_ENCRYPTION_KEY` to `apps/api`.

---

## 7. Suspending and Reactivating a Gym

Suspension blocks tenant API access (`TenantGuard`) without deleting any records.

1. Open `/admin/gyms` as `SUPER_ADMIN` (or call `PATCH /api/v1/gyms/:gymId`).
2. Click **Suspend** on the target gym, review the warning that no data is deleted, and confirm (`status -> SUSPENDED`).
3. To restore access later, open `/admin/gyms` and click **Reactivate** (`status -> ACTIVE`).

---

## 8. Handling Provider Connection Errors

When a gym reports `"Content tools are not set up for your gym yet. Please contact support."`:

1. Check `GET /api/v1/health/ready` first to confirm database health and `PROVIDER_ENCRYPTION_KEY` readiness.
2. Check structured API logs (filter by `x-request-id` or `gymId`) for Sanity HTTP errors (`401`/`403`/`404`) or decryption failures.
3. Open `/admin/providers` as `SUPER_ADMIN` and inspect the gym's Sanity connection status without viewing or sharing tokens.
4. Click **Test connection**; if invalid, save updated project ID / dataset / API token (Write-capable dataset token) and re-test.

