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
  goldPlanId: string;
  goldVersionId: string;
  memberInUseId: string;
  memberFreeB1Id: string;
  memberB2Id: string;
  seededSubId: string;
}

function seedPlansSubscriptionsFixture(ts: number): SeededFixture {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    (async () => {
      await prisma.$connect();
      const ts = ${ts};

      const org = await prisma.organization.create({
        data: { name: 'PW Plans Sub Group', slug: 'pw-ps-org-' + ts, email: 'pw-ps-org-' + ts + '@example.com' },
      });

      const [owner, frontDesk, trainer, branchManager, memberUser] = await Promise.all([
        prisma.user.create({ data: { organizationId: org.id, name: 'PS Owner', email: 'pw-ps-own-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'PS FrontDesk', email: 'pw-ps-fd-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'PS Trainer', email: 'pw-ps-trn-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'PS BranchMgr', email: 'pw-ps-mgr-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'PS Member', email: 'pw-ps-usr-' + ts + '@example.com' } }),
      ]);

      const gym = await prisma.gym.create({
        data: { organizationId: org.id, name: 'PW Plans Club', slug: 'pw-ps-gym-' + ts, status: 'ACTIVE' },
      });

      const [b1, b2] = await Promise.all([
        prisma.branch.create({ data: { gymId: gym.id, name: 'East Wing', slug: 'pw-east-' + ts } }),
        prisma.branch.create({ data: { gymId: gym.id, name: 'West Wing', slug: 'pw-west-' + ts } }),
      ]);

      await prisma.userGymAccess.createMany({
        data: [
          { userId: owner.id, gymId: gym.id, branchId: null, role: 'OWNER' },
          { userId: frontDesk.id, gymId: gym.id, branchId: null, role: 'FRONT_DESK' },
          { userId: trainer.id, gymId: gym.id, branchId: null, role: 'TRAINER' },
          { userId: branchManager.id, gymId: gym.id, branchId: b1.id, role: 'MANAGER' },
          { userId: memberUser.id, gymId: gym.id, branchId: null, role: 'MEMBER' },
        ],
      });

      const goldPlan = await prisma.membershipPlan.create({
        data: { gymId: gym.id, code: 'GOLD-PS-' + ts, name: 'Gold Core', description: 'Standard floor access', isActive: true },
      });
      const goldVersion = await prisma.membershipPlanVersion.create({
        data: {
          planId: goldPlan.id,
          version: 1,
          name: 'Monthly Gold',
          durationDays: 30,
          price: 2500,
          currency: 'INR',
          maxFreezeDays: 5,
          isActive: true,
        },
      });

      const [memberInUse, memberFreeB1, memberB2] = await Promise.all([
        prisma.member.create({
          data: {
            gymId: gym.id,
            branchId: b1.id,
            memberCode: 'M-PS-USE',
            firstName: 'Ananya',
            lastName: 'Rao',
            phone: '+919700' + String(ts).slice(-6),
          },
        }),
        prisma.member.create({
          data: {
            gymId: gym.id,
            branchId: b1.id,
            memberCode: 'M-PS-B1',
            firstName: 'Vikram',
            lastName: 'Sethi',
            phone: '+919701' + String(ts).slice(-6),
          },
        }),
        prisma.member.create({
          data: {
            gymId: gym.id,
            branchId: b2.id,
            memberCode: 'M-PS-B2',
            firstName: 'Meera',
            lastName: 'Joshi',
            phone: '+919702' + String(ts).slice(-6),
          },
        }),
      ]);

      const subStart = new Date('2026-12-01T00:00:00.000Z');
      const subEnd = new Date('2026-12-31T00:00:00.000Z');
      const seededSub = await prisma.memberSubscription.create({
        data: {
          memberId: memberInUse.id,
          planVersionId: goldVersion.id,
          branchId: b1.id,
          startDate: subStart,
          endDate: subEnd,
          status: 'ACTIVE',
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
        goldPlanId: goldPlan.id,
        goldVersionId: goldVersion.id,
        memberInUseId: memberInUse.id,
        memberFreeB1Id: memberFreeB1.id,
        memberB2Id: memberB2.id,
        seededSubId: seededSub.id,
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

function cleanupPlansSubscriptionsFixture(ids: Partial<SeededFixture>): void {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    const ids = JSON.parse(process.env.PW_CLEANUP_IDS);
    (async () => {
      await prisma.$connect();
      if (ids.gymId) {
        await prisma.subscriptionFreeze.deleteMany({ where: { subscription: { member: { gymId: ids.gymId } } } });
        await prisma.memberSubscription.deleteMany({ where: { member: { gymId: ids.gymId } } });
        await prisma.member.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.membershipPlanVersion.deleteMany({ where: { plan: { gymId: ids.gymId } } });
        await prisma.membershipPlan.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.userGymAccess.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.branch.deleteMany({ where: { gymId: ids.gymId } });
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

test.describe('Step 4 Plans & Subscriptions End-to-End', () => {
  const ts = Date.now();
  const distDir = `.next-pw-plans-${ts}`;
  let fixture: SeededFixture;
  let apiProc: ChildProcessWithoutNullStreams | undefined;
  let webProc: ChildProcessWithoutNullStreams | undefined;
  let webBase = '';

  test.beforeAll(async () => {
    fixture = seedPlansSubscriptionsFixture(ts);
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
      cleanupPlansSubscriptionsFixture(fixture);
    }
  });

  test('OWNER: creates plan, bumps pricing version, verifies version history, handles in-use delete block, creates subscription, and manages freezes', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/plans`);

    await expect(page.getByText('Gold Core')).toBeVisible();
    const plansBody = await page.locator('body').innerText();
    expect(plansBody).not.toMatch(/\b(Neon|Sanity|Tenant|Provider)\b/i);
    expect(plansBody).not.toContain(fixture.goldPlanId);

    // Create a new plan
    await page.getByRole('button', { name: 'Add plan' }).click();
    const sheet = page.locator('dialog.side-sheet[open]');
    await expect(sheet).toBeVisible();

    await sheet.getByLabel(/^Name/).fill('Platinum Tier');
    await sheet.getByLabel(/Description/).fill('All-access club membership.');
    await sheet.getByLabel(/Duration \(days\)/).fill('30');
    await sheet.getByLabel(/Max freeze days/).fill('5');
    await sheet.getByLabel(/Price/).fill('3500');
    await sheet.getByLabel(/Currency/).selectOption('INR');
    await sheet.getByRole('button', { name: 'Create plan' }).click();
    await expect(sheet).not.toBeVisible();

    await expect(page.getByRole('link', { name: 'Platinum Tier' })).toBeVisible();
    await expect(page.getByRole('cell', { name: '₹3,500.00' })).toBeVisible();

    // Open Platinum Tier detail, edit price -> creates v2 and shows version note
    await page.getByRole('link', { name: 'Platinum Tier' }).click();
    await expect(
      page.getByText('Existing members keep the price they bought at.', { exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Edit plan' }).first().click();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText(/Existing members keep the price they bought at/)).toBeVisible();
    await sheet.getByLabel(/Price/).fill('4000');
    await sheet.getByRole('button', { name: 'Save changes' }).click();
    await expect(sheet).not.toBeVisible();

    await page.getByRole('tab', { name: 'Version history' }).click();
    await expect(page.getByRole('rowheader', { name: 'v2', exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: '₹4,000.00' })).toBeVisible();
    await expect(page.getByRole('rowheader', { name: 'v1', exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: '₹3,500.00' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Retired' })).toBeVisible();

    // In-use plan cannot be deleted -> shows guidance message
    await page.goto(`${webBase}/dashboard/plans/${fixture.goldPlanId}`);
    await page.getByRole('button', { name: 'Delete plan' }).click();
    const confirmDel = page.locator('dialog[open]', { hasText: 'Delete Gold Core?' });
    await confirmDel.getByRole('button', { name: 'Delete plan' }).click();
    await expect(page.getByText('This plan is in use. Mark it inactive instead.')).toBeVisible();

    // Go to Subscriptions: test overlapping subscription block first on Ananya Rao
    await page.goto(`${webBase}/dashboard/subscriptions`);
    await page.getByRole('button', { name: 'Add subscription' }).click();
    await expect(sheet).toBeVisible();

    await sheet.getByLabel(/^Member\b/).selectOption(fixture.memberInUseId);
    await sheet.getByLabel(/Membership plan/).selectOption(fixture.goldVersionId);
    await sheet.getByLabel(/Start date/).fill('2026-12-15');
    await sheet.getByRole('button', { name: 'Create subscription' }).click();
    await expect(
      sheet.getByText('Member already has an overlapping active or pending subscription for these dates.'),
    ).toBeVisible();

    // Now create subscription for Vikram Sethi (memberFreeB1) on Platinum Tier
    await sheet.getByLabel(/Find member/).fill('Vikram');
    await sheet.getByLabel(/^Member\b/).selectOption(fixture.memberFreeB1Id);
    const platOption = await sheet
      .locator('select[name="planVersionId"] option', { hasText: 'Platinum Tier' })
      .first()
      .getAttribute('value');
    expect(platOption).toBeTruthy();
    await sheet.getByLabel(/Membership plan/).selectOption(platOption!);
    await sheet.getByLabel(/Start date/).fill('2026-12-01');
    await expect(sheet.getByText('31 Dec 2026')).toBeVisible();
    await sheet.getByRole('button', { name: 'Create subscription' }).click();
    await expect(sheet).not.toBeVisible();

    await expect(page.getByRole('link', { name: 'Vikram Sethi' })).toBeVisible();

    // Open Vikram's subscription drawer, test freeze over max days, valid freeze -> endDate moves, edit & delete freeze
    await page.locator('tbody tr', { hasText: 'Vikram Sethi' }).locator('td').nth(1).click();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText('5 of 5 freeze days remaining (0 used)')).toBeVisible();

    // Exceeding max freeze days -> plain-English error
    await sheet.getByRole('button', { name: 'Freeze' }).click();
    await sheet.getByLabel(/Freeze start date/).fill('2026-12-05');
    await sheet.getByLabel(/Freeze end date/).fill('2026-12-12');
    await sheet.getByRole('button', { name: 'Save freeze' }).click();
    await expect(
      sheet.getByText('Total freeze days exceed the maximum 5 days allowed on this plan.'),
    ).toBeVisible();

    // Add valid 3-day freeze (Dec 5 - Dec 8) -> end date moves from 31 Dec 2026 to 03 Jan 2027
    await sheet.getByLabel(/Freeze end date/).fill('2026-12-08');
    await sheet.getByLabel(/^Reason/).fill('Travel');
    await sheet.getByRole('button', { name: 'Save freeze' }).click();
    await expect(sheet.getByText('03 Jan 2027')).toBeVisible();
    await expect(sheet.getByText('2 of 5 freeze days remaining (3 used)')).toBeVisible();

    // Edit freeze to 4 days (Dec 5 - Dec 9) -> end date moves to 04 Jan 2027
    await sheet.getByRole('button', { name: /Edit freeze/ }).click();
    await sheet.getByLabel(/Edit end date/).fill('2026-12-09');
    await sheet.getByRole('button', { name: 'Save freeze' }).click();
    await expect(sheet.getByText('04 Jan 2027')).toBeVisible();
    await expect(sheet.getByText('1 of 5 freeze days remaining (4 used)')).toBeVisible();

    // Delete freeze -> end date rolls back to 31 Dec 2026
    await sheet.getByRole('button', { name: /Delete freeze/ }).click();
    const delFreezeConfirm = page.locator('dialog[open]', { hasText: 'Delete freeze window?' });
    await delFreezeConfirm.getByRole('button', { name: 'Delete freeze' }).click();
    await expect(sheet.getByText('31 Dec 2026')).toBeVisible();
    await expect(sheet.getByText('5 of 5 freeze days remaining (0 used)')).toBeVisible();
    await sheet.getByRole('button', { name: 'Close panel' }).click();

    // Verify Member Detail Overview & Renew shortcut
    await page.goto(`${webBase}/dashboard/members/${fixture.memberFreeB1Id}`);
    await expect(page.getByText('Active plan')).toBeVisible();
    await expect(page.getByText('Platinum Tier')).toBeVisible();
    await page.getByRole('tab', { name: 'Subscriptions' }).click();
    await expect(page.getByRole('button', { name: 'Renew' })).toBeVisible();
    await page.getByRole('button', { name: 'Renew' }).click();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel(/Start date/)).toHaveValue('2026-12-31');
    await sheet.getByRole('button', { name: 'Cancel' }).click();
  });

  test('FRONT_DESK: plans read-only; can create subscription and add freeze, cannot edit or delete freeze', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.frontDeskId);

    await page.goto(`${webBase}/dashboard/plans`);
    await expect(page.getByText('Gold Core')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add plan' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Gold Core' }).click();
    await expect(page.getByRole('button', { name: 'Edit plan' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete plan' })).toHaveCount(0);

    await page.goto(`${webBase}/dashboard/subscriptions`);
    await page.getByRole('button', { name: 'Add subscription' }).click();
    const sheet = page.locator('dialog.side-sheet[open]');
    await sheet.getByLabel(/^Member\b/).selectOption(fixture.memberB2Id);
    await sheet.getByLabel(/Membership plan/).selectOption(fixture.goldVersionId);
    await sheet.getByLabel(/Start date/).fill('2026-12-01');
    await sheet.getByRole('button', { name: 'Create subscription' }).click();
    await expect(sheet).not.toBeVisible();

    await page.locator('tbody tr', { hasText: 'Meera Joshi' }).locator('td').nth(1).click();
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'Freeze' }).click();
    await sheet.getByLabel(/Freeze start date/).fill('2026-12-02');
    await sheet.getByLabel(/Freeze end date/).fill('2026-12-05');
    await sheet.getByRole('button', { name: 'Save freeze' }).click();
    await expect(sheet.getByText('03 Jan 2027')).toBeVisible();
    await expect(sheet.getByRole('button', { name: /Edit freeze/ })).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: /Delete freeze/ })).toHaveCount(0);
  });

  test('TRAINER: read-only on plans and subscriptions with no freeze or mutation controls', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.trainerId);

    await page.goto(`${webBase}/dashboard/plans`);
    await expect(page.getByText('Gold Core')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add plan' })).toHaveCount(0);

    await page.goto(`${webBase}/dashboard/subscriptions`);
    await expect(page.getByText('Ananya Rao')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add subscription' })).toHaveCount(0);
    await page.locator('tbody tr', { hasText: 'Ananya Rao' }).locator('td').nth(1).click();
    const sheet = page.locator('dialog.side-sheet[open]');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Freeze' })).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Close panel' }).click();

    await page.goto(`${webBase}/dashboard/members/${fixture.memberInUseId}`);
    await page.getByRole('tab', { name: 'Subscriptions' }).click();
    await expect(page.getByRole('button', { name: 'Add subscription' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Renew' })).toHaveCount(0);
  });

  test('Branch-scoped MANAGER & MEMBER: plan editing blocked for branch manager; MEMBER redirected', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.branchManagerId);

    // Branch manager cannot create or edit gym-wide plans
    await page.goto(`${webBase}/dashboard/plans`);
    await expect(page.getByText('Gold Core')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add plan' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Gold Core' }).click();
    await expect(page.getByRole('button', { name: 'Edit plan' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete plan' })).toHaveCount(0);

    // Branch manager sees only own branch subscriptions and cannot switch branch filter
    await page.goto(`${webBase}/dashboard/subscriptions`);
    await expect(page.getByText('Ananya Rao')).toBeVisible();
    await expect(page.getByText('Meera Joshi')).toHaveCount(0);
    await expect(page.locator('#filter-branch')).toHaveCount(0);

    await page.getByRole('button', { name: 'Add subscription' }).click();
    const sheet = page.locator('dialog.side-sheet[open]');
    await expect(sheet.getByLabel('Branch')).toBeDisabled();
    await sheet.getByRole('button', { name: 'Cancel' }).click();

    // MEMBER cannot open plans or subscriptions
    await signInAsDevUser(page, webBase, fixture.memberUserId);
    await page.goto(`${webBase}/dashboard/plans`);
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto(`${webBase}/dashboard/subscriptions`);
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});
