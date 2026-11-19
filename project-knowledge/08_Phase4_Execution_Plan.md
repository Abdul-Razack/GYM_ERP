# 08 — Phase 4 Execution Plan
> Core Gym Application Features (Members, Attendance, Plans, Trainers, Workouts, Announcements)

---

## Phase Goal
Enable gym owners to run their complete daily gym operations:
- Add, update, and list members (Sanity)
- Record member attendance with timestamp and method (Sanity)
- Define membership plans (Sanity) and manage member subscriptions (Neon)
- Manage trainers, specializations, and bios (Sanity)
- Manage exercise library and assign workout plans (Sanity)
- Publish announcements and notices (Sanity)

---

## Strict Rules Enforced
1. **ID-Only Data Transfer**: All operations identified by IDs (`gymId`, `branchId`, `memberId`, `planId`).
2. **Mandatory Tenant Context**: Every endpoint runs with `TenantResolverGuard` enforcing `x-gym-id`.
3. **Storage Strategy**:
   - Primary data in Sanity (`member`, `trainer`, `membershipPlan`, `exercise`, `workoutPlan`, `announcement`, `attendanceRecord`).
   - Transactional subscriptions in Neon (`SubscriptionRecord`).
4. **Enterprise Type Safety**: Strict TypeScript, DTOs with validation.

---

## Deliverables
- [x] DTOs in `packages/shared`:
  - `CreateMemberDto`, `CreateTrainerDto`, `CreateMembershipPlanDto`, `CreateExerciseDto`, `CreateWorkoutPlanDto`, `CreateAnnouncementDto`
- [x] API Operations Modules in `apps/api/src/operations/`:
  - `MembersModule`: `POST /operations/members`, `GET /operations/members`
  - `AttendanceModule`: `POST /operations/attendance/check-in`, `GET /operations/attendance`
  - `PlansModule`: `POST /operations/plans`, `GET /operations/plans`, `POST /operations/subscriptions`
  - `TrainersModule`: `POST /operations/trainers`, `GET /operations/trainers`
  - `WorkoutsModule`: `POST /operations/exercises`, `POST /operations/workouts`, `GET /operations/exercises`
  - `AnnouncementsModule`: `POST /operations/announcements`, `GET /operations/announcements`
- [x] Frontend Portal in `apps/web/src/app/dashboard/`:
  - Navigation tabs for Members, Attendance, Plans, Trainers, Workouts, and Announcements.
  - Interactive forms and data tables.
- [x] Verification: Full monorepo type-check, build, and live API + PostgreSQL integration testing passed.
