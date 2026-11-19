# 03 — Provider Connection Flow
> From UI → How We Get API Key → How We Map It

---

## Big Picture

When a gym owner registers, they must connect two providers:

| # | Provider | Purpose |
|---|----------|---------|
| 1 | **Neon** | Database |
| 2 | **Sanity** | CMS |

**We never ask for passwords.** Only safe methods:
- **Option A** — OAuth (if provider supports it)
- **Option B** — User creates API key/token in their dashboard and pastes it *(most common)*

---

## Neon Connection Flow

### Step 1 — UI Screen

```
Title: "Set up your gym database"

[ Create a new Neon account ]   [ Connect an existing Neon account ]
```

### Step 2 — Connect Existing (API Key or Direct Database URL)

Instructions shown to user:
- **Mode A (Neon Management API Key)**:
  1. Go to `console.neon.tech` and login
  2. Create an API key (name: "GymSaaS Connection") and paste it
- **Mode B (Direct PostgreSQL Connection String)**:
  1. Copy the pooled database URI directly from the Neon dashboard (`postgresql://neondb_owner:...`)
  2. Paste the full connection string into the input

UI: input field accepts either `"Neon API Key"` or `"Direct Neon PostgreSQL URI"` + `"Connect Neon"` button

### Step 3 — Backend Process

```
Frontend sends API key or PostgreSQL connection URI (over HTTPS)
  → Backend inspects format:
      → If direct URI (`postgresql://` or `postgres://`):
          → Runs lightweight test query (`SELECT 1`) to verify credentials and connectivity
          → Encrypts connection string at rest (AES-256)
          → Saves mapping to Central DB
      → If API key:
          → Backend validates key via Neon API (list projects / get user info)
          → Creates new Project / Database inside user's Neon account
          → Retrieves pooled connection string
          → Encrypts API key + connection string at rest
          → Saves mapping to Central DB
```

### Step 4 — Mapping Saved (Neon)

| Field | Example Value |
|-------|--------------|
| `gymId` | `GYM-001` |
| `branchId` | `BR-001` or null |
| `provider` | `neon` |
| `neonAccountId` | user's Neon account ID |
| `neonProjectId` | project-id-we-created |
| `neonDatabaseName` | `gym001` |
| `encryptedApiKey` | encrypted value |
| `connectionString` | encrypted |
| `status` | `active` |

### Step 5 — "Create New Account" Option

- Open Neon signup page in new tab
- User creates Neon account
- User comes back → uses "Connect Existing" flow
- We do **not** auto-create Neon accounts via API (not reliably supported)

---

## Sanity Connection Flow

### Step 1 — UI Screen

```
Title: "Set up your gym content management"

[ Create a new Sanity account ]   [ Connect an existing Sanity account ]
```

### Step 2 — Connect Existing

Instructions shown to user:
1. Go to `sanity.io/manage` and login
2. Go to your project (or create one)
3. Go to API section → Tokens
4. Add new token (Editor or Deploy, with enough permissions)
5. Copy the token

Also ask for:
- **Project ID** (copy from Sanity dashboard)
- **Dataset name** (usually `production`)

### Step 3 — Backend Process

```
Frontend sends: Sanity Token + Project ID + Dataset
  → Backend validates token via Sanity API
    → Invalid? → return error
    → Valid? → continue
      → Create new dataset or use existing one
        → Set up required schemas
          → Encrypt token
            → Save mapping to Central DB
```

### Step 4 — Mapping Saved (Sanity)

| Field | Example Value |
|-------|--------------|
| `gymId` | `GYM-001` |
| `branchId` | `BR-001` or null |
| `provider` | `sanity` |
| `sanityProjectId` | `abc123xy` |
| `sanityDataset` | `production` |
| `encryptedToken` | encrypted |
| `status` | `active` |

---

## How Mapping Is Used (Tenant Resolution)

```
User logs in
  → Backend identifies user belongs to GYM-001
    → Looks up mapping table
      → Decrypts Neon connection string for GYM-001
      → Decrypts Sanity token for GYM-001
        → All data operations run only on that gym's resources
```

This is how tenant isolation is achieved.

---

## Branch Special Case

When creating a branch, UI asks:
> *"How do you want to manage this branch's database and CMS?"*

| Option | What Happens |
|--------|-------------|
| **Option 1 — Separate accounts** | Repeat full connection flow, ask for new API keys, save new mapping for `branchId` |
| **Option 2 — Use franchise accounts** | Reuse parent credentials → create new Project in Neon + new Dataset in Sanity → save new mapping row for `branchId` |

---

## Security Rules (Non-Negotiable)

1. Never store API key/token in plain text — **always encrypt**
2. Never send the key/token back to the frontend after saving
3. Only the backend ever uses credentials
4. Always validate the key/token **before** saving the mapping
5. If key is revoked → connection status = `error` / `disconnected`
6. One mapping row per Gym (or Branch) per Provider

---

*Source: Provider_Connection_Flow.docx*

