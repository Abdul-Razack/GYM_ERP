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

const AUTH_SECRET = 'pw_step11_nextauth_secret_at_least_32_characters';
const API_JWT_SECRET = 'pw_step11_api_jwt_secret_at_least_32_characters';
const PROVIDER_ENCRYPTION_KEY =
  'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

interface ContentFixture {
  ts: number;
  orgId: string;
  superAdminId: string;
  ownerId: string;
  branchManagerId: string;
  trainerId: string;
  frontDeskId: string;
  memberUserId: string;
  gymAId: string;
  gymAName: string;
  gymBId: string;
  gymBName: string;
  gymNoConnId: string;
  gymNoConnName: string;
  gymBadSanityId: string;
  gymBadSanityName: string;
  branchA1Id: string;
  branchA1Name: string;
  branchA2Id: string;
  branchA2Name: string;
  projectA: string;
  projectB: string;
  datasetA: string;
  datasetB: string;
  secretTokenA: string;
  secretTokenB: string;
  failAuthToken: string;
}

function runAdminNode<T>(script: string, extraEnv: Record<string, string> = {}): T {
  const stdout = execFileSync('node', ['-e', script], {
    cwd: DB_DIR,
    env: { ...process.env, PW_ADMIN_URL: STAGING_ADMIN_URL, ...extraEnv },
    encoding: 'utf8',
  });
  return JSON.parse(stdout.trim() || 'null') as T;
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
      // retry until timeout
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function stopChild(child?: ChildProcessWithoutNullStreams): Promise<void> {
  if (!child || child.killed) return Promise.resolve();
  return new Promise((resolve) => {
    child.once('exit', () => resolve());
    child.kill('SIGTERM');
    setTimeout(() => resolve(), 3_000);
  });
}

function formatIstDateTimeLocal(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map = new Map(parts.map((part) => [part.type, part.value]));
  const hour = map.get('hour') === '24' ? '00' : (map.get('hour') ?? '00');
  return `${map.get('year')}-${map.get('month')}-${map.get('day')}T${hour}:${map.get('minute')}`;
}

async function signInAsUser(page: Page, webBase: string, userId: string): Promise<void> {
  await page.context().clearCookies();
  await page.goto(`${webBase}/login`);
  await page.evaluate(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.goto(`${webBase}/login`);
  const select = page.locator('#dev-user-select');
  await expect(select).toBeVisible({ timeout: 15_000 });
  if ((await select.locator(`option[value="${userId}"]`).count()) > 0) {
    await select.selectOption(userId);
  } else {
    await page.locator('#dev-user-id').fill(userId);
  }
  await page.getByRole('button', { name: 'Continue to workspace' }).click();
  await expect(page).not.toHaveURL(/\/login$/, { timeout: 15_000 });
}

async function selectActiveGym(page: Page, gymId: string, expectedGymName: string): Promise<void> {
  const gymSwitcher = page.getByRole('combobox', { name: 'Select active gym' });
  await expect(gymSwitcher).toBeVisible({ timeout: 15_000 });
  if ((await gymSwitcher.inputValue()) !== gymId) {
    await gymSwitcher.selectOption(gymId);
  }
  await expect(gymSwitcher).toHaveValue(gymId);
  await expect(page.getByRole('main')).toContainText(expectedGymName, { timeout: 15_000 });
}

test.describe('Step 11 - Content (Exercise Library, Workout Plans, Announcements)', () => {
  test.describe.configure({ mode: 'serial' });

  const ts = Date.now();
  const distDir = `.next-pw-content-${ts}`;

  let fixture: ContentFixture;
  let apiProc: ChildProcessWithoutNullStreams | undefined;
  let webProc: ChildProcessWithoutNullStreams | undefined;
  let apiBase = '';
  let webBase = '';

  const exercise1Name = `Goblet Squat ${ts}`;
  const exercise2Name = `Bench Press ${ts}`;
  const exercise3Name = `Plank Hold ${ts}`;
  const planName = `Full Body Starter ${ts}`;
  const copiedPlanName = `${planName} (copy)`;
  const announcementTitle = `Monsoon Offer ${ts}`;
  const announcementEditedTitle = `Updated Monsoon Notice ${ts}`;

  test.beforeAll(async () => {
    fixture = runAdminNode<ContentFixture>(
      `
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
      (async () => {
        await prisma.$connect();
        const ts = Number(process.env.PW_TS);

        const org = await prisma.organization.create({
          data: {
            name: 'S11 Content Org ' + ts,
            slug: 's11-org-' + ts,
            email: 's11-org-' + ts + '@test.com',
          },
        });

        const [
          superAdmin,
          owner,
          branchManager,
          trainer,
          frontDesk,
          memberUser,
        ] = await Promise.all([
          prisma.user.create({
            data: {
              name: 'S11 Super Admin',
              email: 's11-sa-' + ts + '@test.com',
              platformRole: 'SUPER_ADMIN',
              organizationId: null,
            },
          }),
          prisma.user.create({
            data: { organizationId: org.id, name: 'S11 Owner', email: 's11-own-' + ts + '@test.com' },
          }),
          prisma.user.create({
            data: { organizationId: org.id, name: 'S11 Branch Manager', email: 's11-bmgr-' + ts + '@test.com' },
          }),
          prisma.user.create({
            data: { organizationId: org.id, name: 'S11 Trainer', email: 's11-trn-' + ts + '@test.com' },
          }),
          prisma.user.create({
            data: { organizationId: org.id, name: 'S11 FrontDesk', email: 's11-fd-' + ts + '@test.com' },
          }),
          prisma.user.create({
            data: { organizationId: org.id, name: 'S11 Member', email: 's11-mem-' + ts + '@test.com' },
          }),
        ]);

        const gymAName = 'Content Club Alpha ' + ts;
        const gymBName = 'Content Club Beta ' + ts;
        const gymNoConnName = 'No Setup Club ' + ts;
        const gymBadSanityName = 'Broken Content Club ' + ts;

        const [gymA, gymB, gymNoConn, gymBadSanity] = await Promise.all([
          prisma.gym.create({
            data: {
              organizationId: org.id,
              name: gymAName,
              slug: 's11-alpha-' + ts,
              status: 'ACTIVE',
              currency: 'INR',
              timezone: 'Asia/Kolkata',
            },
          }),
          prisma.gym.create({
            data: {
              organizationId: org.id,
              name: gymBName,
              slug: 's11-beta-' + ts,
              status: 'ACTIVE',
              currency: 'INR',
              timezone: 'Asia/Kolkata',
            },
          }),
          prisma.gym.create({
            data: {
              organizationId: org.id,
              name: gymNoConnName,
              slug: 's11-noconn-' + ts,
              status: 'ACTIVE',
              currency: 'INR',
              timezone: 'Asia/Kolkata',
            },
          }),
          prisma.gym.create({
            data: {
              organizationId: org.id,
              name: gymBadSanityName,
              slug: 's11-badsanity-' + ts,
              status: 'ACTIVE',
              currency: 'INR',
              timezone: 'Asia/Kolkata',
            },
          }),
        ]);

        await prisma.memberInvoiceSequence.createMany({
          data: [
            { gymId: gymA.id, currentYear: 2026, lastNumber: 0 },
            { gymId: gymB.id, currentYear: 2026, lastNumber: 0 },
            { gymId: gymNoConn.id, currentYear: 2026, lastNumber: 0 },
            { gymId: gymBadSanity.id, currentYear: 2026, lastNumber: 0 },
          ],
        });

        const branchA1Name = 'Indiranagar Studio';
        const branchA2Name = 'Koramangala Studio';

        const [branchA1, branchA2] = await Promise.all([
          prisma.branch.create({ data: { gymId: gymA.id, name: branchA1Name, slug: 's11-a1-' + ts } }),
          prisma.branch.create({ data: { gymId: gymA.id, name: branchA2Name, slug: 's11-a2-' + ts } }),
          prisma.branch.create({ data: { gymId: gymB.id, name: 'Beta Bandra', slug: 's11-b1-' + ts } }),
          prisma.branch.create({ data: { gymId: gymNoConn.id, name: 'No Setup Branch', slug: 's11-nc1-' + ts } }),
          prisma.branch.create({ data: { gymId: gymBadSanity.id, name: 'Broken Branch', slug: 's11-bs1-' + ts } }),
        ]);

        await prisma.userGymAccess.createMany({
          data: [
            { userId: owner.id, gymId: gymA.id, branchId: null, role: 'OWNER' },
            { userId: owner.id, gymId: gymB.id, branchId: null, role: 'OWNER' },
            { userId: owner.id, gymId: gymNoConn.id, branchId: null, role: 'OWNER' },
            { userId: owner.id, gymId: gymBadSanity.id, branchId: null, role: 'OWNER' },
            { userId: branchManager.id, gymId: gymA.id, branchId: branchA1.id, role: 'MANAGER' },
            { userId: trainer.id, gymId: gymA.id, branchId: branchA1.id, role: 'TRAINER' },
            { userId: frontDesk.id, gymId: gymA.id, branchId: branchA1.id, role: 'FRONT_DESK' },
            { userId: memberUser.id, gymId: gymA.id, branchId: null, role: 'MEMBER' },
          ],
        });

        await prisma.member.create({
          data: {
            gymId: gymA.id,
            branchId: branchA1.id,
            userId: memberUser.id,
            memberCode: 'S11-M1',
            firstName: 'Meera',
            lastName: 'Member',
            status: 'ACTIVE',
          },
        });

        process.stdout.write(JSON.stringify({
          ts,
          orgId: org.id,
          superAdminId: superAdmin.id,
          ownerId: owner.id,
          branchManagerId: branchManager.id,
          trainerId: trainer.id,
          frontDeskId: frontDesk.id,
          memberUserId: memberUser.id,
          gymAId: gymA.id,
          gymAName,
          gymBId: gymB.id,
          gymBName,
          gymNoConnId: gymNoConn.id,
          gymNoConnName,
          gymBadSanityId: gymBadSanity.id,
          gymBadSanityName,
          branchA1Id: branchA1.id,
          branchA1Name,
          branchA2Id: branchA2.id,
          branchA2Name,
          projectA: 's11proj_a_' + ts,
          projectB: 's11proj_b_' + ts,
          datasetA: 'ds_alpha_' + ts,
          datasetB: 'ds_beta_' + ts,
          secretTokenA: 'sk_s11_secret_alpha_' + ts,
          secretTokenB: 'sk_s11_secret_beta_' + ts,
          failAuthToken: 'sk_s11_fail-auth_token_' + ts,
        }));
        await prisma.$disconnect();
      })();
    `,
      { PW_TS: String(ts) },
    );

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
        FAKE_CONTENT_STORE: 'true',
        JWT_SECRET: API_JWT_SECRET,
        DATABASE_URL: STAGING_RUNTIME_URL,
        ADMIN_DATABASE_URL: STAGING_ADMIN_URL,
        ALLOWED_ORIGINS: webBase,
        PROVIDER_ENCRYPTION_KEY,
      },
    });
    await waitForHttp(`http://127.0.0.1:${apiPort}/api/v1/health`);

    // Create encrypted SANITY connections via POST /providers, then mark CONNECTED in DB
    const seedProviders = [
      {
        gymId: fixture.gymAId,
        apiKey: fixture.secretTokenA,
        projectRef: fixture.projectA,
        dataset: fixture.datasetA,
      },
      {
        gymId: fixture.gymBId,
        apiKey: fixture.secretTokenB,
        projectRef: fixture.projectB,
        dataset: fixture.datasetB,
      },
      {
        gymId: fixture.gymBadSanityId,
        apiKey: fixture.failAuthToken,
        projectRef: `s11proj_bad_${ts}`,
        dataset: `ds_bad_${ts}`,
      },
    ];

    const createdIds: string[] = [];
    for (const item of seedProviders) {
      const res = await fetch(`${apiBase}/providers`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-user-id': fixture.ownerId,
          'x-gym-id': item.gymId,
        },
        body: JSON.stringify({
          providerType: 'SANITY',
          apiKey: item.apiKey,
          projectRef: item.projectRef,
          dataset: item.dataset,
        }),
      });
      if (res.status !== 201) {
        throw new Error(`Failed seeding Sanity provider for gym ${item.gymId}: ${res.status}`);
      }
      const created = (await res.json()) as { id: string };
      createdIds.push(created.id);
    }

    runAdminNode<null>(
      `
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
      (async () => {
        await prisma.$connect();
        const ids = JSON.parse(process.env.PW_CONN_IDS);
        await prisma.providerConnection.updateMany({
          where: { id: { in: ids } },
          data: { status: 'CONNECTED', lastTestedAt: new Date() },
        });
        await prisma.$disconnect();
      })();
    `,
      { PW_CONN_IDS: JSON.stringify(createdIds) },
    );

    const nextEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'production',
      NEXT_DIST_DIR: distDir,
      PORT: String(webPort),
      NEXT_PUBLIC_API_URL: `${webBase}/api/v1`,
      API_INTERNAL_URL: `http://127.0.0.1:${apiPort}`,
      NEXTAUTH_URL: webBase,
      NEXTAUTH_SECRET: AUTH_SECRET,
      AUTH_MODE: 'dev',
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
      runAdminNode<null>(
        `
        const { PrismaClient } = require('@prisma/client');
        const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
        (async () => {
          await prisma.$connect();
          const orgId = process.env.PW_ORG_ID;
          const gymIds = JSON.parse(process.env.PW_GYM_IDS);
          const userIds = JSON.parse(process.env.PW_USER_IDS);

          await prisma.$executeRawUnsafe('ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;');
          try {
            await prisma.auditLog.deleteMany({
              where: {
                OR: [
                  { organizationId: orgId },
                  { gymId: { in: gymIds } },
                  { userId: { in: userIds } },
                ],
              },
            });
            await prisma.providerConnection.deleteMany({ where: { gymId: { in: gymIds } } });
            await prisma.member.deleteMany({ where: { gymId: { in: gymIds } } });
            await prisma.memberInvoiceSequence.deleteMany({ where: { gymId: { in: gymIds } } });
            await prisma.userGymAccess.deleteMany({ where: { gymId: { in: gymIds } } });
            await prisma.branch.deleteMany({ where: { gymId: { in: gymIds } } });
            await prisma.gym.deleteMany({ where: { id: { in: gymIds } } });
            await prisma.user.deleteMany({ where: { id: { in: userIds } } });
            await prisma.organization.deleteMany({ where: { id: orgId } });
          } finally {
            await prisma.$executeRawUnsafe('ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable;');
          }
          await prisma.$disconnect();
        })();
      `,
        {
          PW_ORG_ID: fixture.orgId,
          PW_GYM_IDS: JSON.stringify([
            fixture.gymAId,
            fixture.gymBId,
            fixture.gymNoConnId,
            fixture.gymBadSanityId,
          ]),
          PW_USER_IDS: JSON.stringify([
            fixture.superAdminId,
            fixture.ownerId,
            fixture.branchManagerId,
            fixture.trainerId,
            fixture.frontDeskId,
            fixture.memberUserId,
          ]),
        },
      );
    }
  });

  test('1. OWNER creates exercises, builds 2-day 3-exercise workout plan, reorders Up/Down, saves and reloads', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.ownerId);
    await selectActiveGym(page, fixture.gymAId, fixture.gymAName);

    await page.goto(`${webBase}/dashboard/exercises`);
    await expect(page.getByRole('heading', { name: 'Exercise library' })).toBeVisible();

    const createExercise = async (
      name: string,
      muscleGroup: string,
      equipment: string,
      difficulty: string,
    ) => {
      await page.getByRole('button', { name: 'Add exercise' }).click();
      const dialog = page.locator('dialog[open]');
      await expect(dialog).toBeVisible();
      await dialog.getByLabel(/Exercise name/i).fill(name);
      await dialog.getByLabel(/Muscle group/i).selectOption(muscleGroup);
      await dialog.getByLabel(/Difficulty/i).selectOption(difficulty);
      await dialog.getByLabel(/Equipment/i).fill(equipment);
      await dialog.getByRole('button', { name: 'Add exercise' }).click();
      await expect(dialog).not.toBeVisible({ timeout: 10_000 });
      await expect(page.getByRole('table')).toContainText(name);
    };

    await createExercise(exercise1Name, 'LEGS', 'Kettlebell', 'BEGINNER');
    await createExercise(exercise2Name, 'CHEST', 'Barbell', 'INTERMEDIATE');
    await createExercise(exercise3Name, 'CORE', 'Bodyweight', 'BEGINNER');

    await page.goto(`${webBase}/dashboard/workout-plans`);
    await expect(page.getByRole('heading', { name: 'Workout plans' })).toBeVisible();
    await page.getByRole('button', { name: 'Create workout plan' }).click();
    const planDialog = page.locator('dialog[open]');
    await expect(planDialog).toBeVisible();
    await planDialog.getByLabel(/Plan name/i).fill(planName);
    await planDialog.getByLabel(/Goal/i).selectOption('STRENGTH');
    await planDialog.getByLabel(/Difficulty/i).selectOption('BEGINNER');
    await planDialog.getByLabel(/Duration \(weeks\)/i).fill('6');
    await planDialog.getByRole('button', { name: 'Create workout plan' }).click();

    await expect(page).toHaveURL(/\/dashboard\/workout-plans\/.+/, { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: planName })).toBeVisible();

    await page.getByLabel('Day 1 label').fill('Push & Squat');
    await page.getByLabel('Add exercise to Push & Squat').fill(exercise1Name);
    await page.getByRole('button', { name: new RegExp(exercise1Name) }).click();
    await page.getByLabel('Add exercise to Push & Squat').fill(exercise2Name);
    await page.getByRole('button', { name: new RegExp(exercise2Name) }).click();

    await page.getByRole('button', { name: 'Add day' }).click();
    await expect(page.getByLabel('Day 2 label')).toBeVisible();
    await page.getByLabel('Day 2 label').fill('Core Finisher');
    await page.getByLabel('Add exercise to Core Finisher').fill(exercise3Name);
    await page.getByRole('button', { name: new RegExp(exercise3Name) }).click();

    const day0Item0 = page.getByTestId('day-0-item-0');
    await expect(day0Item0).toContainText(exercise1Name);
    await day0Item0.getByLabel('Sets').fill('4');
    await day0Item0.getByLabel('Reps').fill('8');
    await day0Item0.getByLabel('Rest (seconds)').fill('90');
    await day0Item0.getByLabel('Notes').fill('Slow eccentric');

    // Reorder Down then Up via keyboard buttons
    await day0Item0.getByRole('button', { name: new RegExp(`Down.*${exercise1Name}`) }).click();
    await expect(page.getByTestId('day-0-item-0')).toContainText(exercise2Name);
    await expect(page.getByTestId('day-0-item-1')).toContainText(exercise1Name);

    await page
      .getByTestId('day-0-item-1')
      .getByRole('button', { name: new RegExp(`Up.*${exercise1Name}`) })
      .click();
    await expect(page.getByTestId('day-0-item-0')).toContainText(exercise1Name);
    await expect(page.getByTestId('day-0-item-1')).toContainText(exercise2Name);

    await page.getByRole('button', { name: 'Save workout plan' }).click();
    await expect(page.getByText('Workout plan saved.')).toBeVisible();

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByLabel('Day 1 label')).toHaveValue('Push & Squat');
    await expect(page.getByLabel('Day 2 label')).toHaveValue('Core Finisher');
    await expect(page.getByTestId('day-0-item-0')).toContainText(exercise1Name);
    await expect(page.getByTestId('day-0-item-0').getByLabel('Sets')).toHaveValue('4');
    await expect(page.getByTestId('day-0-item-0').getByLabel('Reps')).toHaveValue('8');
    await expect(page.getByTestId('day-0-item-0').getByLabel('Rest (seconds)')).toHaveValue('90');
    await expect(page.getByTestId('day-0-item-0').getByLabel('Notes')).toHaveValue('Slow eccentric');
    await expect(page.getByTestId('day-0-item-1')).toContainText(exercise2Name);
    await expect(page.getByTestId('day-1-item-0')).toContainText(exercise3Name);
  });

  test('2. Duplicate exercise name shows friendly error', async ({ page }) => {
    await signInAsUser(page, webBase, fixture.ownerId);
    await selectActiveGym(page, fixture.gymAId, fixture.gymAName);

    await page.goto(`${webBase}/dashboard/exercises`);
    await expect(page.getByRole('button', { name: 'Add exercise' })).toBeVisible();
    await page.getByRole('button', { name: 'Add exercise' }).click();

    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Exercise name/i).fill(exercise1Name);
    await dialog.getByRole('button', { name: 'Add exercise' }).click();

    await expect(dialog).toContainText(/already exists/i);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  });

  test('3. Deleting an exercise used in a workout plan shows friendly error and Mark inactive works', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.ownerId);
    await selectActiveGym(page, fixture.gymAId, fixture.gymAName);

    await page.goto(`${webBase}/dashboard/exercises`);
    await page.getByRole('row', { name: new RegExp(exercise1Name) }).click();

    const drawer = page.getByRole('dialog', { name: exercise1Name });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Delete' }).click();

    const confirm = page.getByRole('dialog', { name: 'Delete exercise?' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Delete exercise' }).click();

    await expect(drawer).toContainText(
      'This exercise is used in a workout plan. Mark it inactive instead.',
    );
    await drawer.getByRole('button', { name: 'Mark inactive instead' }).click();
    await expect(page.getByText('Exercise marked inactive.')).toBeVisible();
    await expect(page.getByRole('row', { name: new RegExp(exercise1Name) })).toContainText(
      'Inactive',
    );
  });

  test('4. Duplicating a plan creates "<name> (copy)" and Print renders printable sheet', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.ownerId);
    await selectActiveGym(page, fixture.gymAId, fixture.gymAName);

    await page.goto(`${webBase}/dashboard/workout-plans`);
    await page.getByRole('link', { name: planName }).click();
    await expect(page.getByRole('heading', { name: planName })).toBeVisible();

    await page.evaluate(() => {
      const w = window as unknown as { __printCalled?: boolean; print: () => void };
      w.__printCalled = false;
      w.print = () => {
        w.__printCalled = true;
      };
    });
    await page.getByRole('button', { name: 'Print' }).click();
    const printCalled = await page.evaluate(
      () => (window as unknown as { __printCalled?: boolean }).__printCalled === true,
    );
    expect(printCalled).toBe(true);

    await page.emulateMedia({ media: 'print' });
    const printSheet = page.locator('section[aria-label="Printable workout plan"]');
    await expect(printSheet).toBeVisible();
    await expect(printSheet).toContainText(planName);
    await expect(printSheet).toContainText('Push & Squat');
    await expect(printSheet).toContainText(exercise1Name);
    await expect(printSheet).toContainText('4 × 8');
    await expect(printSheet).toContainText('90s');
    await expect(printSheet).toContainText('Slow eccentric');
    await page.emulateMedia({ media: 'screen' });

    await page.getByRole('button', { name: 'Duplicate plan' }).click();
    await expect(page.getByRole('heading', { name: copiedPlanName })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByLabel('Day 1 label')).toHaveValue('Push & Squat');
    await expect(page.getByTestId('day-0-item-0')).toContainText(exercise1Name);
  });

  test('5. Announcements create live item on Dashboard, edit, and expire leaves Dashboard card', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.ownerId);
    await selectActiveGym(page, fixture.gymAId, fixture.gymAName);

    await page.goto(`${webBase}/dashboard/announcements`);
    await page.getByRole('button', { name: 'Add announcement' }).click();

    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Title/i).fill(announcementTitle);
    await dialog.getByLabel(/Type/i).selectOption('OFFER');
    await dialog.getByLabel(/Branch/i).selectOption('ALL');
    const now = Date.now();
    await dialog.getByLabel(/Starts \(Asia\/Kolkata\)/i).fill(
      formatIstDateTimeLocal(new Date(now - 60 * 60 * 1000)),
    );
    await dialog.getByLabel(/Ends \(Asia\/Kolkata\)/i).fill(
      formatIstDateTimeLocal(new Date(now + 48 * 60 * 60 * 1000)),
    );
    await dialog.getByLabel(/Message/i).fill('20% off annual strength memberships this week.');
    await dialog.getByLabel(/Pin announcement to top/i).check();
    await dialog.getByRole('button', { name: 'Publish announcement' }).click();
    await expect(dialog).not.toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('row', { name: new RegExp(announcementTitle) })).toContainText(
      'Live now',
    );

    await page.goto(`${webBase}/dashboard`);
    await expect(page.getByText(announcementTitle)).toBeVisible();

    await page.goto(`${webBase}/dashboard/announcements`);
    await page.getByRole('row', { name: new RegExp(announcementTitle) }).click();
    const drawer = page.getByRole('dialog', { name: announcementTitle });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Edit announcement' }).click();

    const editDialog = page.locator('dialog[open]');
    await expect(editDialog).toBeVisible();
    await editDialog.getByLabel(/Title/i).fill(announcementEditedTitle);
    await editDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(editDialog).not.toBeVisible({ timeout: 10_000 });

    await page.goto(`${webBase}/dashboard`);
    await expect(page.getByText(announcementEditedTitle)).toBeVisible();

    await page.goto(`${webBase}/dashboard/announcements`);
    await page.getByRole('row', { name: new RegExp(announcementEditedTitle) }).click();
    await page.getByRole('dialog', { name: announcementEditedTitle })
      .getByRole('button', { name: 'Edit announcement' })
      .click();

    const expireDialog = page.locator('dialog[open]');
    await expect(expireDialog).toBeVisible();
    await expireDialog.getByLabel(/Starts \(Asia\/Kolkata\)/i).fill(
      formatIstDateTimeLocal(new Date(now - 72 * 60 * 60 * 1000)),
    );
    await expireDialog.getByLabel(/Ends \(Asia\/Kolkata\)/i).fill(
      formatIstDateTimeLocal(new Date(now - 24 * 60 * 60 * 1000)),
    );
    await expireDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(expireDialog).not.toBeVisible({ timeout: 10_000 });

    await page.goto(`${webBase}/dashboard`);
    await expect(page.getByText(announcementEditedTitle)).toHaveCount(0);
  });

  test('6. Announcement end date before start date shows plain validation error', async ({ page }) => {
    await signInAsUser(page, webBase, fixture.ownerId);
    await selectActiveGym(page, fixture.gymAId, fixture.gymAName);

    await page.goto(`${webBase}/dashboard/announcements`);
    await page.getByRole('button', { name: 'Add announcement' }).click();
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();

    const now = Date.now();
    await dialog.getByLabel(/Title/i).fill(`Invalid Window ${ts}`);
    await dialog.getByLabel(/Message/i).fill('Window check.');
    await dialog.getByLabel(/Starts \(Asia\/Kolkata\)/i).fill(
      formatIstDateTimeLocal(new Date(now + 24 * 60 * 60 * 1000)),
    );
    await dialog.getByLabel(/Ends \(Asia\/Kolkata\)/i).fill(
      formatIstDateTimeLocal(new Date(now + 60 * 60 * 1000)),
    );
    await dialog.getByRole('button', { name: 'Publish announcement' }).click();

    await expect(dialog).toContainText('End date must be after start date.');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  });

  test('7. TRAINER can create exercises and workout plans, cannot create announcements', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.trainerId);

    await page.goto(`${webBase}/dashboard/exercises`);
    await expect(page.getByRole('button', { name: 'Add exercise' })).toBeVisible();
    await page.getByRole('button', { name: 'Add exercise' }).click();
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    const trainerExName = `Kettlebell Swing ${ts}`;
    await dialog.getByLabel(/Exercise name/i).fill(trainerExName);
    await dialog.getByLabel(/Muscle group/i).selectOption('FULL_BODY');
    await dialog.getByRole('button', { name: 'Add exercise' }).click();
    await expect(dialog).not.toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('table')).toContainText(trainerExName);

    await page.goto(`${webBase}/dashboard/workout-plans`);
    await expect(page.getByRole('button', { name: 'Create workout plan' })).toBeVisible();

    await page.goto(`${webBase}/dashboard/announcements`);
    await expect(page.getByRole('heading', { name: 'Announcements' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add announcement' })).toHaveCount(0);
    await page.getByRole('row', { name: new RegExp(announcementEditedTitle) }).click();
    const drawer = page.getByRole('dialog', { name: announcementEditedTitle });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Edit announcement' })).toHaveCount(0);
  });

  test('8. FRONT_DESK is read only on all three content screens', async ({ page }) => {
    await signInAsUser(page, webBase, fixture.frontDeskId);

    await page.goto(`${webBase}/dashboard/exercises`);
    await expect(page.getByRole('heading', { name: 'Exercise library' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add exercise' })).toHaveCount(0);
    await page.getByRole('row', { name: new RegExp(exercise2Name) }).click();
    const exDrawer = page.getByRole('dialog', { name: exercise2Name });
    await expect(exDrawer).toBeVisible();
    await expect(exDrawer.getByRole('button', { name: 'Edit exercise' })).toHaveCount(0);
    await expect(exDrawer.getByRole('button', { name: 'Delete' })).toHaveCount(0);
    await exDrawer.getByRole('button', { name: 'Close exercise details' }).click();

    await page.goto(`${webBase}/dashboard/workout-plans`);
    await expect(page.getByRole('button', { name: 'Create workout plan' })).toHaveCount(0);
    await page.getByRole('link', { name: planName }).click();
    await expect(page.getByRole('heading', { name: planName })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save workout plan' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Duplicate plan' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete plan' })).toHaveCount(0);

    await page.goto(`${webBase}/dashboard/announcements`);
    await expect(page.getByRole('heading', { name: 'Announcements' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add announcement' })).toHaveCount(0);
  });

  test('9. Branch-scoped MANAGER sees gym-wide announcements read-only and creates for own branch only', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.branchManagerId);

    await page.goto(`${webBase}/dashboard/announcements`);
    await expect(page.getByRole('row', { name: new RegExp(announcementEditedTitle) })).toBeVisible();

    await page.getByRole('row', { name: new RegExp(announcementEditedTitle) }).click();
    const gymWideDrawer = page.getByRole('dialog', { name: announcementEditedTitle });
    await expect(gymWideDrawer).toBeVisible();
    await expect(gymWideDrawer.getByRole('button', { name: 'Edit announcement' })).toHaveCount(0);
    await expect(gymWideDrawer.getByRole('button', { name: 'Delete' })).toHaveCount(0);
    await gymWideDrawer.getByRole('button', { name: 'Close announcement details' }).click();

    await page.getByRole('button', { name: 'Add announcement' }).click();
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    const branchSelect = dialog.getByLabel(/Branch/i);
    await expect(branchSelect).toBeDisabled();
    await expect(branchSelect).toHaveValue(fixture.branchA1Id);

    const branchTitle = `Branch Mobility Event ${ts}`;
    const now = Date.now();
    await dialog.getByLabel(/Title/i).fill(branchTitle);
    await dialog.getByLabel(/Type/i).selectOption('EVENT');
    await dialog.getByLabel(/Starts \(Asia\/Kolkata\)/i).fill(
      formatIstDateTimeLocal(new Date(now - 30 * 60 * 1000)),
    );
    await dialog.getByLabel(/Ends \(Asia\/Kolkata\)/i).fill(
      formatIstDateTimeLocal(new Date(now + 24 * 60 * 60 * 1000)),
    );
    await dialog.getByLabel(/Message/i).fill('Sunday group warm-up at Indiranagar.');
    await dialog.getByRole('button', { name: 'Publish announcement' }).click();
    await expect(dialog).not.toBeVisible({ timeout: 10_000 });

    const row = page.getByRole('row', { name: new RegExp(branchTitle) });
    await expect(row).toContainText(fixture.branchA1Name);
    await row.click();
    const ownDrawer = page.getByRole('dialog', { name: branchTitle });
    await expect(ownDrawer).toBeVisible();
    await expect(ownDrawer.getByRole('button', { name: 'Edit announcement' })).toBeVisible();
  });

  test('10. MEMBER cannot open Exercises, Workout plans, or Announcements and sidebar hides them', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.memberUserId);
    const navLinks = await page.locator('aside nav a').allTextContents();
    expect(navLinks).not.toContain('Exercises');
    expect(navLinks).not.toContain('Workout plans');
    expect(navLinks).not.toContain('Announcements');

    for (const route of ['exercises', 'workout-plans', 'announcements']) {
      await page.goto(`${webBase}/dashboard/${route}`);
      await expect(page).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
    }
  });

  test('11. Gym without Sanity connection shows friendly empty state, no Add buttons, and dashboard does not crash', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.ownerId);
    await selectActiveGym(page, fixture.gymNoConnId, fixture.gymNoConnName);

    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Announcements' })).toHaveCount(0);

    for (const [route, addBtnName] of [
      ['exercises', 'Add exercise'],
      ['workout-plans', 'Create workout plan'],
      ['announcements', 'Add announcement'],
    ] as const) {
      await page.goto(`${webBase}/dashboard/${route}`);
      await expect(
        page.getByText('Content tools are not set up for your gym yet. Please contact support.'),
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('button', { name: addBtnName })).toHaveCount(0);
      const bodyText = await page.locator('body').innerText();
      expect(bodyText.toLowerCase()).not.toMatch(/\bsanity\b|\bneon\b|\bdataset\b|\btoken\b|\bprovider\b/);
    }
  });

  test('12. Gym isolation: Gym A content cannot be seen in Gym B after switching active gym', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.ownerId);
    await selectActiveGym(page, fixture.gymBId, fixture.gymBName);

    await page.goto(`${webBase}/dashboard/exercises`);
    await expect(page.getByRole('button', { name: 'Add exercise' })).toBeVisible();
    await expect(page.getByText(exercise2Name)).toHaveCount(0);
    await expect(page.getByText('No matching exercises')).toBeVisible();

    const betaExercise = `Beta Battle Ropes ${ts}`;
    await page.getByRole('button', { name: 'Add exercise' }).click();
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Exercise name/i).fill(betaExercise);
    await dialog.getByLabel(/Muscle group/i).selectOption('CARDIO');
    await dialog.getByRole('button', { name: 'Add exercise' }).click();
    await expect(dialog).not.toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('table')).toContainText(betaExercise);

    await page.goto(`${webBase}/dashboard/workout-plans`);
    await expect(page.getByText(planName)).toHaveCount(0);

    await page.goto(`${webBase}/dashboard/announcements`);
    await expect(page.getByText(announcementEditedTitle)).toHaveCount(0);

    await selectActiveGym(page, fixture.gymAId, fixture.gymAName);
    await page.goto(`${webBase}/dashboard/exercises`);
    await expect(page.getByText(betaExercise)).toHaveCount(0);
    await expect(page.getByText(exercise2Name)).toBeVisible();
  });

  test('13. Super Admin Content check shows Working and Not working without leaking tokens, project IDs, or dataset', async ({
    page,
  }) => {
    const capturedResponses: string[] = [];
    page.on('response', async (response) => {
      if (response.url().includes('/api/v1/providers/admin')) {
        try {
          capturedResponses.push(await response.text());
        } catch {
          // ignore streaming/aborted responses
        }
      }
    });

    await signInAsUser(page, webBase, fixture.superAdminId);
    await page.goto(`${webBase}/admin/providers`);

    await expect(
      page.getByText(
        'Connections are verified and used for content only. Automatic setup is not enabled yet.',
      ),
    ).toBeVisible();

    await page.getByLabel('Provider').selectOption('SANITY');
    await page.getByLabel('Search providers').fill(String(ts));

    const alphaRow = page.getByRole('row', { name: new RegExp(fixture.gymAName) });
    await expect(alphaRow).toBeVisible();
    await alphaRow.getByRole('button', { name: 'Content check' }).click();
    await expect(alphaRow).toContainText('Working', { timeout: 15_000 });

    const brokenRow = page.getByRole('row', { name: new RegExp(fixture.gymBadSanityName) });
    await expect(brokenRow).toBeVisible();
    await brokenRow.getByRole('button', { name: 'Content check' }).click();
    await expect(brokenRow).toContainText('Not working', { timeout: 15_000 });

    const bodyText = await page.locator('body').innerText();
    const combinedNetwork = capturedResponses.join('\n');
    for (const sensitive of [
      fixture.secretTokenA,
      fixture.secretTokenB,
      fixture.failAuthToken,
      fixture.projectA,
      fixture.projectB,
      fixture.datasetA,
      fixture.datasetB,
    ]) {
      expect(bodyText).not.toContain(sensitive);
      expect(combinedNetwork).not.toContain(sensitive);
    }
  });
});
