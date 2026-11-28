# GymERP Web Portal

Staff and member web portal built with Next.js App Router, Tailwind CSS, TanStack Query, and generated OpenAPI TypeScript types.

## Screens Built & Access

| Screen | Route | Allowed Roles |
| --- | --- | --- |
| Dashboard | `/dashboard` | `OWNER`, `MANAGER`, `FRONT_DESK`, `TRAINER`, `MEMBER` |
| Members | `/dashboard/members` | `OWNER` (all), `MANAGER` / `FRONT_DESK` (create/edit), `TRAINER` (read) |
| Plans | `/dashboard/plans` | `OWNER` (gym-wide all), `MANAGER` (gym-wide create/edit), `FRONT_DESK` / `TRAINER` (read) |
| Subscriptions | `/dashboard/subscriptions` | `OWNER` / `MANAGER` (all), `FRONT_DESK` (create/freeze), `TRAINER` (read) |
| Check-in | `/dashboard/check-in` | `OWNER`, `MANAGER`, `FRONT_DESK`, `TRAINER` |
| Attendance | `/dashboard/attendance` | `OWNER` / `MANAGER` (read/edit notes), `FRONT_DESK` / `TRAINER` (read) |
| Trainers | `/dashboard/trainers` | `OWNER` (gym-wide all), `MANAGER` (gym-wide create/edit), `FRONT_DESK` / `TRAINER` (read) |
| Assignments | `/dashboard/assignments` | `OWNER`, `MANAGER`, `FRONT_DESK` (create/end), `TRAINER` (read own) |
| Billing | `/dashboard/billing` | `OWNER`, `MANAGER` (all), `FRONT_DESK` (create/view) |
| Branches | `/dashboard/branches` | `OWNER` (gym-wide all), `MANAGER` (gym-wide create/edit), `FRONT_DESK` / `TRAINER` (read) |
| Staff | `/dashboard/staff` | `OWNER` (gym-wide create/edit/revoke), `MANAGER` (read) |
| Settings | `/dashboard/settings` | `OWNER` / `MANAGER` (gym-wide edit & activity log), `FRONT_DESK` / `TRAINER` (read profile) |

## End-to-End Tests

```bash
pnpm --filter @gym-erp/web test:e2e
```

