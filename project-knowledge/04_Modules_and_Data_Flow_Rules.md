# APPLICATION MODULES + DATA FLOW RULES
> No Hardcoding • No Redundancy • Clean Structure

---

## 1. Complete List of Modules (20 Total)

### A. Platform Level Modules (Our SaaS)
| # | Module | Purpose |
|---|--------|---------|
| 1 | Authentication Module | Login, Register, Google OAuth, Session |
| 2 | Organization Module | Create & manage organizations |
| 3 | Gym Module | Create & manage gyms |
| 4 | Branch Module | Create & manage branches |
| 5 | User & Access Module | Roles, permissions, user-gym mapping |
| 6 | Provider Connection Module | Neon + Sanity connect, API key handling |
| 7 | Provisioning Module | Auto create projects, databases, datasets |
| 8 | Usage Monitoring Module | Track Neon & Sanity usage |
| 9 | Billing Module | Invoices, payments, markup, maintenance |
| 10 | Super Admin Module | Full control panel, suspend, activate |
| 11 | Audit Log Module | Track all important actions |

### B. Gym Operation Modules (For Gym Owners)
| # | Module | Purpose |
|---|--------|---------|
| 12 | Member Module | Add, edit, view members |
| 13 | Membership Plan Module | Create plans, pricing, duration |
| 14 | Subscription Module | Member subscriptions, renewals |
| 15 | Attendance Module | Check-in, check-out, reports |
| 16 | Trainer Module | Manage trainers |
| 17 | Workout Plan Module | Create and assign workout plans |
| 18 | Exercise Library Module | Exercise database |
| 19 | Announcement Module | Notices, banners, offers |
| 20 | Media Module | Images, files, assets |

---

## 2. Strict ID-Based Data Transfer Rules (Mandatory — No Exceptions)

### Rule 1: Everything Identified Only by ID
- Never pass name, email, or any text to identify a gym/branch/member
- Always pass UUID (id) only
- ✅ `gymId = "a3f1..."` → ❌ Never `gymName = "Power Fitness"`

### Rule 2: No Hardcoding
- No hardcoded gym IDs, branch IDs, or project IDs anywhere in code
- All IDs must come from database or authenticated user context
- No magic strings or magic numbers

### Rule 3: Data Transfer Between Modules — IDs + Required Clean Data Only
| ✅ Good | ❌ Bad |
|--------|--------|
| Attendance → Member: pass only `memberId` | Passing full member object when only `memberId` needed |
| Billing → Gym: pass only `gymId` | Passing gym name instead of `gymId` |
| Provisioning → Neon: pass only `gymId + branchId` | Hardcoding project IDs in code |

### Rule 4: Tenant Context is Mandatory
Every internal function that reads or writes gym data **must** receive:
- `organizationId`
- `gymId`
- `branchId` *(if branch-level feature)*

> If any required ID is missing → **reject the operation**

---

## 3. Data Flow Examples

### Example 1: Member Check-in
```
Frontend sends: memberId + gymId + branchId
  → TenantResolver verifies user has access to gymId
    → Attendance Module receives: memberId, gymId, branchId
      → Neon PostgreSQL validates composite FKs:
          - Member belongs to Gym (memberId, gymId)
          - Branch belongs to Gym (branchId, gymId)
          - Single open check-in constraint enforced (no concurrent double check-in)
      → AttendanceRecord saved in Neon PostgreSQL (all relations ID-only)
```

### Example 2: Create New Branch
```
Frontend sends: gymId + branch name + address
  → Backend verifies user is owner of gymId
    → Branch Module creates record → returns new branchId
      → If "separate accounts" selected:
          → Provider Connection Module called with gymId + new branchId
            → Mapping saved using IDs only
```

### Example 3: Generate Invoice
```
Billing Module receives: gymId only
  → Fetches usage by gymId
    → Fetches provider cost by gymId
      → Creates invoice linked by gymId + organizationId
        (No names or extra data stored in invoice table)
```

---

## 4. Clean Data Transfer Standards

- Use **DTOs (Data Transfer Objects)** between modules
- DTOs contain only required fields + IDs
- Never pass full database entities between modules
- Never pass encrypted credentials to any module except Provider Module
- Services accept IDs → return clean response objects
- Keep functions small and focused on one job

### Standard Function Signature Style
```typescript
createAttendance(gymId, branchId, memberId, checkInTime)
getMember(gymId, memberId)
generateInvoice(gymId, month)
connectNeon(gymId, branchId, apiKey)
// Always start with the IDs
```

---

## 5. Module Communication Map

| From Module | To Module | What is Passed |
|-------------|-----------|----------------|
| Attendance | Member | `memberId + gymId` |
| Subscription | Member + Plan | `memberId + planId + gymId` |
| Billing | Usage + Gym | `gymId` only |
| Provisioning | Provider Connection | `gymId + branchId` |
| Super Admin | Gym | `gymId + action` |
| Any Module | Audit Log | `userId + gymId + action` |

---

## 6. Summary Rules for Code Agent

1. System has **20 clear modules** (listed above)
2. All data transfer between modules must use **IDs only**
3. **No hardcoding** of any ID or name
4. No passing full objects when only ID is needed
5. Every gym-related function must receive `gymId` (and `branchId` if needed)
6. **TenantResolver must run before any gym data access**
7. Keep data transfer neat, small, and clean
8. Use **DTOs** for input and output between modules

---

*Source: Modules_and_Data_Flow_Rules.docx*

