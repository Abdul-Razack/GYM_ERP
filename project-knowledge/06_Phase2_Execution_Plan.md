# 06 — Phase 2 Execution Plan
> Multi-Tenant Core & Provider Connections

---

## Phase Goal
Enable a gym owner to register end-to-end and automatically provision their own **Neon** (database) and **Sanity** (CMS) resources, with strict tenant isolation and AES-256 encrypted credential storage.

---

## Exit Criteria
- [x] Central DB `provider_connections` table created and migrated
- [x] AES-256-GCM encryption service protects all API keys and tokens at rest
- [x] Neon integration service validates API keys, creates dedicated projects, and fetches connection strings
- [x] Sanity integration service validates API tokens, tests/provisions datasets
- [x] Resilient provisioning engine coordinates provisioning with retry and timeout recovery
- [x] Tenant Resolver middleware/guard verifies tenant permissions on requests
- [x] Frontend Onboarding Wizard (`/onboarding`) guides users through registration, Neon, and Sanity setup
- [x] Gym status remains `PENDING` until both Neon and Sanity pass connection and tenant checks
- [x] Zero TypeScript errors, monorepo compiles and builds cleanly

---

## Step-by-Step Implementation
1. **Database Expansion**: Add `ProviderConnection` model and relations to `schema.prisma`.
2. **Shared Types**: Add Phase 2 DTOs (`RegisterGymDto`, `ConnectNeonDto`, `ConnectSanityDto`, `TenantContext`).
3. **Encryption Service**: Implement AES-256-GCM encryption/decryption in API.
4. **Neon Integration**: Neon API client for project creation and connection extraction.
5. **Sanity Integration**: Sanity API client for token validation and dataset verification.
6. **Provisioning Engine**: Coordinated provisioning flow that enforces Rule 6 (activation only on success).
7. **Tenant Resolver**: NestJS Guard + Decorator to scope and isolate every request by tenant IDs.
8. **Frontend Onboarding**: Multi-step wizard UI in Next.js 15 for gym registration and provider connection.
9. **Verification**: Full compile, type-check, and runtime verification.
