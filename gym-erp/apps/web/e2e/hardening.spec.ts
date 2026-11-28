import { test, expect } from '@playwright/test';
import { ChildProcessWithoutNullStreams, execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { AddressInfo, createServer } from 'node:net';
import path from 'node:path';
import { mintApiAccessToken } from '../src/lib/auth/api-token';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const API_DIR = path.join(REPO_ROOT, 'apps/api');
const WEB_DIR = path.join(REPO_ROOT, 'apps/web');
const DB_DIR = path.join(REPO_ROOT, 'packages/database');
const WEB_TSCONFIG_PATH = path.join(WEB_DIR, 'tsconfig.json');

const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';
const TEST_JWT_SECRET = 'playwright_hardening_jwt_secret_at_least_32_chars';

interface SeedIds {
  orgId: string;
  gymId: string;
  branchId: string;
  ownerId: string;
  memberId: string;
  invoiceNumber: string;
}

function runDbSeed(ts: number): SeedIds {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    (async () => {
      await prisma.$connect();
      const ts = ${ts};
      const org = await prisma.organization.create({
        data: { name: 'PW Hardening Org', slug: 'pw-hard-org-' + ts, email: 'pw-hard-org-' + ts + '@example.com' },
      });
      const owner = await prisma.user.create({
        data: { name: 'PW Hardening Owner', email: 'pw-hard-own-' + ts + '@example.com', platformRole: 'USER', organizationId: org.id },
      });
      const gym = await prisma.gym.create({
        data: {
          organizationId: org.id,
          name: 'PW Hardening Club',
          slug: 'pw-hard-gym-' + ts,
          status: 'ACTIVE',
          currency: 'INR',
          address: '10 Residency Rd, Bengaluru',
          phone: '+918040009999',
        },
      });
      const branch = await prisma.branch.create({
        data: { gymId: gym.id, name: 'Main Studio', slug: 'pw-hard-br-' + ts },
      });
      await prisma.memberInvoiceSequence.create({
        data: { gymId: gym.id, currentYear: 2026, lastNumber: 0 },
      });
      await prisma.userGymAccess.create({
        data: { userId: owner.id, gymId: gym.id, branchId: null, role: 'OWNER' },
      });
      const phoneTail = String(ts).slice(-6);
      const member = await prisma.member.create({
        data: {
          gymId: gym.id,
          branchId: branch.id,
          memberCode: 'H-001',
          firstName: 'Kiran',
          lastName: 'Rao',
          phone: '+919899' + phoneTail,
        },
      });
      const seq = await prisma.$queryRawUnsafe(
        'SELECT public.fn_next_member_invoice_number($1) AS num',
        gym.id,
      );
      const invoiceNumber = seq[0].num;
      await prisma.memberInvoice.create({
        data: {
          gymId: gym.id,
          memberId: member.id,
          invoiceNumber,
          currency: 'INR',
          dueDate: new Date('2026-12-30T00:00:00.000Z'),
          status: 'PENDING',
          subtotal: 1200,
          discountAmount: 0,
          taxAmount: 0,
          totalAmount: 1200,
          isGst: false,
          notes: 'Hardening print sheet fixture',
        },
      });
      console.log(JSON.stringify({
        orgId: org.id,
        gymId: gym.id,
        branchId: branch.id,
        ownerId: owner.id,
        memberId: member.id,
        invoiceNumber,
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
      if (ids.gymId) {
        await prisma.memberInvoice.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.memberInvoiceSequence.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.member.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.userGymAccess.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.branch.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.gym.deleteMany({ where: { id: ids.gymId } });
      }
      if (ids.ownerId) {
        await prisma.user.deleteMany({ where: { id: ids.ownerId } });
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

function collectJsFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectJsFiles(full));
    } else if (entry.endsWith('.js')) {
      results.push(full);
    }
  }
  return results;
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

test.describe('Step 12 Web & API Hardening E2E', () => {
  const ts = Date.now();
  let fixture: SeedIds = {
    orgId: '',
    gymId: '',
    branchId: '',
    ownerId: '',
    memberId: '',
    invoiceNumber: '',
  };

  test.beforeAll(async () => {
    fixture = runDbSeed(ts);
  });

  test.afterAll(async () => {
    runDbCleanup(fixture);
  });

  test('Google prod build: security headers, zero CSP violations across pages/dialogs/print view, no dev controls/chunks/routes, friendly 404/error boundary, and plain 429 UI handling', async ({
    page,
  }) => {
    const apiPort = await findFreePort();
    const webProdPort = await findFreePort();
    const webTestEnvPort = await findFreePort();
    const distDir = `.next-pw-hard-${ts}`;
    const originalTsconfig = readFileSync(WEB_TSCONFIG_PATH, 'utf8');

    let apiProc: ChildProcessWithoutNullStreams | undefined;
    let webProdProc: ChildProcessWithoutNullStreams | undefined;
    let webTestEnvProc: ChildProcessWithoutNullStreams | undefined;

    try {
      rmSync(path.join(WEB_DIR, distDir), { recursive: true, force: true });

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
          CORS_ORIGINS: `http://127.0.0.1:${webProdPort},http://127.0.0.1:${webTestEnvPort}`,
        },
      });
      await waitForHttp(`http://127.0.0.1:${apiPort}/api/v1/health/live`);

      const buildEnv: NodeJS.ProcessEnv = {
        ...process.env,
        NODE_ENV: 'production',
        NEXT_DIST_DIR: distDir,
        PORT: String(webProdPort),
        NEXT_PUBLIC_API_URL: `http://127.0.0.1:${webProdPort}/api/v1`,
        API_INTERNAL_URL: `http://127.0.0.1:${apiPort}`,
        NEXT_PUBLIC_AUTH_MODE: 'google',
        NEXT_PUBLIC_DEV_AUTH: 'false',
        AUTH_SECRET: 'playwright_hardening_auth_secret_32_characters',
        AUTH_GOOGLE_ID: 'dummy-google-client-id',
        AUTH_GOOGLE_SECRET: 'dummy-google-client-secret',
        AUTH_JWT_SECRET: TEST_JWT_SECRET,
      };

      execFileSync('pnpm', ['exec', 'next', 'build'], {
        cwd: WEB_DIR,
        env: buildEnv,
        stdio: 'pipe',
      });

      // Confirm dev-only copy/routes are absent from compiled client JS chunks.
      const staticJsFiles = collectJsFiles(path.join(WEB_DIR, distDir, 'static'));
      expect(staticJsFiles.length).toBeGreaterThan(0);
      const forbiddenTokens = [
        'Create test gym',
        '/api/v1/auth/dev-users',
        '/api/v1/onboarding/dev-register',
        'Quick user selector',
        'gymerp_dev_user_id',
      ];
      for (const filePath of staticJsFiles) {
        const contents = readFileSync(filePath, 'utf8');
        for (const token of forbiddenTokens) {
          expect(contents, `Unexpected dev token "${token}" in ${filePath}`).not.toContain(token);
        }
      }

      webProdProc = spawn(
        'pnpm',
        ['exec', 'next', 'start', '-p', String(webProdPort), '-H', '127.0.0.1'],
        { cwd: WEB_DIR, env: buildEnv },
      );
      await waitForHttp(`http://127.0.0.1:${webProdPort}/login`);

      const webProdBase = `http://127.0.0.1:${webProdPort}`;

      const cspViolations: string[] = [];
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      await page.addInitScript(() => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (event) => {
          (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
            `${event.violatedDirective}:${event.blockedURI || 'inline'}`,
          );
        });
      });
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const text = msg.text();
          if (text.includes('429 (Too Many Requests)') || text.includes('status of 404')) {
            return;
          }
          consoleErrors.push(text);
        }
      });
      page.on('pageerror', (err) => pageErrors.push(err.message));

      // 1. Security headers + zero dev controls on /login
      const loginResponse = await page.goto(`${webProdBase}/login`);
      expect(loginResponse).not.toBeNull();
      const loginHeaders = loginResponse!.headers();
      const csp = loginHeaders['content-security-policy'] ?? '';
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("'strict-dynamic'");
      expect(csp).toContain("'nonce-");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      const scriptSrcDirective =
        csp
          .split(';')
          .map((part) => part.trim())
          .find((part) => part.startsWith('script-src ')) ?? '';
      expect(scriptSrcDirective).not.toContain("'unsafe-inline'");
      expect(loginHeaders['x-frame-options']).toBe('DENY');
      expect(loginHeaders['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(loginHeaders['x-content-type-options']).toBe('nosniff');
      expect(loginHeaders['permissions-policy']).toContain('camera=()');

      await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
      await expect(page.locator('#dev-user-select')).toHaveCount(0);
      await expect(page.locator('#dev-user-id')).toHaveCount(0);
      await expect(page.getByText('Create test gym')).toHaveCount(0);

      // 2. Dev endpoints return 404 when running in JWT/non-dev mode
      const devUsersRes = await page.request.get(`${webProdBase}/api/v1/auth/dev-users`);
      expect(devUsersRes.status()).toBe(404);
      const devRegisterRes = await page.request.post(`${webProdBase}/api/v1/onboarding/dev-register`, {
        data: {
          email: 'blocked@example.com',
          gymName: 'Blocked Gym',
          ownerName: 'Blocked Owner',
          phone: '+919876543210',
          address: '1 Rd',
          city: 'Bengaluru',
        },
      });
      expect(devRegisterRes.status()).toBe(404);

      // 3. Unknown route and /test-error in NODE_ENV=production both render friendly 404
      const notFoundRes = await page.goto(`${webProdBase}/this-route-does-not-exist-hardening`);
      expect(notFoundRes?.status()).toBe(404);
      await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();

      const prodTestErrorRes = await page.goto(`${webProdBase}/test-error`);
      expect(prodTestErrorRes?.status()).toBe(404);
      await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();

      // 4. Mock authenticated Google/Auth.js session -> verify dashboard, dialog, print view under strict CSP
      const minted = await mintApiAccessToken(fixture.ownerId, TEST_JWT_SECRET);
      await page.route('**/api/auth/session', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            expires: new Date(Date.now() + 600_000).toISOString(),
            userId: fixture.ownerId,
            accessToken: minted.token,
            accessTokenExpiresAt: Math.floor(Date.now() / 1000) + 900,
          }),
        });
      });

      await page.goto(`${webProdBase}/dashboard`);
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.locator('header')).toContainText('PW Hardening Club');

      await page.goto(`${webProdBase}/dashboard/branches`);
      await page.getByRole('button', { name: 'Add branch' }).click();
      await expect(page.locator('dialog[open]').first()).toBeVisible();
      await page.keyboard.press('Escape');

      await page.goto(`${webProdBase}/dashboard/billing`);
      await page.locator('tbody tr', { hasText: fixture.invoiceNumber }).click();
      await expect(page.locator('dialog[open]').first()).toContainText(fixture.invoiceNumber);
      await page.emulateMedia({ media: 'print' });
      const printSheet = page.locator('.invoice-print-sheet');
      await expect(printSheet).toBeVisible();
      await expect(printSheet.locator('header')).toBeVisible();
      await expect(printSheet.locator('footer')).toBeVisible();
      await page.emulateMedia({ media: 'screen' });

      const capturedCsp = await page.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
      );
      cspViolations.push(...capturedCsp);
      expect(cspViolations).toEqual([]);

      // 5. Verify 429 rate-limit response shows plain error copy in UI without infinite retries
      let branchCalls = 0;
      await page.route('**/api/v1/branches*', async (route) => {
        if (route.request().method() === 'GET') {
          branchCalls += 1;
          await route.fulfill({
            status: 429,
            contentType: 'application/json',
            body: JSON.stringify({
              statusCode: 429,
              message: 'Too many requests. Please try again later.',
            }),
          });
          return;
        }
        await route.continue();
      });

      await page.goto(`${webProdBase}/dashboard/branches`);
      await expect(page.locator('main [role="alert"]')).toContainText(
        'Too many requests. Please try again later.',
      );
      // 1 request from ActiveGymProvider + 1 from BranchesPage (neither retries on 429).
      expect(branchCalls).toBeLessThanOrEqual(2);

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);

      // 6. Verify error.tsx boundary when running in NODE_ENV=test
      await stopChild(webProdProc);
      webProdProc = undefined;

      webTestEnvProc = spawn(
        'pnpm',
        ['exec', 'next', 'start', '-p', String(webTestEnvPort), '-H', '127.0.0.1'],
        {
          cwd: WEB_DIR,
          env: {
            ...buildEnv,
            NODE_ENV: 'test',
            PORT: String(webTestEnvPort),
            NEXT_PUBLIC_API_URL: `http://127.0.0.1:${webTestEnvPort}/api/v1`,
          },
        },
      );
      await waitForHttp(`http://127.0.0.1:${webTestEnvPort}/login`);

      await page.goto(`http://127.0.0.1:${webTestEnvPort}/test-error`);
      await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
      const bodyText = await page.locator('body').innerText();
      expect(bodyText).not.toContain('Simulated test route error');
      expect(bodyText).not.toContain('sk_secret_do_not_expose');
    } finally {
      await stopChild(webTestEnvProc);
      await stopChild(webProdProc);
      await stopChild(apiProc);
      rmSync(path.join(WEB_DIR, distDir), { recursive: true, force: true });
      writeFileSync(WEB_TSCONFIG_PATH, originalTsconfig, 'utf8');
    }
  });
});

