import { test, expect } from '@playwright/test';
import { ChildProcessWithoutNullStreams, execFileSync, spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { AddressInfo, createServer } from 'node:net';
import path from 'node:path';
import {
  mintApiAccessToken,
  shouldRefreshApiToken,
} from '../src/lib/auth/api-token';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const API_DIR = path.join(REPO_ROOT, 'apps/api');
const WEB_DIR = path.join(REPO_ROOT, 'apps/web');
const DB_DIR = path.join(REPO_ROOT, 'packages/database');
const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';
const TEST_JWT_SECRET = 'playwright_jwt_secret_at_least_32_characters_long';

interface SeedIds {
  orgId: string;
  gym1Id: string;
  gym2Id: string;
  b1Id: string;
  b2Id: string;
  b3Id: string;
  ownerId: string;
  trainerId: string;
  superAdminId: string;
}

function runDbSeed(ts: number): SeedIds {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    (async () => {
      await prisma.$connect();
      const ts = ${ts};
      const org = await prisma.organization.create({
        data: { name: 'PW Fitness Group', slug: 'pw-org-' + ts, email: 'pw-org-' + ts + '@example.com' },
      });
      const superAdmin = await prisma.user.create({
        data: { name: 'PW Admin', email: 'pw-admin-' + ts + '@example.com', platformRole: 'SUPER_ADMIN', organizationId: null },
      });
      const owner = await prisma.user.create({
        data: { name: 'PW Maya Owner', email: 'pw-maya-' + ts + '@example.com', platformRole: 'USER', organizationId: org.id },
      });
      const trainer = await prisma.user.create({
        data: { name: 'PW Liam Coach', email: 'pw-liam-' + ts + '@example.com', platformRole: 'USER', organizationId: org.id },
      });
      const gym1 = await prisma.gym.create({
        data: { organizationId: org.id, name: 'PW North Club', slug: 'pw-north-' + ts, status: 'ACTIVE' },
      });
      const gym2 = await prisma.gym.create({
        data: { organizationId: org.id, name: 'PW South Studio', slug: 'pw-south-' + ts, status: 'ACTIVE' },
      });
      const b1 = await prisma.branch.create({ data: { gymId: gym1.id, name: 'Main Floor', slug: 'pw-main-' + ts } });
      const b2 = await prisma.branch.create({ data: { gymId: gym1.id, name: 'Rooftop Studio', slug: 'pw-roof-' + ts } });
      const b3 = await prisma.branch.create({ data: { gymId: gym2.id, name: 'West Wing', slug: 'pw-west-' + ts } });
      await prisma.memberInvoiceSequence.createMany({
        data: [
          { gymId: gym1.id, currentYear: 2026, lastNumber: 0 },
          { gymId: gym2.id, currentYear: 2026, lastNumber: 0 },
        ],
      });
      await prisma.userGymAccess.createMany({
        data: [
          { userId: owner.id, gymId: gym1.id, branchId: null, role: 'OWNER' },
          { userId: owner.id, gymId: gym2.id, branchId: null, role: 'MANAGER' },
          { userId: trainer.id, gymId: gym1.id, branchId: b1.id, role: 'TRAINER' },
        ],
      });
      console.log(JSON.stringify({
        orgId: org.id,
        gym1Id: gym1.id,
        gym2Id: gym2.id,
        b1Id: b1.id,
        b2Id: b2.id,
        b3Id: b3.id,
        ownerId: owner.id,
        trainerId: trainer.id,
        superAdminId: superAdmin.id,
      }));
      await prisma.$disconnect();
    })();
  `;
  const stdout = execFileSync('node', ['-e', script], {
    cwd: DB_DIR,
    env: { ...process.env, PW_ADMIN_URL: STAGING_ADMIN_URL },
    encoding: 'utf8',
  });
  return JSON.parse(stdout.trim()) as SeedIds;
}

function runDbCleanup(ids: Partial<SeedIds>): void {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    const ids = JSON.parse(process.env.PW_CLEANUP_IDS);
    (async () => {
      await prisma.$connect();
      const gymIds = [ids.gym1Id, ids.gym2Id].filter(Boolean);
      const userIds = [ids.superAdminId, ids.ownerId, ids.trainerId].filter(Boolean);
      if (gymIds.length > 0) {
        await prisma.userGymAccess.deleteMany({ where: { gymId: { in: gymIds } } });
        await prisma.branch.deleteMany({ where: { gymId: { in: gymIds } } });
        await prisma.memberInvoiceSequence.deleteMany({ where: { gymId: { in: gymIds } } });
        await prisma.gym.deleteMany({ where: { id: { in: gymIds } } });
      }
      if (userIds.length > 0) {
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
      if (ids.orgId) {
        await prisma.organization.deleteMany({ where: { id: ids.orgId } });
      }
      await prisma.$disconnect();
    })();
  `;
  execFileSync('node', ['-e', script], {
    cwd: DB_DIR,
    env: { ...process.env, PW_ADMIN_URL: STAGING_ADMIN_URL, PW_CLEANUP_IDS: JSON.stringify(ids) },
    stdio: 'pipe',
  });
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address() as AddressInfo;
      const port = addr.port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForHttp(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

async function startBuiltNextServer(options: {
  port: number;
  distDir: string;
  env: Record<string, string>;
}): Promise<ChildProcessWithoutNullStreams> {
  const nextEnv: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_DIST_DIR: options.distDir,
    ...options.env,
  };
  execFileSync('pnpm', ['exec', 'next', 'build'], {
    cwd: WEB_DIR,
    env: nextEnv,
    stdio: 'pipe',
  });
  const proc = spawn(
    'pnpm',
    ['exec', 'next', 'start', '-p', String(options.port), '-H', '127.0.0.1'],
    { cwd: WEB_DIR, env: nextEnv },
  );
  await waitForHttp(`http://127.0.0.1:${options.port}/login`);
  return proc;
}

function stopChild(child?: ChildProcessWithoutNullStreams): Promise<void> {
  if (!child || child.killed) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      resolve();
    }, 3000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      child.kill('SIGTERM');
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

test.describe('Step 2 Web Auth & Foundation E2E', () => {
  const ts = Date.now();
  let orgId = '';
  let gym1Id = '';
  let gym2Id = '';
  let b1Id = '';
  let b2Id = '';
  let b3Id = '';
  let ownerId = '';
  let trainerId = '';
  let superAdminId = '';

  test.beforeAll(async () => {
    const ids = runDbSeed(ts);
    orgId = ids.orgId;
    gym1Id = ids.gym1Id;
    gym2Id = ids.gym2Id;
    b1Id = ids.b1Id;
    b2Id = ids.b2Id;
    b3Id = ids.b3Id;
    ownerId = ids.ownerId;
    trainerId = ids.trainerId;
    superAdminId = ids.superAdminId;
  });

  test.afterAll(async () => {
    runDbCleanup({ orgId, gym1Id, gym2Id, ownerId, trainerId, superAdminId });
  });

  test('Dev mode: loads user list from /auth/dev-users, signs in, switches gym/branch, redirects non-admin on /admin, filters roles, and logs out cleanly', async ({
    page,
  }) => {
    const apiPort = await findFreePort();
    const webPort = await findFreePort();
    const devDistDir = `.next-pw-dev-${ts}`;
    let apiProc: ChildProcessWithoutNullStreams | undefined;
    let webProc: ChildProcessWithoutNullStreams | undefined;

    try {
      rmSync(path.join(WEB_DIR, devDistDir), { recursive: true, force: true });
      apiProc = spawn('node', ['dist/main.js'], {
        cwd: API_DIR,
        env: {
          ...process.env,
          NODE_ENV: 'test',
          PORT: String(apiPort),
          AUTH_MODE: 'dev',
          DEV_AUTH: 'true',
          DATABASE_URL: STAGING_RUNTIME_URL,
          ADMIN_DATABASE_URL: STAGING_ADMIN_URL,
          ALLOWED_ORIGINS: `http://127.0.0.1:${webPort}`,
        },
      });
      await waitForHttp(`http://127.0.0.1:${apiPort}/api/v1/health`);

      webProc = await startBuiltNextServer({
        port: webPort,
        distDir: devDistDir,
        env: {
          PORT: String(webPort),
          NEXT_PUBLIC_API_URL: `http://127.0.0.1:${webPort}/api/v1`,
          API_INTERNAL_URL: `http://127.0.0.1:${apiPort}`,
          NEXT_PUBLIC_AUTH_MODE: 'dev',
          NEXT_PUBLIC_DEV_AUTH: 'true',
          NEXT_PUBLIC_DEV_USERS: '',
        },
      });

      const consoleErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });

      const webBase = `http://127.0.0.1:${webPort}`;

      // 1. Unauthenticated /dashboard redirects to /login
      await page.goto(`${webBase}/dashboard`);
      await expect(page).toHaveURL(/\/login$/);

      // 2. /login loads user list from GET /api/v1/auth/dev-users (no hardcoded IDs, no raw IDs shown in option labels)
      const selectEl = page.locator('#dev-user-select');
      await expect(selectEl).toBeVisible();
      await expect(selectEl.locator('option', { hasText: 'PW Maya Owner' })).toBeAttached();
      const optionText = await selectEl.locator('option', { hasText: 'PW Maya Owner' }).textContent();
      expect(optionText).not.toContain(ownerId);

      // 3. Sign in as PW Maya Owner -> /auth/me 200 -> /dashboard
      await selectEl.selectOption(ownerId);
      const authMePromise = page.waitForResponse(
        (res) => res.url().includes('/api/v1/auth/me') && res.status() === 200,
      );
      await page.getByRole('button', { name: 'Continue to workspace' }).click();
      await authMePromise;
      await expect(page).toHaveURL(/\/dashboard$/);

      // 4. Verify gym & 10 owner nav items + absence of developer words/raw IDs
      await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
      const bodyText = await page.locator('body').innerText();
      expect(bodyText).toContain('PW North Club');
      expect(bodyText).not.toMatch(/\b(Neon|Sanity|Tenant|Provider)\b/i);
      expect(bodyText).not.toContain(gym1Id);
      expect(bodyText).not.toContain(ownerId);

      const navLinks = await page.locator('aside nav a').allTextContents();
      expect(navLinks).toEqual([
        'Dashboard',
        'Members',
        'Plans',
        'Subscriptions',
        'Check-in',
        'Attendance',
        'Trainers',
        'Assignments',
        'Exercises',
        'Workout plans',
        'Announcements',
        'Billing',
        'Branches',
        'Staff',
        'Settings',
      ]);

      // 5. Switch branch then switch gym -> persists across reload
      await page.locator('select[name="activeBranch"]').selectOption(b1Id);
      await expect
        .poll(() => page.evaluate(() => window.localStorage.getItem('gymerp_active_branch_id')))
        .toBe(b1Id);

      await page.locator('select[name="activeGym"]').selectOption(gym2Id);
      await expect(page.locator('header')).toContainText('PW South Studio');
      await expect(page.locator('header')).toContainText('Manager');
      await expect(page.locator(`select[name="activeBranch"] option[value="${b3Id}"]`)).toBeAttached();
      await expect
        .poll(() => page.evaluate(() => window.localStorage.getItem('gymerp_active_gym_id')))
        .toBe(gym2Id);

      await page.reload();
      await expect(page.locator('header')).toContainText('PW South Studio');

      // 6. Non-admin navigating to /admin redirects back to /dashboard
      await page.goto(`${webBase}/admin`);
      await expect(page).toHaveURL(/\/dashboard$/);

      // 7. Logout clears session & active gym and redirects to /login
      await page.getByRole('button', { name: 'Sign out' }).click();
      await page.locator('dialog[open]').getByRole('button', { name: 'Sign out' }).click();
      await expect(page).toHaveURL(/\/login$/);
      const storageAfterLogout = await page.evaluate(() => ({
        user: window.localStorage.getItem('gymerp_dev_user_id'),
        gym: window.localStorage.getItem('gymerp_active_gym_id'),
        branch: window.localStorage.getItem('gymerp_active_branch_id'),
      }));
      expect(storageAfterLogout).toEqual({ user: null, gym: null, branch: null });

      // 8. Sign in as PW Liam Coach (TRAINER, branch-scoped) -> hides Billing/Staff/Settings
      await page.locator('#dev-user-select').selectOption(trainerId);
      await page.getByRole('button', { name: 'Continue to workspace' }).click();
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.locator('select[name="activeBranch"]')).toBeDisabled();
      const trainerLinks = await page.locator('aside nav a').allTextContents();
      expect(trainerLinks).toEqual([
        'Dashboard',
        'Members',
        'Plans',
        'Subscriptions',
        'Check-in',
        'Attendance',
        'Trainers',
        'Assignments',
        'Exercises',
        'Workout plans',
        'Announcements',
        'Branches',
      ]);

      // 9. Logout and sign in as PW Alex Admin -> redirects to /admin & /dashboard redirects to /admin
      await page.getByRole('button', { name: 'Sign out' }).click();
      await page.locator('dialog[open]').getByRole('button', { name: 'Sign out' }).click();
      await expect(page).toHaveURL(/\/login$/);

      await page.locator('#dev-user-select').selectOption(superAdminId);
      await page.getByRole('button', { name: 'Continue to workspace' }).click();
      await expect(page).toHaveURL(/\/admin$/);
      await expect(page.getByRole('banner').getByText('Platform admin', { exact: true })).toBeVisible();
      const adminLinks = await page.locator('aside nav a').allTextContents();
      expect(adminLinks).toEqual(['Overview', 'Gyms', 'Organizations', 'SaaS Billing', 'Providers', 'Audit Logs']);

      await page.goto(`${webBase}/dashboard`);
      await expect(page).toHaveURL(/\/admin$/);

      expect(consoleErrors).toEqual([]);
      expect(b2Id).toBeTruthy();
    } finally {
      await stopChild(webProc);
      await stopChild(apiProc);
      rmSync(path.join(WEB_DIR, devDistDir), { recursive: true, force: true });
    }
  });

  test('Google/JWT mode: hides dev selector, shows Google sign-in & unknown-email error, sends Bearer token to AUTH_MODE=jwt API, refreshes near expiry, and redirects on 401', async ({
    page,
  }) => {
    const apiPort = await findFreePort();
    const webPort = await findFreePort();
    const googleDistDir = `.next-pw-google-${ts}`;
    let apiProc: ChildProcessWithoutNullStreams | undefined;
    let webProc: ChildProcessWithoutNullStreams | undefined;

    try {
      rmSync(path.join(WEB_DIR, googleDistDir), { recursive: true, force: true });
      apiProc = spawn('node', ['dist/main.js'], {
        cwd: API_DIR,
        env: {
          ...process.env,
          NODE_ENV: 'test',
          PORT: String(apiPort),
          AUTH_MODE: 'jwt',
          DEV_AUTH: 'false',
          AUTH_JWT_SECRET: TEST_JWT_SECRET,
          DATABASE_URL: STAGING_RUNTIME_URL,
          ADMIN_DATABASE_URL: STAGING_ADMIN_URL,
          ALLOWED_ORIGINS: `http://127.0.0.1:${webPort}`,
        },
      });
      await waitForHttp(`http://127.0.0.1:${apiPort}/api/v1/health`);

      webProc = await startBuiltNextServer({
        port: webPort,
        distDir: googleDistDir,
        env: {
          PORT: String(webPort),
          NEXT_PUBLIC_API_URL: `http://127.0.0.1:${webPort}/api/v1`,
          API_INTERNAL_URL: `http://127.0.0.1:${apiPort}`,
          NEXT_PUBLIC_AUTH_MODE: 'google',
          NEXT_PUBLIC_DEV_AUTH: 'false',
          AUTH_SECRET: 'playwright_nextauth_secret_32_characters_long',
          AUTH_GOOGLE_ID: 'dummy-google-client-id',
          AUTH_GOOGLE_SECRET: 'dummy-google-client-secret',
          AUTH_JWT_SECRET: TEST_JWT_SECRET,
        },
      });

      const webBase = `http://127.0.0.1:${webPort}`;

      // Check token mint & near-expiry helper
      const minted = await mintApiAccessToken(ownerId, TEST_JWT_SECRET);
      expect(minted.token.split('.')).toHaveLength(3);
      expect(shouldRefreshApiToken(Math.floor(Date.now() / 1000) + 60)).toBe(true);
      expect(shouldRefreshApiToken(Math.floor(Date.now() / 1000) + 600)).toBe(false);

      // 1. /login shows Continue with Google, hides dev selector
      await page.goto(`${webBase}/login`);
      await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
      await expect(page.locator('#dev-user-select')).toHaveCount(0);

      // 2. Unknown Google email error displays cleanly on /login
      await page.route('**/api/auth/session', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            expires: new Date(Date.now() + 600_000).toISOString(),
            error: 'No account found for this email. Ask your gym owner to add you.',
          }),
        });
      });
      await page.route('**/api/auth/signout', async (route) => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      });

      await page.goto(`${webBase}/login`);
      await expect(page.locator('main [role="alert"]')).toContainText(
        'No account found for this email. Ask your gym owner to add you.',
      );

      // 3. Valid minted HS256 token returned via Auth.js session calls live AUTH_MODE=jwt API with Authorization: Bearer (and NO x-user-id)
      await page.unroute('**/api/auth/session');
      let currentToken = minted.token;
      await page.route('**/api/auth/session', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            expires: new Date(Date.now() + 600_000).toISOString(),
            userId: ownerId,
            accessToken: currentToken,
            accessTokenExpiresAt: Math.floor(Date.now() / 1000) + 900,
          }),
        });
      });

      const observedAuthHeaders: Array<{ auth?: string; xUserId?: string }> = [];
      page.on('request', (req) => {
        if (req.url().includes('/api/v1/auth/me')) {
          observedAuthHeaders.push({
            auth: req.headers()['authorization'],
            xUserId: req.headers()['x-user-id'],
          });
        }
      });

      await page.goto(`${webBase}/login`);
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
      await expect(page.locator('header')).toContainText('PW North Club');
      expect(observedAuthHeaders.length).toBeGreaterThan(0);
      expect(observedAuthHeaders[0].auth).toBe(`Bearer ${currentToken}`);
      expect(observedAuthHeaders[0].xUserId).toBeUndefined();

      // 4. Verified SUPER_ADMIN Bearer token redirects to /admin
      const adminMinted = await mintApiAccessToken(superAdminId, TEST_JWT_SECRET);
      currentToken = adminMinted.token;
      await page.evaluate(() => window.localStorage.clear());
      await page.goto(`${webBase}/login`);
      await expect(page).toHaveURL(/\/admin$/);

      // 5. 401 API error signs out, clears active gym, and redirects to /login
      await page.route('**/api/v1/branches', async (route) => {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ statusCode: 401, message: 'Unauthorized' }),
        });
      });
      await page.unroute('**/api/auth/session');
      await page.route('**/api/auth/session', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            expires: new Date(Date.now() + 600_000).toISOString(),
            userId: ownerId,
            accessToken: minted.token,
            accessTokenExpiresAt: Math.floor(Date.now() / 1000) + 900,
          }),
        });
      });
      const unauthBranchesPromise = page.waitForResponse(
        (res) => res.url().includes('/api/v1/branches') && res.status() === 401,
      );
      await page.goto(`${webBase}/login`);
      await unauthBranchesPromise;
      await expect(page).toHaveURL(/\/login$/);
      await expect
        .poll(() => page.evaluate(() => window.localStorage.getItem('gymerp_active_gym_id')))
        .toBeNull();
    } finally {
      await stopChild(webProc);
      await stopChild(apiProc);
      rmSync(path.join(WEB_DIR, googleDistDir), { recursive: true, force: true });
    }
  });
});
