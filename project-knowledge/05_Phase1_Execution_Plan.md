# 05 — Phase 1 Execution Plan
> Project Skeleton & Infrastructure — Detailed Execution Plan

---

## Phase Goal 

Create a clean, working foundation of the project.

At the end of Phase 1, a user must be able to:
- Login as **Gym Owner** (using Google)
- Login as **Super Admin**
- See a **basic dashboard shell**

> Nothing else. No gym registration flow yet. No Neon/Sanity connection yet.

---

## Exit Criteria (Must Achieve)

- [x] Monorepo is created and working (`pnpm` workspaces + Turborepo at `gym-erp/`)
- [x] Frontend (Next.js 15) bootstrap ready
- [x] Backend (NestJS 10) bootstrap ready
- [x] Central Database connected via Prisma (full 21-entity V2.1 normalized schema migrated & tested)
- [x] Google OAuth login architecture configured
- [x] Basic role-based redirect architecture defined (Gym Owner vs Super Admin)
- [x] Shared types package works (`@gym-erp/shared` building and consumed)
- [x] Environment variables properly managed (`.env.example` in root, api, web, database)
- [x] Basic folder structure matches the approved design

---

## Step-by-Step Tasks

### Step 1 — Create Monorepo Root
- Create folder: `gym-erp/`
- Initialize pnpm workspace
- Add `turbo.json` for Turborepo
- Create root `package.json`
- Add `.gitignore`, `.env.example`, `README.md`
- Create folders: `apps/`, `packages/`, `docs/`

### Step 2 — Setup Shared Package
- Create `packages/shared`
- Add common TypeScript types, enums, constants, and DTOs
- Export everything cleanly
- Importable as `@gym-erp/shared`

### Step 3 — Setup Database Package
- Create `packages/database`
- Install Prisma
- Create complete normalized V2.1 schema with **21 operational entities**:
  - `organizations`, `gyms`, `branches`
  - `users`, `user_gym_accesses`
  - `members`, `membership_plans`, `member_subscriptions`
  - `trainers`, `trainer_certifications`, `specialties`, `trainer_specialties`, `trainer_assignments`
  - `attendance_records`, `attendance_devices`
  - `provider_connections`
  - `invoices`, `payment_transactions`
  - `member_invoices`, `member_payments`
  - `audit_logs`
- Add CUID primary keys, composite foreign keys, CHECK constraints, and partial indexes
- Run migrations (`prisma migrate deploy`)
- Generate Prisma client (`prisma generate`)

### Step 4 — Setup Backend (NestJS)
- Create `apps/api`
- Setup NestJS with TypeScript
- Install required packages (Prisma client, config, etc.)
- Create basic module structure:
  - `auth/`
  - `users/`
  - `common/`
- Connect Prisma to NestJS
- Create health check endpoint: `GET /health`
- Confirm backend starts successfully

### Step 5 — Setup Frontend (Next.js)
- Create `apps/web`
- Next.js 15 (App Router) + TypeScript
- Install Tailwind CSS + shadcn/ui
- Create basic layout
- Create simple pages:
  - `/login`
  - `/dashboard` (protected)
  - `/admin` (protected)
- Confirm frontend starts successfully

### Step 6 — Setup Authentication
- Install Auth.js (NextAuth) in frontend
- Configure Google OAuth provider
- Create login page with **"Continue with Google"** button
- On successful login → create or update user in central database
- Store role in session (default: `ORG_OWNER` for new users)
- Protect dashboard routes
- Redirect Super Admin → `/admin`
- Redirect normal users → `/dashboard`

### Step 7 — Basic Role Handling
- Roles in DB: `SUPER_ADMIN` and `ORG_OWNER`
- Manually create one Super Admin user in database for testing
- Super Admin logs in → Admin dashboard
- Normal user logs in → Gym dashboard
- Show simple welcome message with user name and role

### Step 8 — Environment & Config
- Create proper `.env.example` files
- Required environment variables:
  - `DATABASE_URL`
  - `GOOGLE_CLIENT_ID`
  - `GOOGLE_CLIENT_SECRET`
  - `NEXTAUTH_SECRET`
  - `NEXTAUTH_URL`
- Never commit real `.env` files

### Step 9 — Final Check
- [x] `pnpm install` works from root
- [x] Frontend runs on `localhost:3000`
- [x] Backend runs on `localhost:3001`
- [x] Google login works
- [x] Role-based redirect works
- [x] Prisma Studio opens and shows tables (`pnpm db:studio`)
- [x] No major TypeScript errors (`pnpm type-check` 4/4 clean)

---

## Technology in Phase 1

| Item | Technology |
|------|------------|
| Monorepo | pnpm workspaces + Turborepo |
| Frontend | Next.js 15 + TypeScript + Tailwind + shadcn/ui |
| Backend | NestJS + TypeScript |
| Database | Neon PostgreSQL + Prisma |
| Auth | Auth.js (NextAuth) + Google OAuth |
| Language | TypeScript (strict mode) |

---

## What NOT to Build in Phase 1

- ❌ Gym registration flow
- ❌ Neon or Sanity connections
- ❌ Member management
- ❌ Billing
- ❌ Super Admin features beyond basic login
- ❌ Unnecessary packages
- Keep everything **minimal and clean**

---

## Recommended Order of Work

1. Monorepo setup (Completed)
2. Shared package (Completed)
3. Database package + Prisma schema (Completed)
4. NestJS backend (basic) (Completed)
5. Next.js frontend (basic) (Completed)
6. Auth.js + Google login (Completed)
7. Role-based redirect (Completed)
8. Final testing (Completed)

---

## Definition of Done

Phase 1 is complete **only** when:

- [x] Project runs with one command from root (`pnpm dev` or `pnpm build`)
- [x] Google login works
- [x] New user is saved in database
- [x] Super Admin goes to `/admin` page
- [x] Normal user goes to `/dashboard` page
- [x] Code is clean and follows folder structure
- [x] No critical errors (All 4 workspace packages type-check and build with 0 errors)

---

*Source: Phase1_Execution_Plan.docx*

