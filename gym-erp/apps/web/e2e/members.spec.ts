import { test, expect, type Page } from '@playwright/test';
import { ChildProcessWithoutNullStreams, execFileSync, spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { AddressInfo, createServer } from 'node:net';
import path from 'node:path';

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

interface SeededFixture {
  orgId: string;
  gymId: string;
  b1Id: string;
  b2Id: string;
  ownerId: string;
  frontDeskId: string;
  trainerId: string;
  branchManagerId: string;
  memberUserId: string;
  planId: string;
  planVersionId: string;
  memberB1Id: string;
  memberB2Id: string;
  seededPhoneB1: string;
  seededPhoneB2: string;
}

function seedMembersFixture(ts: number): SeededFixture {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    (async () => {
      await prisma.$connect();
      const ts = ${ts};
      const seededPhoneB1 = '+919811' + String(ts).slice(-6);
      const seededPhoneB2 = '+919822' + String(ts).slice(-6);

      const org = await prisma.organization.create({
        data: { name: 'PW Members Group', slug: 'pw-mem-org-' + ts, email: 'pw-mem-org-' + ts + '@example.com' },
      });

      const [owner, frontDesk, trainer, branchManager, memberUser] = await Promise.all([
        prisma.user.create({ data: { organizationId: org.id, name: 'Mems Owner', email: 'pw-mem-own-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Mems FrontDesk', email: 'pw-mem-fd-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Mems Trainer', email: 'pw-mem-trn-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Mems BranchMgr', email: 'pw-mem-mgr-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Mems MemberUser', email: 'pw-mem-usr-' + ts + '@example.com' } }),
      ]);

      const gym = await prisma.gym.create({
        data: { organizationId: org.id, name: 'PW Members Club', slug: 'pw-mem-gym-' + ts, status: 'ACTIVE' },
      });

      const [b1, b2] = await Promise.all([
        prisma.branch.create({ data: { gymId: gym.id, name: 'North Wing', slug: 'pw-north-w-' + ts } }),
        prisma.branch.create({ data: { gymId: gym.id, name: 'South Wing', slug: 'pw-south-w-' + ts } }),
      ]);

      await prisma.memberInvoiceSequence.create({
        data: { gymId: gym.id, currentYear: 2026, lastNumber: 1 },
      });

      await prisma.userGymAccess.createMany({
        data: [
          { userId: owner.id, gymId: gym.id, branchId: null, role: 'OWNER' },
          { userId: frontDesk.id, gymId: gym.id, branchId: null, role: 'FRONT_DESK' },
          { userId: trainer.id, gymId: gym.id, branchId: null, role: 'TRAINER' },
          { userId: branchManager.id, gymId: gym.id, branchId: b1.id, role: 'MANAGER' },
          { userId: memberUser.id, gymId: gym.id, branchId: null, role: 'MEMBER' },
        ],
      });

      const plan = await prisma.membershipPlan.create({
        data: { gymId: gym.id, code: 'GOLD-' + ts, name: 'Gold Tier', isActive: true },
      });
      const planVersion = await prisma.membershipPlanVersion.create({
        data: { planId: plan.id, version: 1, name: 'Monthly Gold', durationDays: 30, price: 2500, currency: 'INR', maxFreezeDays: 5, isActive: true },
      });

      const memberB1 = await prisma.member.create({
        data: {
          gymId: gym.id,
          branchId: b1.id,
          memberCode: 'M-SEED-B1',
          firstName: 'Neha',
          lastName: 'Kapoor',
          email: 'neha-' + ts + '@example.com',
          phone: seededPhoneB1,
          emergencyContactName: 'Raj Kapoor',
          emergencyContactPhone: '+919800000001',
        },
      });

      const memberB2 = await prisma.member.create({
        data: {
          gymId: gym.id,
          branchId: b2.id,
          memberCode: 'M-SEED-B2',
          firstName: 'Kabir',
          lastName: 'Verma',
          phone: seededPhoneB2,
        },
      });

      const now = new Date();
      const subEnd = new Date(now.getTime() + 30 * 86400_000);
      const sub = await prisma.memberSubscription.create({
        data: {
          memberId: memberB1.id,
          planVersionId: planVersion.id,
          branchId: b1.id,
          startDate: now,
          endDate: subEnd,
          status: 'ACTIVE',
        },
      });

      const checkIn = new Date(now.getTime() - 90 * 60_000);
      const checkOut = new Date(now.getTime() - 45 * 60_000);
      await prisma.attendanceRecord.create({
        data: {
          gymId: gym.id,
          branchId: b1.id,
          memberId: memberB1.id,
          method: 'MANUAL',
          checkInTime: checkIn,
          checkOutTime: checkOut,
        },
      });

      await prisma.memberInvoice.create({
        data: {
          gymId: gym.id,
          memberId: memberB1.id,
          subscriptionId: sub.id,
          invoiceNumber: 'INV-' + ts + '-001',
          subtotal: 2500,
          taxAmount: 0,
          discountAmount: 0,
          totalAmount: 2500,
          currency: 'INR',
          dueDate: subEnd,
          status: 'PENDING',
        },
      });

      console.log(JSON.stringify({
        orgId: org.id,
        gymId: gym.id,
        b1Id: b1.id,
        b2Id: b2.id,
        ownerId: owner.id,
        frontDeskId: frontDesk.id,
        trainerId: trainer.id,
        branchManagerId: branchManager.id,
        memberUserId: memberUser.id,
        planId: plan.id,
        planVersionId: planVersion.id,
        memberB1Id: memberB1.id,
        memberB2Id: memberB2.id,
        seededPhoneB1,
        seededPhoneB2,
      }));
      await prisma.$disconnect();
    })();
  `;
  const stdout = execFileSync('node', ['-e', script], {
    cwd: DB_DIR,
    env: { ...process.env, PW_ADMIN_URL: STAGING_ADMIN_URL },
    encoding: 'utf8',
  });
  return JSON.parse(stdout.trim()) as SeededFixture;
}

function cleanupMembersFixture(ids: Partial<SeededFixture>): void {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    const ids = JSON.parse(process.env.PW_CLEANUP_IDS);
    (async () => {
      await prisma.$connect();
      if (ids.gymId) {
        await prisma.memberInvoice.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.attendanceRecord.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.memberSubscription.deleteMany({ where: { member: { gymId: ids.gymId } } });
        await prisma.member.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.membershipPlanVersion.deleteMany({ where: { plan: { gymId: ids.gymId } } });
        await prisma.membershipPlan.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.userGymAccess.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.branch.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.memberInvoiceSequence.deleteMany({ where: { gymId: ids.gymId } });
      }
      const userIds = [ids.ownerId, ids.frontDeskId, ids.trainerId, ids.branchManagerId, ids.memberUserId].filter(Boolean);
      await prisma.$executeRawUnsafe('ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;');
      try {
        if (ids.gymId || ids.orgId) {
          await prisma.auditLog.deleteMany({
            where: {
              OR: [
                ...(ids.gymId ? [{ gymId: ids.gymId }] : []),
                ...(ids.orgId ? [{ organizationId: ids.orgId }] : []),
              ],
            },
          });
        }
        if (ids.gymId) {
          await prisma.gym.deleteMany({ where: { id: ids.gymId } });
        }
        if (userIds.length > 0) {
          await prisma.user.deleteMany({ where: { id: { in: userIds } } });
        }
        if (ids.orgId) {
          await prisma.organization.deleteMany({ where: { id: ids.orgId } });
        }
      } finally {
        await prisma.$executeRawUnsafe('ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable;');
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
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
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

async function signInAsDevUser(page: Page, webBase: string, userId: string): Promise<void> {
  await page.goto(`${webBase}/login`);
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(`${webBase}/login`);

  const selectEl = page.locator('#dev-user-select');
  await expect(selectEl).toBeVisible();
  await expect(selectEl.locator(`option[value="${userId}"]`)).toBeAttached();
  await selectEl.selectOption(userId);

  const authMePromise = page.waitForResponse(
    (res) => res.url().includes('/api/v1/auth/me') && res.status() === 200,
  );
  await page.getByRole('button', { name: 'Continue to workspace' }).click();
  await authMePromise;
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.describe('Step 3 Members End-to-End', () => {
  const ts = Date.now();
  const distDir = `.next-pw-members-${ts}`;
  let fixture: SeededFixture;
  let apiProc: ChildProcessWithoutNullStreams | undefined;
  let webProc: ChildProcessWithoutNullStreams | undefined;
  let webBase = '';

  test.beforeAll(async () => {
    fixture = seedMembersFixture(ts);
    const apiPort = await findFreePort();
    const webPort = await findFreePort();
    webBase = `http://127.0.0.1:${webPort}`;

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
        ALLOWED_ORIGINS: webBase,
      },
    });
    await waitForHttp(`http://127.0.0.1:${apiPort}/api/v1/health`);

    const nextEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'production',
      NEXT_DIST_DIR: distDir,
      PORT: String(webPort),
      NEXT_PUBLIC_API_URL: `${webBase}/api/v1`,
      API_INTERNAL_URL: `http://127.0.0.1:${apiPort}`,
      NEXT_PUBLIC_AUTH_MODE: 'dev',
      NEXT_PUBLIC_DEV_AUTH: 'true',
      NEXT_PUBLIC_DEV_USERS: '',
    };

    execFileSync('pnpm', ['exec', 'next', 'build'], {
      cwd: WEB_DIR,
      env: nextEnv,
      stdio: 'pipe',
    });

    webProc = spawn('pnpm', ['exec', 'next', 'start', '-p', String(webPort), '-H', '127.0.0.1'], {
      cwd: WEB_DIR,
      env: nextEnv,
    });
    await waitForHttp(`${webBase}/login`);
  });

  test.afterAll(async () => {
    await stopChild(webProc);
    await stopChild(apiProc);
    rmSync(path.join(WEB_DIR, distDir), { recursive: true, force: true });
    if (fixture) {
      cleanupMembersFixture(fixture);
    }
  });

  test('OWNER: creates, searches by phone, edits, views detail tabs, deletes unused member, and handles related-record delete block', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/members`);

    // List renders seeded members + plan & branch names without raw IDs or developer terms
    await expect(page.getByText('M-SEED-B1')).toBeVisible();
    await expect(page.getByText('Neha Kapoor')).toBeVisible();
    await expect(page.getByText('Gold Tier')).toBeVisible();
    await expect(page.getByText('Kabir Verma')).toBeVisible();

    const initialBody = await page.locator('body').innerText();
    expect(initialBody).not.toMatch(/\b(Neon|Sanity|Tenant|Provider)\b/i);
    expect(initialBody).not.toContain(fixture.memberB1Id);

    // Create a new member via side sheet
    await page.getByRole('button', { name: 'Add member' }).click();
    const sheet = page.locator('dialog.side-sheet[open]');
    await expect(sheet).toBeVisible();

    const phoneCreated = `+919833${String(ts).slice(-6)}`;
    await sheet.getByLabel(/Member code/).fill('MEM-E2E-01');
    await sheet.getByLabel(/First name/).fill('Riya');
    await sheet.getByLabel(/Last name/).fill('Mehta');
    await sheet.getByLabel('Phone', { exact: true }).fill(phoneCreated);
    await sheet.getByLabel('Email').fill(`riya-${ts}@example.com`);
    await sheet.getByLabel('Branch').selectOption(fixture.b2Id);

    await sheet.getByRole('button', { name: 'Create member' }).click();
    await expect(sheet).not.toBeVisible();
    await expect(page.getByRole('cell', { name: 'Riya Mehta' })).toBeVisible();

    // Search by phone (debounced 300ms + URL query string sync)
    const uniquePhoneQuery = phoneCreated.slice(3);
    await page.getByRole('searchbox', { name: 'Search members' }).fill(uniquePhoneQuery);
    await expect(page).toHaveURL(new RegExp(`search=.*${uniquePhoneQuery}`));
    await expect(page.getByRole('cell', { name: 'Riya Mehta' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Neha Kapoor' })).toHaveCount(0);

    // Open created member detail page by clicking row link
    await page.getByRole('link', { name: 'MEM-E2E-01' }).click();
    await expect(page).toHaveURL(/\/dashboard\/members\/.+/);
    await expect(page.getByRole('heading', { name: 'Riya Mehta' })).toBeVisible();

    // Edit member via side sheet
    await page.getByRole('button', { name: 'Edit member' }).click();
    await expect(sheet).toBeVisible();
    await sheet.getByLabel(/Last name/).fill('Mehta-Sen');
    await sheet.getByRole('button', { name: 'Save changes' }).click();
    await expect(sheet).not.toBeVisible();
    await expect(page.getByRole('heading', { name: 'Riya Mehta-Sen' })).toBeVisible();

    // Delete unused member -> redirects cleanly to list
    await page.getByRole('button', { name: 'Delete member' }).click();
    const confirmDialog = page.locator('dialog[open]', { hasText: 'Delete Riya Mehta-Sen?' });
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole('button', { name: 'Delete member' }).click();
    await expect(page).toHaveURL(/\/dashboard\/members$/);
    await expect(page.getByRole('cell', { name: 'Riya Mehta-Sen' })).toHaveCount(0);

    // View seeded member detail tabs + blocked delete
    await page.getByRole('link', { name: 'M-SEED-B1' }).click();
    await expect(page.getByRole('heading', { name: 'Neha Kapoor' })).toBeVisible();
    await expect(page.getByText('Raj Kapoor')).toBeVisible();

    await page.getByRole('tab', { name: 'Subscriptions' }).click();
    await expect(page.getByText('Gold Tier — Monthly Gold')).toBeVisible();
    await expect(page.getByText('₹2,500.00')).toBeVisible();

    await page.getByRole('tab', { name: 'Attendance' }).click();
    await expect(page.getByText('45 min')).toBeVisible();
    await expect(page.getByRole('cell', { name: 'North Wing' })).toBeVisible();

    await page.getByRole('tab', { name: 'Invoices' }).click();
    await expect(page.getByText(`INV-${ts}-001`)).toBeVisible();
    await expect(page.getByText('Pending')).toBeVisible();

    // Related records prevent deletion and display friendly guidance
    await page.getByRole('button', { name: 'Delete member' }).click();
    const blockedDialog = page.locator('dialog[open]', { hasText: 'Delete Neha Kapoor?' });
    await expect(blockedDialog).toBeVisible();
    await blockedDialog.getByRole('button', { name: 'Delete member' }).click();
    await expect(
      page.getByText('This member has records and cannot be deleted. Mark them inactive instead.'),
    ).toBeVisible();
  });

  test('FRONT_DESK: can create and edit, but has no delete button', async ({ page }) => {
    await signInAsDevUser(page, webBase, fixture.frontDeskId);
    await page.goto(`${webBase}/dashboard/members`);

    await page.getByRole('button', { name: 'Add member' }).click();
    const sheet = page.locator('dialog.side-sheet[open]');
    await sheet.getByLabel(/Member code/).fill('MEM-FD-01');
    await sheet.getByLabel(/First name/).fill('Arjun');
    await sheet.getByLabel(/Last name/).fill('Sen');
    await sheet.getByRole('button', { name: 'Create member' }).click();
    await expect(sheet).not.toBeVisible();

    await page.getByRole('link', { name: 'MEM-FD-01' }).click();
    await expect(page.getByRole('heading', { name: 'Arjun Sen' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete member' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Edit member' }).click();
    await expect(sheet).toBeVisible();
    await sheet.getByLabel(/Last name/).fill('Sen-Roy');
    await sheet.getByRole('button', { name: 'Save changes' }).click();
    await expect(sheet).not.toBeVisible();
    await expect(page.getByRole('heading', { name: 'Arjun Sen-Roy' })).toBeVisible();
  });

  test('TRAINER: read-only access with no add, edit, or delete controls', async ({ page }) => {
    await signInAsDevUser(page, webBase, fixture.trainerId);
    await page.goto(`${webBase}/dashboard/members`);

    await expect(page.getByText('Neha Kapoor')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add member' })).toHaveCount(0);

    await page.getByRole('link', { name: 'M-SEED-B1' }).click();
    await expect(page.getByRole('heading', { name: 'Neha Kapoor' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit member' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit profile' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete member' })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Invoices' })).toHaveCount(0);

    await page.getByRole('tab', { name: 'Subscriptions' }).click();
    await expect(page.getByText('Gold Tier — Monthly Gold')).toBeVisible();
  });

  test('Branch-scoped MANAGER: sees only own-branch members and branch field is locked', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.branchManagerId);
    await page.goto(`${webBase}/dashboard/members`);

    await expect(page.getByText('Neha Kapoor')).toBeVisible();
    await expect(page.getByText('Kabir Verma')).toHaveCount(0);
    await expect(page.locator('#filter-branch')).toHaveCount(0);

    await page.getByRole('button', { name: 'Add member' }).click();
    const sheet = page.locator('dialog.side-sheet[open]');
    const branchSelect = sheet.getByLabel('Branch');
    await expect(branchSelect).toBeDisabled();
    await expect(branchSelect).toHaveValue(fixture.b1Id);
  });

  test('MEMBER role visiting /dashboard/members is redirected to /dashboard', async ({ page }) => {
    await signInAsDevUser(page, webBase, fixture.memberUserId);
    await page.goto(`${webBase}/dashboard/members`);
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('Validation: empty required fields show errors and duplicate phone shows friendly message', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/members`);

    await page.getByRole('button', { name: 'Add member' }).click();
    const sheet = page.locator('dialog.side-sheet[open]');

    await sheet.getByRole('button', { name: 'Create member' }).click();
    await expect(sheet.getByText('Member code is required.')).toBeVisible();
    await expect(sheet.getByText('First name is required.')).toBeVisible();
    await expect(sheet.getByText('Last name is required.')).toBeVisible();

    await sheet.getByLabel(/Member code/).fill('MEM-DUP-PH');
    await sheet.getByLabel(/First name/).fill('Duplicate');
    await sheet.getByLabel(/Last name/).fill('Phone');
    await sheet.getByLabel('Phone', { exact: true }).fill(fixture.seededPhoneB1);
    await sheet.getByRole('button', { name: 'Create member' }).click();

    await expect(sheet.getByRole('alert')).toContainText(
      'A member with this phone number already exists.',
    );
  });
});

