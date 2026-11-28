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

const AUTH_SECRET = 'pw_step9_nextauth_secret_at_least_32_characters_long';
const API_JWT_SECRET = 'pw_step9_api_jwt_secret_at_least_32_characters_long';

interface RoleFixture {
  orgId: string;
  gymId: string;
  branchId: string;
  ownerId: string;
  frontDeskId: string;
  trainerUserId: string;
  memberUserId: string;
}

function runAdminNode<T>(script: string, extraEnv: Record<string, string> = {}): T {
  const stdout = execFileSync('node', ['-e', script], {
    cwd: DB_DIR,
    env: { ...process.env, PW_ADMIN_URL: STAGING_ADMIN_URL, ...extraEnv },
    encoding: 'utf8',
  });
  return JSON.parse(stdout.trim() || 'null') as T;
}

function seedOrphanOrg(ts: number, email: string): string {
  return runAdminNode<string>(
    `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    (async () => {
      await prisma.$connect();
      const org = await prisma.organization.create({
        data: {
          name: 'PW S9 Orphan Org',
          slug: 'pw-s9-orphan-' + process.env.PW_TS,
          email: process.env.PW_ORPHAN_EMAIL,
        },
      });
      process.stdout.write(JSON.stringify(org.id));
      await prisma.$disconnect();
    })();
  `,
    { PW_TS: String(ts), PW_ORPHAN_EMAIL: email },
  );
}

function seedRoleHomeFixture(ts: number): RoleFixture {
  return runAdminNode<RoleFixture>(
    `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    (async () => {
      await prisma.$connect();
      const ts = process.env.PW_TS;
      const org = await prisma.organization.create({
        data: { name: 'PW S9 Roles Org', slug: 'pw-s9-roles-org-' + ts, email: 'pw-s9-roles-org-' + ts + '@test.com' },
      });
      const [owner, frontDesk, trainerUser, memberUser] = await Promise.all([
        prisma.user.create({ data: { organizationId: org.id, name: 'S9 Owner', email: 'pw-s9-own-' + ts + '@test.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'S9 FrontDesk', email: 'pw-s9-fd-' + ts + '@test.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'S9 Trainer', email: 'pw-s9-trn-' + ts + '@test.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'S9 Member', email: 'pw-s9-mem-' + ts + '@test.com' } }),
      ]);
      const gym = await prisma.gym.create({
        data: {
          organizationId: org.id,
          name: 'PW Role Home Club ' + ts,
          slug: 'pw-s9-roles-gym-' + ts,
          status: 'ACTIVE',
          currency: 'INR',
          timezone: 'Asia/Kolkata',
        },
      });
      const branch = await prisma.branch.create({
        data: { gymId: gym.id, name: 'Main Branch', slug: 'pw-s9-main-' + ts },
      });
      await prisma.userGymAccess.createMany({
        data: [
          { userId: owner.id, gymId: gym.id, branchId: null, role: 'OWNER' },
          { userId: frontDesk.id, gymId: gym.id, branchId: branch.id, role: 'FRONT_DESK' },
          { userId: trainerUser.id, gymId: gym.id, branchId: branch.id, role: 'TRAINER' },
          { userId: memberUser.id, gymId: gym.id, branchId: null, role: 'MEMBER' },
        ],
      });
      const member = await prisma.member.create({
        data: {
          gymId: gym.id,
          branchId: branch.id,
          memberCode: 'M-900',
          firstName: 'Kiran',
          lastName: 'Rao',
          phone: '+919900099000',
          status: 'ACTIVE',
        },
      });
      const trainer = await prisma.trainer.create({
        data: {
          gymId: gym.id,
          userId: trainerUser.id,
          trainerCode: 'TRN-900',
          firstName: 'S9',
          lastName: 'Trainer',
          status: 'ACTIVE',
        },
      });
      await prisma.trainerAssignment.create({
        data: {
          trainerId: trainer.id,
          memberId: member.id,
          startDate: new Date(),
          status: 'ACTIVE',
          notes: 'Morning strength program',
        },
      });
      await prisma.attendanceRecord.create({
        data: {
          gymId: gym.id,
          branchId: branch.id,
          memberId: member.id,
          checkInTime: new Date(),
          method: 'MANUAL',
        },
      });
      process.stdout.write(JSON.stringify({
        orgId: org.id,
        gymId: gym.id,
        branchId: branch.id,
        ownerId: owner.id,
        frontDeskId: frontDesk.id,
        trainerUserId: trainerUser.id,
        memberUserId: memberUser.id,
      }));
      await prisma.$disconnect();
    })();
  `,
    { PW_TS: String(ts) },
  );
}

function queryPartialRowsForEmail(email: string, gymName: string) {
  return runAdminNode<{
    users: number;
    orgs: number;
    gyms: number;
    branches: number;
  }>(
    `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    (async () => {
      await prisma.$connect();
      const [users, orgs, gyms, branches] = await Promise.all([
        prisma.user.count({ where: { email: process.env.PW_EMAIL } }),
        prisma.organization.count({ where: { email: process.env.PW_EMAIL } }),
        prisma.gym.count({ where: { name: process.env.PW_GYM } }),
        prisma.branch.count({ where: { gym: { name: process.env.PW_GYM } } }),
      ]);
      process.stdout.write(JSON.stringify({ users, orgs, gyms, branches }));
      await prisma.$disconnect();
    })();
  `,
    { PW_EMAIL: email, PW_GYM: gymName },
  );
}

function cleanupStep9Data(emails: string[], roleFixture: RoleFixture | undefined, orphanOrgId?: string) {
  runAdminNode<null>(
    `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    const payload = JSON.parse(process.env.PW_CLEANUP);
    (async () => {
      await prisma.$connect();
      const users = payload.emails.length
        ? await prisma.user.findMany({
            where: { email: { in: payload.emails } },
            select: { id: true, organizationId: true },
          })
        : [];
      const userIds = users.map((u) => u.id);
      const orgIdSet = new Set([
        ...users.map((u) => u.organizationId).filter(Boolean),
        ...(payload.roleOrgId ? [payload.roleOrgId] : []),
        ...(payload.orphanOrgId ? [payload.orphanOrgId] : []),
      ]);
      const orgIds = Array.from(orgIdSet);
      const gyms = orgIds.length
        ? await prisma.gym.findMany({ where: { organizationId: { in: orgIds } }, select: { id: true } })
        : [];
      const gymIds = gyms.map((g) => g.id);

      await prisma.$executeRawUnsafe('ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;');
      try {
        if (orgIds.length || userIds.length || gymIds.length) {
          await prisma.auditLog.deleteMany({
            where: {
              OR: [
                ...(orgIds.length ? [{ organizationId: { in: orgIds } }] : []),
                ...(userIds.length ? [{ userId: { in: userIds } }] : []),
                ...(gymIds.length ? [{ gymId: { in: gymIds } }] : []),
              ],
            },
          });
        }
        if (gymIds.length) {
          await prisma.attendanceRecord.deleteMany({ where: { gymId: { in: gymIds } } });
          await prisma.trainerAssignment.deleteMany({ where: { trainer: { gymId: { in: gymIds } } } });
          await prisma.trainer.deleteMany({ where: { gymId: { in: gymIds } } });
          await prisma.member.deleteMany({ where: { gymId: { in: gymIds } } });
          await prisma.membershipPlanVersion.deleteMany({ where: { plan: { gymId: { in: gymIds } } } });
          await prisma.membershipPlan.deleteMany({ where: { gymId: { in: gymIds } } });
          await prisma.memberInvoiceSequence.deleteMany({ where: { gymId: { in: gymIds } } });
          await prisma.userGymAccess.deleteMany({ where: { gymId: { in: gymIds } } });
          await prisma.branch.deleteMany({ where: { gymId: { in: gymIds } } });
          await prisma.gym.deleteMany({ where: { id: { in: gymIds } } });
        }
        if (orgIds.length) {
          await prisma.user.deleteMany({ where: { organizationId: { in: orgIds } } });
          await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
        }
      } finally {
        await prisma.$executeRawUnsafe('ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable;');
      }
      await prisma.$disconnect();
    })();
  `,
    {
      PW_CLEANUP: JSON.stringify({
        emails,
        roleOrgId: roleFixture?.orgId ?? null,
        orphanOrgId: orphanOrgId ?? null,
      }),
    },
  );
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address() as AddressInfo;
      srv.close(() => resolve(addr.port));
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

async function signInAsDevUserById(page: Page, webBase: string, userId: string): Promise<void> {
  await page.goto(`${webBase}/login`);
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(`${webBase}/login`);

  const selectEl = page.locator('#dev-user-select');
  await expect(selectEl).toBeVisible();
  if ((await selectEl.locator(`option[value="${userId}"]`).count()) > 0) {
    await selectEl.selectOption(userId);
  } else {
    const fallbackInput = page.locator('#dev-user-id');
    await fallbackInput.fill(userId);
  }

  const authMePromise = page.waitForResponse(
    (res) => res.url().includes('/api/v1/auth/me') && res.status() === 200,
  );
  await page.getByRole('button', { name: 'Continue to workspace' }).click();
  await authMePromise;
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.describe.serial('Step 9 Onboarding & Role-Aware Dashboard Home E2E', () => {
  const ts = Date.now();
  const devDistDir = `.next-pw-s9-dev-${ts}`;
  const jwtDistDir = `.next-pw-s9-jwt-${ts}`;
  const ownerEmail = `onb-pw-main-${ts}@test.com`;
  const orphanEmail = `onb-pw-orphan-${ts}@test.com`;
  const simErrorEmail = `onb-pw-simerr-${ts}@test.com`;
  const createdEmails: string[] = [ownerEmail, orphanEmail, simErrorEmail];

  let orphanOrgId: string | undefined;
  let roleFixture: RoleFixture | undefined;

  let devApiProc: ChildProcessWithoutNullStreams | undefined;
  let devWebProc: ChildProcessWithoutNullStreams | undefined;
  let devWebBase = '';
  let devApiBase = '';

  let jwtApiProc: ChildProcessWithoutNullStreams | undefined;
  let jwtWebProc: ChildProcessWithoutNullStreams | undefined;
  let jwtWebBase = '';
  let jwtApiBase = '';

  test.beforeAll(async () => {
    orphanOrgId = seedOrphanOrg(ts, orphanEmail);
    roleFixture = seedRoleHomeFixture(ts);

    const [devApiPort, devWebPort, jwtApiPort, jwtWebPort] = await Promise.all([
      findFreePort(),
      findFreePort(),
      findFreePort(),
      findFreePort(),
    ]);

    devWebBase = `http://127.0.0.1:${devWebPort}`;
    devApiBase = `http://127.0.0.1:${devApiPort}`;
    jwtWebBase = `http://127.0.0.1:${jwtWebPort}`;
    jwtApiBase = `http://127.0.0.1:${jwtApiPort}`;

    devApiProc = spawn('node', ['dist/main.js'], {
      cwd: API_DIR,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: String(devApiPort),
        AUTH_MODE: 'dev',
        DEV_AUTH: 'true',
        DATABASE_URL: STAGING_RUNTIME_URL,
        ADMIN_DATABASE_URL: STAGING_ADMIN_URL,
        ALLOWED_ORIGINS: devWebBase,
      },
    });

    jwtApiProc = spawn('node', ['dist/main.js'], {
      cwd: API_DIR,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: String(jwtApiPort),
        AUTH_MODE: 'jwt',
        DEV_AUTH: 'false',
        AUTH_JWT_SECRET: API_JWT_SECRET,
        GOOGLE_CLIENT_ID: 'pw-step9-client.apps.googleusercontent.com',
        DATABASE_URL: STAGING_RUNTIME_URL,
        ADMIN_DATABASE_URL: STAGING_ADMIN_URL,
        ALLOWED_ORIGINS: jwtWebBase,
      },
    });

    await Promise.all([
      waitForHttp(`${devApiBase}/api/v1/health`),
      waitForHttp(`${jwtApiBase}/api/v1/health`),
    ]);

    const devNextEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'production',
      NEXT_DIST_DIR: devDistDir,
      PORT: String(devWebPort),
      NEXT_PUBLIC_API_URL: `${devWebBase}/api/v1`,
      API_INTERNAL_URL: devApiBase,
      NEXT_PUBLIC_AUTH_MODE: 'dev',
      NEXT_PUBLIC_DEV_AUTH: 'true',
      NEXT_PUBLIC_DEV_USERS: '',
    };

    const jwtNextEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'production',
      NEXT_DIST_DIR: jwtDistDir,
      PORT: String(jwtWebPort),
      NEXT_PUBLIC_API_URL: `${jwtWebBase}/api/v1`,
      API_INTERNAL_URL: jwtApiBase,
      NEXT_PUBLIC_AUTH_MODE: 'google',
      NEXT_PUBLIC_DEV_AUTH: 'false',
      AUTH_SECRET,
      AUTH_API_JWT_SECRET: API_JWT_SECRET,
      AUTH_GOOGLE_ID: 'pw-step9-client.apps.googleusercontent.com',
      AUTH_GOOGLE_SECRET: 'pw-step9-client-secret',
    };

    execFileSync('pnpm', ['exec', 'next', 'build'], { cwd: WEB_DIR, env: devNextEnv, stdio: 'pipe' });
    execFileSync('pnpm', ['exec', 'next', 'build'], { cwd: WEB_DIR, env: jwtNextEnv, stdio: 'pipe' });

    devWebProc = spawn('pnpm', ['exec', 'next', 'start', '-p', String(devWebPort), '-H', '127.0.0.1'], {
      cwd: WEB_DIR,
      env: devNextEnv,
    });
    jwtWebProc = spawn('pnpm', ['exec', 'next', 'start', '-p', String(jwtWebPort), '-H', '127.0.0.1'], {
      cwd: WEB_DIR,
      env: jwtNextEnv,
    });

    await Promise.all([waitForHttp(`${devWebBase}/login`), waitForHttp(`${jwtWebBase}/login`)]);
  });

  test.afterAll(async () => {
    await Promise.all([
      stopChild(devWebProc),
      stopChild(devApiProc),
      stopChild(jwtWebProc),
      stopChild(jwtApiProc),
    ]);
    rmSync(path.join(WEB_DIR, devDistDir), { recursive: true, force: true });
    rmSync(path.join(WEB_DIR, jwtDistDir), { recursive: true, force: true });
    cleanupStep9Data(createdEmails, roleFixture, orphanOrgId);
  });

  test('New owner completes wizard, sees 1 gym and 1 branch in switcher, 4 checklist items, and no jargon', async ({
    page,
  }) => {
    await page.goto(`${devWebBase}/login`);
    await page.evaluate(() => window.localStorage.clear());

    await page.getByRole('link', { name: 'Create test gym' }).click();
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByRole('heading', { name: 'Set up your gym' })).toBeVisible();

    await page.locator('#onboarding-owner-name').fill('Rohan Kulkarni');
    await page.locator('#onboarding-owner-email').fill(ownerEmail);
    await page.locator('#onboarding-phone').fill('+919876543210');
    await page.getByRole('button', { name: 'Next' }).click();

    await expect(page.getByRole('heading', { name: 'Step 2: About your gym' })).toBeVisible();
    await page.locator('#onboarding-gym-name').fill(`Apex Barbell ${ts}`);
    await page.locator('#onboarding-gym-address').fill('22 Church Street');
    await page.locator('#onboarding-gym-city').fill('Bengaluru');
    await page.getByRole('button', { name: 'Next' }).click();

    await expect(page.getByRole('heading', { name: 'Step 3: First branch' })).toBeVisible();
    await expect(page.locator('#onboarding-branch-name')).toHaveValue('Main branch');
    await expect(page.getByLabel('Same as gym address')).toBeChecked();
    await page.getByRole('button', { name: 'Next' }).click();

    await expect(page.getByRole('heading', { name: 'Confirm your setup' })).toBeVisible();
    await expect(page.locator('dl')).toContainText('Rohan Kulkarni');
    await expect(page.locator('dl')).toContainText(ownerEmail);
    await expect(page.locator('dl')).toContainText(`Apex Barbell ${ts}`);
    await expect(page.locator('dl')).toContainText('Main branch');

    const regPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/onboarding/dev-register') && res.status() === 201,
    );
    await page.getByRole('button', { name: 'Create my gym' }).click();
    await regPromise;

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText(`Welcome! Apex Barbell ${ts} is ready.`)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    await expect(page.getByText(`Apex Barbell ${ts} · Owner · All branches`)).toBeVisible();

    const gymSelect = page.locator('select[name="activeGym"]');
    const branchSelect = page.locator('select[name="activeBranch"]');
    await expect(gymSelect.locator('option')).toHaveCount(1);
    await expect(gymSelect.locator('option').first()).toContainText(`Apex Barbell ${ts}`);
    await expect(branchSelect.locator('option', { hasText: 'Main branch' })).toBeAttached();

    // 4 open checklist items + 5 stat cards (UI count matches GET /onboarding/status)
    const checklistCard = page.getByText(`Get started with Apex Barbell ${ts}`);
    await expect(checklistCard).toBeVisible();
    await expect(page.locator('[data-checklist-item]')).toHaveCount(4);
    await expect(page.getByText('0 of 4 completed')).toBeVisible();
    for (const key of ['hasPlan', 'hasMember', 'hasStaff', 'hasCheckIn']) {
      await expect(page.locator(`[data-checklist-item="${key}"]`)).toHaveAttribute(
        'data-done',
        'false',
      );
    }

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/\b(Neon|Sanity|Tenant|Provider)\b/i);
    await expect(page.getByText('Total registered members')).toBeVisible();
    await expect(page.getByText('Active subscriptions')).toBeVisible();
    await expect(page.getByText('Inside now')).toBeVisible();
    await expect(page.getByText('Billed this month')).toBeVisible();
    await expect(page.getByText('Outstanding')).toBeVisible();
  });

  test('Wizard Back and Next keep all typed values across steps', async ({ page }) => {
    await page.goto(`${devWebBase}/onboarding`);
    await page.evaluate(() => window.localStorage.clear());
    await page.goto(`${devWebBase}/onboarding`);

    await page.locator('#onboarding-owner-name').fill('Preserve Name');
    await page.locator('#onboarding-owner-email').fill(`onb-pw-preserve-${ts}@test.com`);
    await page.locator('#onboarding-phone').fill('+919911223344');
    await page.getByRole('button', { name: 'Next' }).click();

    await page.locator('#onboarding-gym-name').fill(`Preserve Gym ${ts}`);
    await page.locator('#onboarding-gym-address').fill('18 Marine Lines');
    await page.locator('#onboarding-gym-city').fill('Mumbai');
    await page.locator('#onboarding-currency').selectOption('USD');
    await page.getByRole('button', { name: 'Next' }).click();

    await page.locator('#onboarding-branch-name').fill('Andheri West');
    await page.getByLabel('Same as gym address').uncheck();
    await page.locator('#onboarding-branch-address').fill('9 Link Road, Mumbai');

    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.locator('#onboarding-gym-name')).toHaveValue(`Preserve Gym ${ts}`);
    await expect(page.locator('#onboarding-currency')).toHaveValue('USD');

    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.locator('#onboarding-owner-name')).toHaveValue('Preserve Name');
    await expect(page.locator('#onboarding-phone')).toHaveValue('+919911223344');

    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('#onboarding-branch-name')).toHaveValue('Andheri West');
    await expect(page.getByLabel('Same as gym address')).not.toBeChecked();
    await expect(page.locator('#onboarding-branch-address')).toHaveValue('9 Link Road, Mumbai');
  });

  test('Existing email shows "Please sign in instead." message', async ({ page }) => {
    await page.goto(`${devWebBase}/onboarding`);
    await page.evaluate(() => window.localStorage.clear());
    await page.goto(`${devWebBase}/onboarding`);

    await page.locator('#onboarding-owner-name').fill('Duplicate User');
    await page.locator('#onboarding-owner-email').fill(ownerEmail);
    await page.locator('#onboarding-phone').fill('+919876543210');
    await page.getByRole('button', { name: 'Next' }).click();

    await page.locator('#onboarding-gym-name').fill('Duplicate Attempt Gym');
    await page.locator('#onboarding-gym-address').fill('10 MG Rd');
    await page.locator('#onboarding-gym-city').fill('Pune');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();

    await page.getByRole('button', { name: 'Create my gym' }).click();
    await expect(page.getByText('This email already has an account. Please sign in instead.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Please sign in instead' })).toHaveAttribute(
      'href',
      '/login',
    );
  });

  test('Required field and invalid phone validation errors appear cleanly', async ({ page }) => {
    await page.goto(`${devWebBase}/onboarding`);
    await page.evaluate(() => window.localStorage.clear());
    await page.goto(`${devWebBase}/onboarding`);

    const ownerNameInput = page.locator('#onboarding-owner-name');
    await ownerNameInput.focus();
    await ownerNameInput.blur();
    await expect(page.getByText('Please enter your full name.')).toBeVisible();

    const phoneInput = page.locator('#onboarding-phone');
    await phoneInput.fill('12');
    await phoneInput.blur();
    await expect(page.getByText('Please enter a valid phone number (7 to 20 digits).')).toBeVisible();

    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByRole('heading', { name: 'Step 1: About you' })).toBeVisible();

    await ownerNameInput.fill('Valid Owner');
    await page.locator('#onboarding-owner-email').fill(`onb-pw-val-${ts}@test.com`);
    await phoneInput.fill('+919876543210');
    await page.getByRole('button', { name: 'Next' }).click();

    const gymNameInput = page.locator('#onboarding-gym-name');
    await gymNameInput.focus();
    await gymNameInput.blur();
    await expect(page.getByText('Please enter your gym name.')).toBeVisible();
  });

  test('Failure in the middle leaves zero partial rows in the database', async ({ page }) => {
    await page.goto(`${devWebBase}/onboarding`);
    await page.evaluate(() => window.localStorage.clear());
    await page.goto(`${devWebBase}/onboarding`);

    // 1. Mid-transaction conflict on orphan org email leaves 0 User / Gym / Branch rows
    const rollbackGymName = `Rollback MidTx Gym ${ts}`;
    await page.locator('#onboarding-owner-name').fill('Rollback Tester');
    await page.locator('#onboarding-owner-email').fill(orphanEmail);
    await page.locator('#onboarding-phone').fill('+919876543210');
    await page.getByRole('button', { name: 'Next' }).click();

    await page.locator('#onboarding-gym-name').fill(rollbackGymName);
    await page.locator('#onboarding-gym-address').fill('404 Rollback St');
    await page.locator('#onboarding-gym-city').fill('Chennai');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();

    await page.getByRole('button', { name: 'Create my gym' }).click();
    await expect(page.getByText('This email already has an account. Please sign in instead.')).toBeVisible();

    const partialCounts = queryPartialRowsForEmail(orphanEmail, rollbackGymName);
    expect(partialCounts.users).toBe(0);
    expect(partialCounts.gyms).toBe(0);
    expect(partialCounts.branches).toBe(0);

    // 2. Server 500 during submit stays cleanly on confirm screen with zero partial rows
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'Back' }).click();
    await page.locator('#onboarding-owner-email').fill(simErrorEmail);
    await page.getByRole('button', { name: 'Next' }).click();
    await page.locator('#onboarding-gym-name').fill(`Err500 Gym ${ts}`);
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();

    await page.route('**/api/v1/onboarding/dev-register', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Internal server error' }),
      }),
    );
    await page.getByRole('button', { name: 'Create my gym' }).click();
    await expect(page.getByText('Internal server error')).toBeVisible();

    const simCounts = queryPartialRowsForEmail(simErrorEmail, `Err500 Gym ${ts}`);
    expect(simCounts).toEqual({ users: 0, orgs: 0, gyms: 0, branches: 0 });
  });

  test('Adding a plan and a member marks their checklist items done on /dashboard', async ({
    page,
  }) => {
    const owner = runAdminNode<{ id: string }>(
      `
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
      (async () => {
        await prisma.$connect();
        const user = await prisma.user.findUniqueOrThrow({ where: { email: process.env.PW_EMAIL }, select: { id: true } });
        process.stdout.write(JSON.stringify(user));
        await prisma.$disconnect();
      })();
    `,
      { PW_EMAIL: ownerEmail },
    );

    await signInAsDevUserById(page, devWebBase, owner.id);

    // Add a plan
    await page.goto(`${devWebBase}/dashboard/plans`);
    await page.getByRole('button', { name: 'Add plan' }).click();
    const planDlg = page.locator('dialog[open]').last();
    await expect(planDlg).toBeVisible();
    await planDlg.locator('input[name="name"]').fill(`Starter ${ts}`);
    await planDlg.locator('input[name="durationDays"]').fill('30');
    await planDlg.locator('input[name="price"]').fill('1500');
    await planDlg.getByRole('button', { name: 'Create plan' }).click();
    await expect(planDlg).not.toBeVisible();

    // Add a member
    await page.goto(`${devWebBase}/dashboard/members`);
    await page.getByRole('button', { name: 'Add member' }).click();
    const memberDlg = page.locator('dialog[open]').last();
    await expect(memberDlg).toBeVisible();
    await memberDlg.locator('input[name="memberCode"]').fill('ONB-101');
    await memberDlg.locator('input[name="firstName"]').fill('Diya');
    await memberDlg.locator('input[name="lastName"]').fill('Nair');
    await memberDlg.getByRole('button', { name: 'Create member' }).click();
    await expect(memberDlg).not.toBeVisible();

    // Return to /dashboard and verify hasPlan & hasMember ticked
    await page.goto(`${devWebBase}/dashboard`);
    await expect(page.locator('[data-checklist-item="hasPlan"]')).toHaveAttribute('data-done', 'true');
    await expect(page.locator('[data-checklist-item="hasMember"]')).toHaveAttribute('data-done', 'true');
    await expect(page.locator('[data-checklist-item="hasStaff"]')).toHaveAttribute('data-done', 'false');
    await expect(page.locator('[data-checklist-item="hasCheckIn"]')).toHaveAttribute('data-done', 'false');
    await expect(page.getByText('2 of 4 completed')).toBeVisible();

    // Check in Diya Nair with a one-line override note and confirm hasCheckIn ticks on /dashboard
    await page.goto(`${devWebBase}/dashboard/check-in`);
    await page.getByLabel('Find member').fill('ONB-101');
    await page.getByRole('option', { name: /Diya Nair/ }).click();
    await page.getByLabel(/One-line note required/).fill('First onboarding visit');
    await page.getByRole('button', { name: 'Check in' }).click();
    await expect(page.getByText(/Diya checked in at/i)).toBeVisible();

    await page.goto(`${devWebBase}/dashboard`);
    await expect(page.locator('[data-checklist-item="hasCheckIn"]')).toHaveAttribute('data-done', 'true');
    await expect(page.getByText('3 of 4 completed')).toBeVisible();
  });

  test('Dismissing the get started checklist hides it and stays hidden after refresh', async ({
    page,
  }) => {
    const owner = runAdminNode<{ id: string }>(
      `
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
      (async () => {
        await prisma.$connect();
        const user = await prisma.user.findUniqueOrThrow({ where: { email: process.env.PW_EMAIL }, select: { id: true } });
        process.stdout.write(JSON.stringify(user));
        await prisma.$disconnect();
      })();
    `,
      { PW_EMAIL: ownerEmail },
    );

    await signInAsDevUserById(page, devWebBase, owner.id);

    const dismissBtn = page.getByRole('button', { name: 'Dismiss get started checklist' });
    await expect(dismissBtn).toBeVisible();
    await dismissBtn.click();
    await expect(page.getByText(`Get started with Apex Barbell ${ts}`)).not.toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    await expect(page.getByText(`Apex Barbell ${ts} · Owner · All branches`)).toBeVisible();
    await expect(page.getByText(`Get started with Apex Barbell ${ts}`)).not.toBeVisible();
  });

  test('AUTH_MODE=jwt blocks dev-register (404), and Google mode keeps id_token in memory only', async ({
    page,
  }) => {
    // 1. Direct API check in JWT mode returns 404
    const devRouteRes = await fetch(`${jwtApiBase}/api/v1/onboarding/dev-register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `onb-pw-jwtblk-${ts}@test.com`,
        ownerName: 'Blocked Owner',
        gymName: 'Blocked Gym',
        phone: '+919876543210',
        address: '10 Main Rd',
        city: 'Delhi',
      }),
    });
    expect(devRouteRes.status).toBe(404);

    // 2. Google mode /login shows "Continue with Google" and "Register your gym" (not dev login)
    await page.goto(`${jwtWebBase}/login`);
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Register your gym' })).toHaveAttribute(
      'href',
      '/onboarding',
    );
    await expect(page.getByRole('link', { name: 'Create test gym' })).toHaveCount(0);

    // 3. Simulate "No account found" OAuth handoff -> holds id_token in memory only, lost on refresh
    let servePendingSession = true;
    await page.route('**/api/auth/session', (route) => {
      if (servePendingSession) {
        servePendingSession = false;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            error: 'No account found for this email. Ask your gym owner to add you.',
            pendingOnboarding: {
              idToken: 'mock-in-memory-id-token',
              email: `google-new-${ts}@test.com`,
              name: 'Google New Owner',
            },
            expires: new Date(Date.now() + 60_000).toISOString(),
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(null),
      });
    });

    await page.goto(`${jwtWebBase}/login`);
    await expect(page.getByText(`No account found for google-new-${ts}@test.com`)).toBeVisible();

    const storedTokens = await page.evaluate(() => ({
      ls: JSON.stringify(window.localStorage),
      ss: JSON.stringify(window.sessionStorage),
    }));
    expect(storedTokens.ls).not.toContain('mock-in-memory-id-token');
    expect(storedTokens.ss).not.toContain('mock-in-memory-id-token');

    await page.getByRole('link', { name: 'Register your gym' }).first().click();
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByText(`google-new-${ts}@test.com`)).toBeVisible();
    await expect(page.locator('#onboarding-owner-name')).toHaveValue('Google New Owner');

    // Refresh clears in-memory id_token and prompts "Continue with Google" again
    await page.reload();
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  });

  test('Role-aware home shows Front Desk shortcuts & Trainer assignments without owner stats', async ({
    page,
  }) => {
    if (!roleFixture) throw new Error('Role fixture missing');

    // Front desk home
    await signInAsDevUserById(page, devWebBase, roleFixture.frontDeskId);
    await expect(page.getByText('Front-desk shortcuts')).toBeVisible();
    await expect(page.getByText('Inside now')).toBeVisible();
    await expect(page.getByRole('link', { name: /Check-in desk/ })).toBeVisible();
    await expect(page.getByText('Get started with')).toHaveCount(0);
    await expect(page.getByText('Billed this month')).toHaveCount(0);
    await expect(page.getByText('Outstanding')).toHaveCount(0);

    // Trainer home
    await signInAsDevUserById(page, devWebBase, roleFixture.trainerUserId);
    await expect(page.getByText('Your active assignments')).toBeVisible();
    await expect(page.getByText('Kiran Rao')).toBeVisible();
    await expect(page.getByText('(M-900)')).toBeVisible();
    await expect(page.getByText('Get started with')).toHaveCount(0);
    await expect(page.getByText('Billed this month')).toHaveCount(0);

    // Member home
    await signInAsDevUserById(page, devWebBase, roleFixture.memberUserId);
    await expect(page.getByRole('heading', { name: /Welcome to PW Role Home Club/ })).toBeVisible();
    await expect(page.getByText('Billed this month')).toHaveCount(0);
  });
});
