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
  memberActiveId: string;
  memberDoubleId: string;
  memberKeyboardId: string;
  memberInactiveId: string;
  memberExpiredId: string;
  memberB2Id: string;
}

function seedAttendanceFixture(ts: number): SeededFixture {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    (async () => {
      await prisma.$connect();
      const ts = ${ts};

      const org = await prisma.organization.create({
        data: { name: 'PW Attendance Group', slug: 'pw-att-org-' + ts, email: 'pw-att-org-' + ts + '@example.com' },
      });

      const [owner, frontDesk, trainer, branchManager, memberUser] = await Promise.all([
        prisma.user.create({ data: { organizationId: org.id, name: 'Att Owner', email: 'pw-att-own-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Att FrontDesk', email: 'pw-att-fd-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Att Trainer', email: 'pw-att-trn-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Att BranchMgr', email: 'pw-att-mgr-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Att Member', email: 'pw-att-usr-' + ts + '@example.com' } }),
      ]);

      const gym = await prisma.gym.create({
        data: { organizationId: org.id, name: 'PW Attendance Club', slug: 'pw-att-gym-' + ts, status: 'ACTIVE' },
      });

      const [b1, b2] = await Promise.all([
        prisma.branch.create({ data: { gymId: gym.id, name: 'Main Floor', slug: 'pw-main-' + ts } }),
        prisma.branch.create({ data: { gymId: gym.id, name: 'Annex Branch', slug: 'pw-annex-' + ts } }),
      ]);

      await prisma.userGymAccess.createMany({
        data: [
          { userId: owner.id, gymId: gym.id, branchId: null, role: 'OWNER' },
          { userId: frontDesk.id, gymId: gym.id, branchId: b1.id, role: 'FRONT_DESK' },
          { userId: trainer.id, gymId: gym.id, branchId: b1.id, role: 'TRAINER' },
          { userId: branchManager.id, gymId: gym.id, branchId: b1.id, role: 'MANAGER' },
          { userId: memberUser.id, gymId: gym.id, branchId: null, role: 'MEMBER' },
        ],
      });

      const plan = await prisma.membershipPlan.create({
        data: { gymId: gym.id, code: 'STD-' + ts, name: 'Standard Club', isActive: true },
      });
      const planVersion = await prisma.membershipPlanVersion.create({
        data: {
          planId: plan.id,
          version: 1,
          name: 'Monthly',
          durationDays: 30,
          price: 2000,
          currency: 'INR',
          maxFreezeDays: 5,
          isActive: true,
        },
      });

      const [memberActive, memberDouble, memberKeyboard, memberInactive, memberExpired, memberB2] =
        await Promise.all([
          prisma.member.create({
            data: {
              gymId: gym.id,
              branchId: b1.id,
              memberCode: 'M-CK-ACT',
              firstName: 'Rahul',
              lastName: 'Sharma',
              phone: '+919600' + String(ts).slice(-6),
              status: 'ACTIVE',
            },
          }),
          prisma.member.create({
            data: {
              gymId: gym.id,
              branchId: b1.id,
              memberCode: 'M-CK-DBL',
              firstName: 'Nitin',
              lastName: 'Kapoor',
              phone: '+919605' + String(ts).slice(-6),
              status: 'ACTIVE',
            },
          }),
          prisma.member.create({
            data: {
              gymId: gym.id,
              branchId: b1.id,
              memberCode: 'M-CK-KEY',
              firstName: 'Kiran',
              lastName: 'Patel',
              phone: '+919601' + String(ts).slice(-6),
              status: 'ACTIVE',
            },
          }),
          prisma.member.create({
            data: {
              gymId: gym.id,
              branchId: b1.id,
              memberCode: 'M-CK-INA',
              firstName: 'Sonia',
              lastName: 'Das',
              phone: '+919602' + String(ts).slice(-6),
              status: 'INACTIVE',
            },
          }),
          prisma.member.create({
            data: {
              gymId: gym.id,
              branchId: b1.id,
              memberCode: 'M-CK-EXP',
              firstName: 'Karan',
              lastName: 'Malhotra',
              phone: '+919603' + String(ts).slice(-6),
              status: 'ACTIVE',
            },
          }),
          prisma.member.create({
            data: {
              gymId: gym.id,
              branchId: b2.id,
              memberCode: 'M-CK-B2',
              firstName: 'Dev',
              lastName: 'Nair',
              phone: '+919604' + String(ts).slice(-6),
              status: 'ACTIVE',
            },
          }),
        ]);

      const now = new Date();
      const soon = new Date(now.getTime() + 3 * 86400_000);
      const farFuture = new Date(now.getTime() + 20 * 86400_000);
      const pastStart = new Date(now.getTime() - 35 * 86400_000);
      const pastEnd = new Date(now.getTime() - 5 * 86400_000);

      await Promise.all([
        prisma.memberSubscription.create({
          data: {
            memberId: memberActive.id,
            planVersionId: planVersion.id,
            branchId: b1.id,
            startDate: now,
            endDate: soon,
            status: 'ACTIVE',
          },
        }),
        prisma.memberSubscription.create({
          data: {
            memberId: memberDouble.id,
            planVersionId: planVersion.id,
            branchId: b1.id,
            startDate: now,
            endDate: farFuture,
            status: 'ACTIVE',
          },
        }),
        prisma.memberSubscription.create({
          data: {
            memberId: memberKeyboard.id,
            planVersionId: planVersion.id,
            branchId: b1.id,
            startDate: now,
            endDate: farFuture,
            status: 'ACTIVE',
          },
        }),
        prisma.memberSubscription.create({
          data: {
            memberId: memberExpired.id,
            planVersionId: planVersion.id,
            branchId: b1.id,
            startDate: pastStart,
            endDate: pastEnd,
            status: 'EXPIRED',
          },
        }),
        prisma.memberSubscription.create({
          data: {
            memberId: memberB2.id,
            planVersionId: planVersion.id,
            branchId: b2.id,
            startDate: now,
            endDate: farFuture,
            status: 'ACTIVE',
          },
        }),
      ]);

      // Completed today visit for branch-manager note edit, historical 2026-11-24 visit for View all & date filters, and open biometric session in Branch 2
      await prisma.attendanceRecord.create({
        data: {
          gymId: gym.id,
          branchId: b1.id,
          memberId: memberKeyboard.id,
          method: 'MANUAL',
          checkInTime: new Date(now.getTime() - 30 * 60_000),
          checkOutTime: new Date(now.getTime() - 10 * 60_000),
          notes: 'Earlier completed visit',
        },
      });
      await prisma.attendanceRecord.create({
        data: {
          gymId: gym.id,
          branchId: b1.id,
          memberId: memberActive.id,
          method: 'QR_CODE',
          checkInTime: new Date('2026-11-24T06:00:00.000Z'),
          checkOutTime: new Date('2026-11-24T06:45:00.000Z'),
          notes: 'Morning QR pass',
        },
      });
      await prisma.attendanceRecord.create({
        data: {
          gymId: gym.id,
          branchId: b2.id,
          memberId: memberB2.id,
          method: 'BIOMETRIC',
          checkInTime: new Date(now.getTime() - 15 * 60_000),
          notes: 'Annex floor session',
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
        memberActiveId: memberActive.id,
        memberDoubleId: memberDouble.id,
        memberKeyboardId: memberKeyboard.id,
        memberInactiveId: memberInactive.id,
        memberExpiredId: memberExpired.id,
        memberB2Id: memberB2.id,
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

function cleanupAttendanceFixture(ids: Partial<SeededFixture>): void {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    const ids = JSON.parse(process.env.PW_CLEANUP_IDS);
    (async () => {
      await prisma.$connect();
      if (ids.gymId) {
        await prisma.attendanceRecord.deleteMany({ where: { gymId: ids.gymId } });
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

test.describe('Step 5 Check-in Station & Attendance History End-to-End', () => {
  const ts = Date.now();
  const distDir = `.next-pw-att-${ts}`;
  let fixture: SeededFixture;
  let apiProc: ChildProcessWithoutNullStreams | undefined;
  let webProc: ChildProcessWithoutNullStreams | undefined;
  let apiBase = '';
  let webBase = '';

  test.beforeAll(async () => {
    fixture = seedAttendanceFixture(ts);
    const apiPort = await findFreePort();
    const webPort = await findFreePort();
    apiBase = `http://127.0.0.1:${apiPort}/api/v1`;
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
      cleanupAttendanceFixture(fixture);
    }
  });

  test('FRONT_DESK: check-in, Inside now list, check-out, and duration in history', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.frontDeskId);
    await page.goto(`${webBase}/dashboard/check-in`);

    const searchInput = page.getByLabel('Find member');
    await expect(searchInput).toBeFocused();

    const stationBody = await page.locator('body').innerText();
    expect(stationBody).not.toMatch(/\b(Neon|Sanity|Tenant|Provider)\b/i);
    expect(stationBody).not.toContain(fixture.memberActiveId);

    await searchInput.fill('M-CK-ACT');
    const rahulOption = page.getByRole('option', { name: /Rahul Sharma/ });
    await expect(rahulOption).toBeVisible();
    await expect(rahulOption).toContainText(/Expires in \d+ days/);
    await rahulOption.click();

    await page.getByRole('button', { name: 'Check in' }).click();
    await expect(page.getByText(/Rahul checked in at/i)).toBeVisible();
    await expect(searchInput).toHaveValue('');
    await expect(searchInput).toBeFocused();

    const insideRow = page.locator('li', { hasText: 'Rahul Sharma' });
    await expect(insideRow).toBeVisible();
    await insideRow.getByRole('button', { name: 'Check out' }).click();
    await expect(page.getByText(/Rahul checked out/i)).toBeVisible();
    await expect(insideRow).toHaveCount(0);

    await page.goto(`${webBase}/dashboard/attendance`);
    await expect(page.getByRole('link', { name: 'Rahul Sharma' }).first()).toBeVisible();
    await expect(page.getByText(/\d+ min/).first()).toBeVisible();
  });

  test('FRONT_DESK: double check-in and 409 conflict display Already checked in and Check out button', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.frontDeskId);
    await page.goto(`${webBase}/dashboard/check-in`);

    const searchInput = page.getByLabel('Find member');
    await searchInput.fill('M-CK-DBL');
    await page.getByRole('option', { name: /Nitin Kapoor/ }).click();
    const checkInBtn = page.getByRole('button', { name: 'Check in' });
    await expect(checkInBtn).toBeVisible();

    const concurrentRes = await fetch(`${apiBase}/attendance/check-in`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-user-id': fixture.frontDeskId,
        'x-gym-id': fixture.gymId,
      },
      body: JSON.stringify({
        memberId: fixture.memberDoubleId,
        branchId: fixture.b1Id,
        method: 'MANUAL',
      }),
    });
    expect(concurrentRes.status).toBe(201);

    await checkInBtn.click();
    await expect(page.getByText(/Already checked in at/i)).toBeVisible();
    await page.getByRole('button', { name: 'Check out' }).first().click();
    await expect(page.getByText(/Already checked in at/i)).toHaveCount(0);
    await expect(searchInput).toHaveValue('');
    await expect(searchInput).toBeFocused();
  });

  test('FRONT_DESK: inactive member is blocked from checking in', async ({ page }) => {
    await signInAsDevUser(page, webBase, fixture.frontDeskId);
    await page.goto(`${webBase}/dashboard/check-in`);

    await page.getByLabel('Find member').fill('M-CK-INA');
    const inactiveOption = page.getByRole('option', { name: /Sonia Das/ });
    await expect(inactiveOption).toContainText('Inactive');
    await inactiveOption.click();
    await expect(page.getByText('This member is inactive and cannot be checked in.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Check in' })).toHaveCount(0);
  });

  test('FRONT_DESK: expired member warns and succeeds with a one-line override note', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.frontDeskId);
    await page.goto(`${webBase}/dashboard/check-in`);

    await page.getByLabel('Find member').fill('M-CK-EXP');
    const expiredOption = page.getByRole('option', { name: /Karan Malhotra/ });
    await expect(expiredOption).toContainText('Expired');
    await expiredOption.click();

    await expect(page.getByLabel(/One-line note required/)).toBeVisible();
    await page.getByLabel(/One-line note required/).fill('Renewing at counter');
    await page.getByRole('button', { name: 'Check in' }).click();
    await expect(page.getByText(/Karan checked in at/i)).toBeVisible();

    await page
      .locator('li', { hasText: 'Karan Malhotra' })
      .getByRole('button', { name: 'Check out' })
      .click();
    await expect(page.getByText(/Karan checked out/i)).toBeVisible();

    await page.goto(`${webBase}/dashboard/attendance`);
    await page.locator('tbody tr', { hasText: 'Karan Malhotra' }).locator('td').nth(1).click();
    const drawer = page.locator('dialog.side-sheet[open]');
    await expect(drawer.getByText('Renewing at counter')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Save notes' })).toHaveCount(0);
    await drawer.getByRole('button', { name: 'Close panel' }).click();
  });

  test('TRAINER: blocked from overriding expired member check-in', async ({ page }) => {
    await signInAsDevUser(page, webBase, fixture.trainerId);
    await page.goto(`${webBase}/dashboard/check-in`);

    await page.getByLabel('Find member').fill('M-CK-EXP');
    await page.getByRole('option', { name: /Karan Malhotra/ }).click();
    await expect(page.getByText(/Cannot check in without an active plan/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Check in' })).toHaveCount(0);
  });

  test('Keyboard flow: type, ArrowDown, Enter, Enter completes check-in with no mouse', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.frontDeskId);
    await page.goto(`${webBase}/dashboard/check-in`);

    const searchInput = page.getByLabel('Find member');
    await expect(searchInput).toBeFocused();

    await page.keyboard.type('M-CK-KEY');
    await expect(page.getByRole('option', { name: /Kiran Patel/ })).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Check in' })).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page.getByText(/Kiran checked in at/i)).toBeVisible();
    await expect(searchInput).toHaveValue('');
    await expect(searchInput).toBeFocused();

    await page
      .locator('li', { hasText: 'Kiran Patel' })
      .getByRole('button', { name: 'Check out' })
      .click();
    await expect(page.getByText(/Kiran checked out/i)).toBeVisible();
  });

  test('Branch-scoped MANAGER: sees only own branch in station and history and can edit notes', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.branchManagerId);

    await page.goto(`${webBase}/dashboard/check-in`);
    await expect(page.locator('select[name="stationBranch"]')).toBeDisabled();
    await page.getByLabel('Find member').fill('M-CK-B2');
    await expect(page.getByText(/No matching members found/)).toBeVisible();
    await expect(page.locator('li', { hasText: 'Dev Nair' })).toHaveCount(0);

    await page.goto(`${webBase}/dashboard/attendance`);
    await expect(page.locator('select[name="branch"]')).toHaveCount(0);
    await expect(page.getByText('Dev Nair')).toHaveCount(0);

    await page.locator('tbody tr', { hasText: 'Kiran Patel' }).first().locator('td').nth(1).click();
    const drawer = page.locator('dialog.side-sheet[open]');
    await expect(drawer).toBeVisible();
    await drawer.getByLabel('Notes').fill('Verified by branch manager');
    await drawer.getByRole('button', { name: 'Save notes' }).click();
    await expect(drawer).not.toBeVisible();
    await expect(page.getByText('Verified by branch manager')).toBeVisible();
  });

  test('Attendance history filters (date, still inside, method) survive page refresh', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/attendance`);

    await page.getByLabel('From date').fill('2026-11-24');
    await page.getByLabel('To date').fill('2026-11-24');
    await page.getByLabel('Method').selectOption('QR_CODE');
    await expect(page).toHaveURL(/from=2026-11-24/);
    await expect(page).toHaveURL(/to=2026-11-24/);
    await expect(page).toHaveURL(/method=QR_CODE/);
    await expect(page.getByText('Morning QR pass')).toBeVisible();

    await page.reload();
    await expect(page.getByLabel('From date')).toHaveValue('2026-11-24');
    await expect(page.getByLabel('To date')).toHaveValue('2026-11-24');
    await expect(page.getByLabel('Method')).toHaveValue('QR_CODE');
    await expect(page.getByText('Morning QR pass')).toBeVisible();

    await page.getByRole('button', { name: 'All dates' }).click();
    await page.getByLabel('Method').selectOption('BIOMETRIC');
    await page.getByLabel('Still inside').check();
    await expect(page).toHaveURL(/openOnly=true/);
    await expect(page.getByRole('link', { name: 'Dev Nair' })).toBeVisible();

    await page.reload();
    await expect(page.getByLabel('Method')).toHaveValue('BIOMETRIC');
    await expect(page.getByLabel('Still inside')).toBeChecked();
    await expect(page.getByRole('link', { name: 'Dev Nair' })).toBeVisible();
  });

  test('Member detail Attendance tab View all filters attendance history by member', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/members/${fixture.memberActiveId}`);
    await page.getByRole('tab', { name: 'Attendance' }).click();
    await page.getByRole('link', { name: 'View all' }).click();

    await expect(page).toHaveURL(/\/dashboard\/attendance\?member=M-CK-ACT/);
    await expect(page.getByText('Member: M-CK-ACT')).toBeVisible();
    await expect(page.getByText('Morning QR pass')).toBeVisible();
  });

  test('MEMBER role is redirected to /dashboard from /check-in and /attendance', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.memberUserId);
    await page.goto(`${webBase}/dashboard/check-in`);
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto(`${webBase}/dashboard/attendance`);
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});
