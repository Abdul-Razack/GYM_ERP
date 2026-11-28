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

const AUTH_SECRET = 'pw_step10_nextauth_secret_at_least_32_characters';
const API_JWT_SECRET = 'pw_step10_api_jwt_secret_at_least_32_characters';
const PROVIDER_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

interface PlatformAdminFixture {
  ts: number;
  superAdminId: string;
  org1Id: string;
  org2Id: string;
  owner1Id: string;
  owner2Id: string;
  frontDeskId: string;
  trainerId: string;
  memberUserId: string;
  gym1Id: string;
  gym2Id: string;
  gym3Id: string;
  providerSecret: string;
  sanitySecret: string;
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

test.describe('Step 10 - Platform Super Admin Portal (/admin)', () => {
  test.describe.configure({ mode: 'serial' });

  const ts = Date.now();
  const distDir = `.next-pw-admin-${ts}`;

  let fixture: PlatformAdminFixture;
  let apiProc: ChildProcessWithoutNullStreams | undefined;
  let webProc: ChildProcessWithoutNullStreams | undefined;
  let apiBase = '';
  let webBase = '';

  test.beforeAll(async () => {
    fixture = runAdminNode<PlatformAdminFixture>(
      `
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
      (async () => {
        await prisma.$connect();
        const ts = Number(process.env.PW_TS);

        const superAdmin = await prisma.user.create({
          data: {
            name: 'S10 Super Admin',
            email: 'sa-s10-' + ts + '@test.com',
            platformRole: 'SUPER_ADMIN',
            organizationId: null,
          },
        });

        const org1 = await prisma.organization.create({
          data: {
            name: 'S10 Alpha Group ' + ts,
            slug: 's10-alpha-' + ts,
            email: 's10-alpha-' + ts + '@test.com',
          },
        });
        const org2 = await prisma.organization.create({
          data: {
            name: 'S10 Beta Group ' + ts,
            slug: 's10-beta-' + ts,
            email: 's10-beta-' + ts + '@test.com',
          },
        });

        const [owner1, owner2, frontDesk, trainer, memberUser] = await Promise.all([
          prisma.user.create({
            data: { organizationId: org1.id, name: 'Kiran Owner', email: 's10-own1-' + ts + '@test.com' },
          }),
          prisma.user.create({
            data: { organizationId: org2.id, name: 'Riya Owner', email: 's10-own2-' + ts + '@test.com' },
          }),
          prisma.user.create({
            data: { organizationId: org1.id, name: 'Neha FrontDesk', email: 's10-fd-' + ts + '@test.com' },
          }),
          prisma.user.create({
            data: { organizationId: org1.id, name: 'Vikram Trainer', email: 's10-trn-' + ts + '@test.com' },
          }),
          prisma.user.create({
            data: { organizationId: org1.id, name: 'Ananya Member', email: 's10-mem-' + ts + '@test.com' },
          }),
        ]);

        const gym1 = await prisma.gym.create({
          data: {
            organizationId: org1.id,
            name: 'Alpha Main Club ' + ts,
            slug: 's10-alpha-main-' + ts,
            status: 'ACTIVE',
            currency: 'INR',
            timezone: 'Asia/Kolkata',
          },
        });
        const gym2 = await prisma.gym.create({
          data: {
            organizationId: org1.id,
            name: 'Alpha Cancel Club ' + ts,
            slug: 's10-alpha-cancel-' + ts,
            status: 'TRIAL',
            currency: 'INR',
            timezone: 'Asia/Kolkata',
          },
        });
        const gym3 = await prisma.gym.create({
          data: {
            organizationId: org2.id,
            name: 'Beta Studio ' + ts,
            slug: 's10-beta-studio-' + ts,
            status: 'ACTIVE',
            currency: 'INR',
            timezone: 'Asia/Kolkata',
          },
        });

        await prisma.memberInvoiceSequence.createMany({
          data: [
            { gymId: gym1.id, currentYear: 2026, lastNumber: 0 },
            { gymId: gym2.id, currentYear: 2026, lastNumber: 0 },
            { gymId: gym3.id, currentYear: 2026, lastNumber: 0 },
          ],
        });

        const [b1, b2, b3] = await Promise.all([
          prisma.branch.create({ data: { gymId: gym1.id, name: 'Indiranagar', slug: 's10-ind-' + ts } }),
          prisma.branch.create({ data: { gymId: gym2.id, name: 'Koramangala', slug: 's10-kor-' + ts } }),
          prisma.branch.create({ data: { gymId: gym3.id, name: 'Bandra', slug: 's10-ban-' + ts } }),
        ]);

        await prisma.userGymAccess.createMany({
          data: [
            { userId: owner1.id, gymId: gym1.id, branchId: null, role: 'OWNER' },
            { userId: owner1.id, gymId: gym2.id, branchId: null, role: 'OWNER' },
            { userId: owner2.id, gymId: gym3.id, branchId: null, role: 'OWNER' },
            { userId: frontDesk.id, gymId: gym1.id, branchId: b1.id, role: 'FRONT_DESK' },
            { userId: trainer.id, gymId: gym1.id, branchId: b1.id, role: 'TRAINER' },
            { userId: memberUser.id, gymId: gym1.id, branchId: null, role: 'MEMBER' },
          ],
        });

        const member1 = await prisma.member.create({
          data: {
            gymId: gym1.id,
            branchId: b1.id,
            userId: memberUser.id,
            memberCode: 'S10-M1',
            firstName: 'Ananya',
            lastName: 'Desai',
            status: 'ACTIVE',
          },
        });

        await prisma.attendanceRecord.create({
          data: {
            gymId: gym1.id,
            branchId: b1.id,
            memberId: member1.id,
            method: 'MANUAL',
            checkInTime: new Date(),
            checkOutTime: null,
            notes: 'Seeded check-in for overview count',
          },
        });

        const sanitySecret = 'sk_pw_secret_sanity_' + ts;
        await prisma.providerConnection.create({
          data: {
            gymId: gym3.id,
            providerType: 'SANITY',
            status: 'ERROR',
            projectRef: 'sanity-proj-' + ts,
            encryptedConfig: 'enc_raw_sanity_' + ts,
            lastErrorAt: new Date(),
            lastErrorMessage:
              'Request failed against https://api.sanity.io/secret/' + ts + ' with ' + sanitySecret,
          },
        });

        process.stdout.write(JSON.stringify({
          ts,
          superAdminId: superAdmin.id,
          org1Id: org1.id,
          org2Id: org2.id,
          owner1Id: owner1.id,
          owner2Id: owner2.id,
          frontDeskId: frontDesk.id,
          trainerId: trainer.id,
          memberUserId: memberUser.id,
          gym1Id: gym1.id,
          gym2Id: gym2.id,
          gym3Id: gym3.id,
          providerSecret: 'napi_pw_super_secret_token_' + ts,
          sanitySecret,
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
        JWT_SECRET: API_JWT_SECRET,
        DATABASE_URL: STAGING_RUNTIME_URL,
        ADMIN_DATABASE_URL: STAGING_ADMIN_URL,
        ALLOWED_ORIGINS: webBase,
        PROVIDER_ENCRYPTION_KEY,
      },
    });
    await waitForHttp(`http://127.0.0.1:${apiPort}/api/v1/health`);

    // Provision encrypted NEON provider via real API so Test 10 exercises real decryption, then set PENDING
    const createProvRes = await fetch(`${apiBase}/providers`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-user-id': fixture.owner1Id,
        'x-gym-id': fixture.gym1Id,
      },
      body: JSON.stringify({
        providerType: 'NEON',
        apiKey: fixture.providerSecret,
        projectRef: `neon-proj-${ts}`,
      }),
    });
    if (createProvRes.status !== 201) {
      throw new Error(`Failed seeding Neon provider: ${createProvRes.status}`);
    }
    const createdProv = (await createProvRes.json()) as { id: string };
    runAdminNode<null>(
      `
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
      (async () => {
        await prisma.$connect();
        await prisma.providerConnection.update({
          where: { id: process.env.PW_PROV_ID },
          data: { status: 'PENDING', lastTestedAt: null, lastErrorAt: null, lastErrorMessage: null },
        });
        await prisma.$disconnect();
      })();
    `,
      { PW_PROV_ID: createdProv.id },
    );

    // Seed an initial overdue SaaS invoice so Overview metrics start non-zero
    const seedInvRes = await fetch(`${apiBase}/saas-billing/invoices`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-user-id': fixture.superAdminId,
      },
      body: JSON.stringify({
        organizationId: fixture.org1Id,
        gymId: fixture.gym1Id,
        billingPeriodStart: new Date().toISOString(),
        billingPeriodEnd: new Date(Date.now() + 86_400_000).toISOString(),
        baseSubscription: 1000,
        neonUsageCost: 0,
        sanityUsageCost: 0,
        maintenanceCost: 0,
        markupRate: 0,
        isGst: false,
        currency: 'INR',
        dueDate: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      }),
    });
    if (seedInvRes.status !== 201) {
      throw new Error(`Failed seeding initial SaaS invoice: ${seedInvRes.status}`);
    }
    const seedInv = (await seedInvRes.json()) as { id: string };
    await fetch(`${apiBase}/saas-billing/invoices/${seedInv.id}/issue`, {
      method: 'POST',
      headers: { 'x-user-id': fixture.superAdminId },
    });
    await fetch(`${apiBase}/saas-billing/invoices/${seedInv.id}/mark-overdue`, {
      method: 'POST',
      headers: { 'x-user-id': fixture.superAdminId },
    });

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
          const ts = process.env.PW_TS;
          const baseOrgIds = [process.env.PW_ORG1, process.env.PW_ORG2];
          const extraOrgs = await prisma.organization.findMany({
            where: { slug: { contains: 's10-' + ts } },
            select: { id: true },
          });
          const orgIds = Array.from(new Set([...baseOrgIds, ...extraOrgs.map((o) => o.id)]));

          const gyms = await prisma.gym.findMany({
            where: { organizationId: { in: orgIds } },
            select: { id: true },
          });
          const gymIds = Array.from(new Set([
            process.env.PW_GYM1,
            process.env.PW_GYM2,
            process.env.PW_GYM3,
            ...gyms.map((g) => g.id),
          ]));

          const users = await prisma.user.findMany({
            where: {
              OR: [
                { id: process.env.PW_SA },
                { organizationId: { in: orgIds } },
                { email: { contains: '-' + ts + '@test.com' } },
              ],
            },
            select: { id: true },
          });
          const userIds = users.map((u) => u.id);

          const invoices = await prisma.invoice.findMany({
            where: { organizationId: { in: orgIds } },
            select: { id: true },
          });
          const invoiceIds = invoices.map((i) => i.id);

          await prisma.$executeRawUnsafe('ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;');
          try {
            await prisma.auditLog.deleteMany({
              where: {
                OR: [
                  { organizationId: { in: orgIds } },
                  { gymId: { in: gymIds } },
                  ...(userIds.length ? [{ userId: { in: userIds } }] : []),
                ],
              },
            });
            if (invoiceIds.length) {
              await prisma.paymentTransaction.deleteMany({ where: { invoiceId: { in: invoiceIds } } });
              await prisma.invoice.deleteMany({ where: { id: { in: invoiceIds } } });
            }
            if (gymIds.length) {
              await prisma.providerConnection.deleteMany({ where: { gymId: { in: gymIds } } });
              await prisma.attendanceRecord.deleteMany({ where: { gymId: { in: gymIds } } });
              await prisma.member.deleteMany({ where: { gymId: { in: gymIds } } });
              await prisma.memberInvoiceSequence.deleteMany({ where: { gymId: { in: gymIds } } });
              await prisma.userGymAccess.deleteMany({ where: { gymId: { in: gymIds } } });
              await prisma.branch.deleteMany({ where: { gymId: { in: gymIds } } });
              await prisma.gym.deleteMany({ where: { id: { in: gymIds } } });
            }
            if (userIds.length) {
              await prisma.user.deleteMany({ where: { id: { in: userIds } } });
            }
            if (orgIds.length) {
              await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
            }
          } finally {
            await prisma.$executeRawUnsafe('ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable;');
          }
          await prisma.$disconnect();
        })();
      `,
        {
          PW_TS: String(ts),
          PW_SA: fixture.superAdminId,
          PW_ORG1: fixture.org1Id,
          PW_ORG2: fixture.org2Id,
          PW_GYM1: fixture.gym1Id,
          PW_GYM2: fixture.gym2Id,
          PW_GYM3: fixture.gym3Id,
        },
      );
    }
  });

  test('1. SUPER_ADMIN sees all six sidebar items, header without gym switcher, and Overview numbers match API', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.superAdminId);
    await expect(page).toHaveURL(/\/admin$/);

    await expect(page.getByRole('banner').getByText('Platform admin', { exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: /Select active gym/i })).toHaveCount(0);

    const navTexts = await page.locator('aside nav a').allTextContents();
    expect(navTexts).toEqual([
      'Overview',
      'Gyms',
      'Organizations',
      'SaaS Billing',
      'Providers',
      'Audit Logs',
    ]);

    const overviewRes = await fetch(`${apiBase}/platform/overview`, {
      headers: { 'x-user-id': fixture.superAdminId },
    });
    expect(overviewRes.status).toBe(200);
    const overview = (await overviewRes.json()) as {
      totalOrganizations: number;
      totalGyms: number;
      totalBranches: number;
      totalMembers: number;
      checkInsToday: number;
      saasBilling: {
        billedThisMonth: string;
        collectedThisMonth: string;
        outstanding: string;
        overdueCount: number;
      };
    };

    await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
    await expect(page.locator('[data-overview-metric="Organizations"]')).toHaveText(
      String(overview.totalOrganizations),
    );
    await expect(page.locator('[data-overview-metric="Gyms"]')).toHaveText(
      String(overview.totalGyms),
    );
    await expect(page.locator('[data-overview-metric="Branches"]')).toHaveText(
      String(overview.totalBranches),
    );
    await expect(page.locator('[data-overview-metric="Members"]')).toHaveText(
      String(overview.totalMembers),
    );
    await expect(page.locator('[data-overview-metric="Check-ins today"]')).toHaveText(
      String(overview.checkInsToday),
    );

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).toContain(`${overview.saasBilling.overdueCount} overdue`);
    expect(bodyText).not.toContain(fixture.superAdminId);
    expect(bodyText).not.toContain(fixture.org1Id);
    expect(bodyText).not.toContain(fixture.gym1Id);
  });

  test('2. Non-admin roles are redirected away from /admin to /dashboard', async ({ page }) => {
    const blockedUsers = [
      fixture.owner1Id,
      fixture.frontDeskId,
      fixture.trainerId,
      fixture.memberUserId,
    ];

    for (const uid of blockedUsers) {
      await signInAsUser(page, webBase, uid);
      for (const route of ['/admin', '/admin/gyms', '/admin/saas-billing', '/admin/audit-logs']) {
        await page.goto(`${webBase}${route}`);
        await expect(page).toHaveURL(/\/dashboard$/, { timeout: 10_000 });
      }
    }

    const forbiddenOverview = await fetch(`${apiBase}/platform/overview`, {
      headers: { 'x-user-id': fixture.owner1Id },
    });
    expect(forbiddenOverview.status).toBe(403);
  });

  test('3. Suspend a gym with a reason blocks gym access, and Reactivate restores access', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.superAdminId);
    await page.goto(`${webBase}/admin/gyms`);

    const row = page.locator('tbody tr', { hasText: `Alpha Main Club ${ts}` });
    await expect(row).toBeVisible();
    await row.click();

    const drawer = page.locator('dialog.side-sheet[open]');
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Suspend', exact: true }).click();

    const confirmDlg = page.locator('dialog[open]:not(.side-sheet)');
    await expect(confirmDlg).toContainText('Data is never deleted.');
    await confirmDlg.getByLabel('Reason (required)').fill('Billing review pending');
    await confirmDlg.getByRole('button', { name: 'Suspend gym' }).click();
    await expect(confirmDlg).not.toBeVisible();
    await expect(drawer).toContainText('Suspended');

    // Front desk (only assigned to Alpha Main Club) is blocked on API & dashboard UI
    const apiBlocked = await fetch(`${apiBase}/members`, {
      headers: {
        'x-user-id': fixture.frontDeskId,
        'x-gym-id': fixture.gym1Id,
      },
    });
    expect(apiBlocked.status).toBe(403);
    const blockedBody = (await apiBlocked.json()) as { message: string };
    expect(blockedBody.message).toBe('This gym is suspended. Please contact support.');

    await signInAsUser(page, webBase, fixture.frontDeskId);
    await page.goto(`${webBase}/dashboard/members`);
    await expect(
      page.getByText('This gym is suspended. Please contact support.').first(),
    ).toBeVisible();

    // Super admin reactivates gym
    await signInAsUser(page, webBase, fixture.superAdminId);
    await page.goto(`${webBase}/admin/gyms`);
    await page.locator('tbody tr', { hasText: `Alpha Main Club ${ts}` }).click();
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Reactivate' }).click();

    const reactivateDlg = page.locator('dialog[open]:not(.side-sheet)');
    await expect(reactivateDlg).toContainText('Data is never deleted.');
    await reactivateDlg.getByRole('button', { name: 'Reactivate gym' }).click();
    await expect(drawer).toContainText('Active');

    await signInAsUser(page, webBase, fixture.frontDeskId);
    await page.goto(`${webBase}/dashboard/members`);
    await expect(page.getByText('Ananya Desai')).toBeVisible();
  });

  test('4. Suspend without a reason is blocked', async ({ page }) => {
    await signInAsUser(page, webBase, fixture.superAdminId);
    await page.goto(`${webBase}/admin/gyms`);

    await page.locator('tbody tr', { hasText: `Alpha Main Club ${ts}` }).click();
    const drawer = page.locator('dialog.side-sheet[open]');
    await expect(drawer).toBeVisible({ timeout: 10_000 });
    await drawer.getByRole('button', { name: 'Suspend', exact: true }).click();

    const confirmDlg = page.locator('dialog[open]:not(.side-sheet)');
    await expect(confirmDlg).toContainText('Data is never deleted.');
    await expect(confirmDlg.getByText('Please enter a reason to continue.')).toBeVisible();
    await expect(confirmDlg.getByRole('button', { name: 'Suspend gym' })).toBeDisabled();

    const noReasonRes = await fetch(`${apiBase}/gyms/${fixture.gym1Id}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-user-id': fixture.superAdminId,
      },
      body: JSON.stringify({ status: 'SUSPENDED' }),
    });
    expect(noReasonRes.status).toBe(400);
  });

  test('5. Cancelled gym cannot be reactivated and shows plain message', async ({ page }) => {
    await signInAsUser(page, webBase, fixture.superAdminId);
    await page.goto(`${webBase}/admin/gyms`);

    await page.locator('tbody tr', { hasText: `Alpha Cancel Club ${ts}` }).click();
    const drawer = page.locator('dialog.side-sheet[open]');
    await expect(drawer).toBeVisible({ timeout: 10_000 });
    await drawer.getByRole('button', { name: 'Cancel gym' }).click();

    const confirmDlg = page.locator('dialog[open]:not(.side-sheet)');
    await expect(confirmDlg).toContainText('Data is never deleted.');
    await confirmDlg.getByLabel('Reason (required)').fill('Closed permanently');
    await confirmDlg.getByRole('button', { name: 'Cancel gym' }).click();
    await expect(confirmDlg).not.toBeVisible();

    await expect(drawer).toContainText('Cancelled');
    await expect(
      drawer.getByText(
        'Cancelled gyms cannot be reactivated. All historical records remain preserved.',
      ),
    ).toBeVisible();
    await expect(drawer.getByRole('button', { name: /Reactivate|Activate/ })).toHaveCount(0);

    const apiReactivate = await fetch(`${apiBase}/gyms/${fixture.gym2Id}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-user-id': fixture.superAdminId,
      },
      body: JSON.stringify({ status: 'ACTIVE', reason: 'Attempt reopen' }),
    });
    expect(apiReactivate.status).toBe(422);
    const body = (await apiReactivate.json()) as { message: string };
    expect(body.message).toBe('Cancelled gyms cannot return to Active, Suspended, or Trial status.');
  });

  test('6. Suspend an organization blocks all its gyms and reactivating restores access', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.superAdminId);
    await page.goto(`${webBase}/admin/organizations`);

    await page.locator('tbody tr', { hasText: `S10 Beta Group ${ts}` }).click();
    const drawer = page.locator('dialog.side-sheet[open]');
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Suspend organization' }).click();

    const suspendDlg = page.locator('dialog[open]:not(.side-sheet)');
    await expect(suspendDlg).toContainText('Data is never deleted.');
    await suspendDlg.getByLabel('Reason (required)').fill('Compliance audit hold');
    await suspendDlg.getByRole('button', { name: 'Suspend organization' }).click();
    await expect(drawer).toContainText('Suspended');

    // Beta Studio owner is blocked while organization is suspended
    const blockedApi = await fetch(`${apiBase}/members`, {
      headers: { 'x-user-id': fixture.owner2Id, 'x-gym-id': fixture.gym3Id },
    });
    expect(blockedApi.status).toBe(403);
    expect(((await blockedApi.json()) as { message: string }).message).toBe(
      'This gym is suspended. Please contact support.',
    );

    await signInAsUser(page, webBase, fixture.owner2Id);
    await page.goto(`${webBase}/dashboard/members`);
    await expect(
      page.getByText('This gym is suspended. Please contact support.').first(),
    ).toBeVisible();

    // Reactivate organization
    await signInAsUser(page, webBase, fixture.superAdminId);
    await page.goto(`${webBase}/admin/organizations`);
    // Re-open the drawer after page navigation (drawer locator is live but page was re-rendered)
    const orgRow = page.locator('tbody tr', { hasText: `S10 Beta Group ${ts}` });
    await expect(orgRow).toBeVisible({ timeout: 10_000 });
    await orgRow.click();
    const orgDrawer = page.locator('dialog.side-sheet[open]');
    await expect(orgDrawer).toBeVisible({ timeout: 10_000 });
    await orgDrawer.getByRole('button', { name: 'Reactivate organization' }).click();

    const reactivateDlg = page.locator('dialog[open]:not(.side-sheet)');
    await expect(reactivateDlg).toBeVisible({ timeout: 10_000 });
    await reactivateDlg.getByRole('button', { name: 'Reactivate', exact: true }).click();
    // Wait for the drawer to reflect the new 'Active' status (mutation has committed in DB)
    await expect(orgDrawer).toContainText('Active', { timeout: 15_000 });

    // Poll the API until the org reactivation is visible (guards the DB commit propagating
    // through the connection pool before we assert 200)
    let okStatus = 0;
    for (let attempt = 0; attempt < 10; attempt++) {
      const res = await fetch(`${apiBase}/members`, {
        headers: { 'x-user-id': fixture.owner2Id, 'x-gym-id': fixture.gym3Id },
      });
      okStatus = res.status;
      if (okStatus === 200) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    expect(okStatus).toBe(200);
  });

  test('7. Create an organization and a gym from the admin screens', async ({ page }) => {
    await signInAsUser(page, webBase, fixture.superAdminId);

    await page.goto(`${webBase}/admin/organizations`);
    await page.getByRole('button', { name: 'Add organization' }).click();
    const orgDlg = page.locator('dialog[open]', { hasText: 'Add organization' });
    await expect(orgDlg).toBeVisible({ timeout: 10_000 });
    await orgDlg.locator('input[name="name"]').fill(`Horizon Fitness ${ts}`);
    await orgDlg.locator('input[name="slug"]').fill(`horizon-s10-${ts}`);
    await orgDlg.locator('input[name="email"]').fill(`horizon-${ts}@test.com`);
    await orgDlg.getByRole('button', { name: 'Create organization' }).click();
    await expect(orgDlg).not.toBeVisible();
    await expect(page.locator('tbody tr', { hasText: `Horizon Fitness ${ts}` })).toBeVisible();

    await page.goto(`${webBase}/admin/gyms`);
    await page.getByRole('button', { name: 'Create gym' }).click();
    const gymDlg = page.locator('dialog[open]', { hasText: 'Create gym' });
    await expect(gymDlg).toBeVisible({ timeout: 10_000 });
    await gymDlg
      .locator('select[name="organizationId"]')
      .selectOption({ label: `Horizon Fitness ${ts} (horizon-${ts}@test.com)` });
    await gymDlg.locator('input[name="name"]').fill(`Horizon Indiranagar ${ts}`);
    await gymDlg.locator('input[name="slug"]').fill(`horizon-ind-s10-${ts}`);
    await gymDlg.locator('select[name="currency"]').selectOption('INR');
    await gymDlg.locator('select[name="timezone"]').selectOption('Asia/Kolkata');
    await gymDlg.getByRole('button', { name: 'Create gym' }).click();
    await expect(gymDlg).not.toBeVisible();

    const newGymRow = page.locator('tbody tr', { hasText: `Horizon Indiranagar ${ts}` });
    await expect(newGymRow).toBeVisible();
    await expect(newGymRow).toContainText('Trial');
  });

  test('8. Gym search and status filters survive a page refresh', async ({ page }) => {
    await signInAsUser(page, webBase, fixture.superAdminId);
    await page.goto(`${webBase}/admin/gyms`);

    await page.getByLabel('Search gyms').fill(`Horizon Indiranagar ${ts}`);
    await page.getByLabel('Status').selectOption('TRIAL');

    await expect(page).toHaveURL(/search=Horizon/, { timeout: 10_000 });
    await expect(page).toHaveURL(/status=TRIAL/, { timeout: 10_000 });

    await expect(page.locator('tbody tr', { hasText: `Horizon Indiranagar ${ts}` })).toBeVisible();
    await expect(page.locator('tbody tr', { hasText: `Beta Studio ${ts}` })).toHaveCount(0);

    await page.reload();
    await expect(page.getByLabel('Search gyms')).toHaveValue(`Horizon Indiranagar ${ts}`);
    await expect(page.getByLabel('Status')).toHaveValue('TRIAL');
    await expect(page.locator('tbody tr', { hasText: `Horizon Indiranagar ${ts}` })).toBeVisible();
    await expect(page.locator('tbody tr', { hasText: `Beta Studio ${ts}` })).toHaveCount(0);
  });

  test('9. Create, issue, pay and cancel SaaS invoices; GST and non-GST totals match API; overpayment and cancel-with-payment errors show in plain words', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.superAdminId);
    await page.goto(`${webBase}/admin/saas-billing`);

    // Part A: GST invoice lifecycle (base 10000 + (500 + 500)*1.1 + 1000 = 12100; 18% GST = 2178 -> total 14278)
    await page.getByRole('button', { name: 'Create invoice' }).click();
    const gstDlg = page.locator('dialog[open]', { hasText: 'Create SaaS invoice' });
    await expect(gstDlg).toBeVisible({ timeout: 10_000 });
    await gstDlg.locator('select[name="organizationId"]').selectOption(fixture.org1Id);
    await gstDlg.locator('select[name="gymId"]').selectOption(fixture.gym1Id);
    await gstDlg.locator('input[name="baseSubscription"]').fill('10000');
    await gstDlg.locator('input[name="neonUsageCost"]').fill('500');
    await gstDlg.locator('input[name="sanityUsageCost"]').fill('500');
    await gstDlg.locator('input[name="maintenanceCost"]').fill('1000');
    await gstDlg.locator('input[name="markupRate"]').fill('0.1');

    await gstDlg.locator('input[name="isGst"]').check();
    await gstDlg.locator('input[name="gstRate"]').fill('18');
    await gstDlg.locator('input[name="supplierGstin"]').fill('29PLATF1234G1Z9');
    await gstDlg.locator('input[name="placeOfSupply"]').fill('29');

    await expect(gstDlg).toContainText('12,100.00');
    await expect(gstDlg).toContainText('1,089.00');
    await expect(gstDlg).toContainText('14,278.00');

    const [gstCreateRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/saas-billing/invoices') && res.request().method() === 'POST',
      ),
      gstDlg.getByRole('button', { name: 'Create draft invoice' }).click(),
    ]);
    expect(gstCreateRes.status()).toBe(201);
    const createdGst = (await gstCreateRes.json()) as {
      invoiceNumber: string;
      totalAmount: string;
      cgstAmount: string;
      sgstAmount: string;
    };
    expect(createdGst.totalAmount).toBe('14278.00');
    expect(createdGst.cgstAmount).toBe('1089.00');
    expect(createdGst.sgstAmount).toBe('1089.00');
    await expect(gstDlg).not.toBeVisible();

    const gstRow = page.locator('tbody tr', { hasText: createdGst.invoiceNumber });
    await expect(gstRow).toBeVisible();
    await expect(gstRow).toContainText('14,278.00');
    await gstRow.click();

    const drawer = page.locator('dialog.side-sheet[open]');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('14,278.00');
    await drawer.getByRole('button', { name: 'Issue invoice' }).click();
    await expect(drawer).toContainText('Pending');

    // Overpayment triggers plain error
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await drawer.locator('input[name="paymentAmount"]').fill('15000');
    await drawer.getByRole('button', { name: 'Save payment' }).click();
    await expect(drawer.getByText('Payment exceeds the remaining balance due.')).toBeVisible();

    // Partial payment (5000) moves to Partially paid
    await drawer.locator('input[name="paymentAmount"]').fill('5000');
    await drawer.getByRole('button', { name: 'Save payment' }).click();
    await expect(drawer).toContainText('Partially paid');
    await expect(drawer).toContainText('9,278.00');

    // Attempting to cancel an invoice with recorded payment shows plain error
    await drawer.getByRole('button', { name: 'Cancel invoice' }).click();
    const blockedCancelDlg = page.locator('dialog[open]:not(.side-sheet)');
    await expect(blockedCancelDlg).toBeVisible({ timeout: 10_000 });
    await blockedCancelDlg.getByRole('button', { name: 'Cancel invoice' }).click();
    await expect(
      drawer.getByText('Cannot cancel an invoice that already has recorded payments.'),
    ).toBeVisible();

    // Complete remaining payment (9278) -> Paid
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await drawer.locator('input[name="paymentAmount"]').fill('9278');
    await drawer.getByRole('button', { name: 'Save payment' }).click();
    await expect(drawer).toContainText('Paid');
    await expect(drawer).toContainText('0.00');

    // Print sheet rendered for open invoice
    const printSheet = page.locator('section[aria-label="Printable SaaS invoice"]');
    await expect(printSheet).toHaveCount(1);
    await expect(printSheet.locator('header')).toContainText('Platform Admin · GymERP');
    await expect(printSheet.locator('footer')).toContainText('Asia/Kolkata');

    await drawer.getByRole('button', { name: 'Close SaaS invoice details' }).click();
    await expect(drawer).not.toBeVisible();

    // Part B: Non-GST invoice -> Issue -> Cancel cleanly
    await page.getByRole('button', { name: 'Create invoice' }).click();
    const nonGstDlg = page.locator('dialog[open]', { hasText: 'Create SaaS invoice' });
    await expect(nonGstDlg).toBeVisible({ timeout: 10_000 });
    await nonGstDlg.locator('select[name="organizationId"]').selectOption(fixture.org2Id);
    await nonGstDlg.locator('input[name="baseSubscription"]').fill('3000');
    await expect(nonGstDlg).toContainText('3,000.00');

    const [nonGstCreateRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/saas-billing/invoices') && res.request().method() === 'POST',
      ),
      nonGstDlg.getByRole('button', { name: 'Create draft invoice' }).click(),
    ]);
    expect(nonGstCreateRes.status()).toBe(201);
    const createdNonGst = (await nonGstCreateRes.json()) as {
      invoiceNumber: string;
      totalAmount: string;
      taxAmount: string;
    };
    expect(createdNonGst.totalAmount).toBe('3000.00');
    expect(createdNonGst.taxAmount).toBe('0.00');
    await expect(nonGstDlg).not.toBeVisible();

    await page.locator('tbody tr', { hasText: createdNonGst.invoiceNumber }).click();
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Issue invoice' }).click();
    await expect(drawer).toContainText('Pending');
    await drawer.getByRole('button', { name: 'Cancel invoice' }).click();
    const cancelDlg = page.locator('dialog[open]:not(.side-sheet)');
    await expect(cancelDlg).toBeVisible({ timeout: 10_000 });
    await cancelDlg.getByRole('button', { name: 'Cancel invoice' }).click();
    await expect(drawer).toContainText('Cancelled');
  });

  test('10. Provider list and network response never expose secrets or encrypted config, and Test connection updates status', async ({
    page,
  }) => {
    const capturedResponses: string[] = [];
    page.on('response', async (res) => {
      if (res.url().includes('/api/v1/providers/admin')) {
        try {
          capturedResponses.push(await res.text());
        } catch {
          // ignore body read race
        }
      }
    });

    await signInAsUser(page, webBase, fixture.superAdminId);
    await page.goto(`${webBase}/admin/providers`);

    await expect(
      page.getByText('Connections are verified and used for content only. Automatic setup is not enabled yet.'),
    ).toBeVisible();

    const neonRow = page.locator('tbody tr', { hasText: `Alpha Main Club ${ts}` });
    await expect(neonRow).toBeVisible();
    await expect(neonRow).toContainText('Pending');
    await expect(neonRow).toContainText('—');

    const sanityRow = page.locator('tbody tr', { hasText: `Beta Studio ${ts}` });
    await expect(sanityRow).toBeVisible();

    const [testRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/providers/admin/') && res.url().endsWith('/test'),
      ),
      neonRow.getByRole('button', { name: 'Test connection' }).click(),
    ]);
    expect(testRes.status()).toBe(200);

    await expect(neonRow).toContainText('Error');
    await expect(neonRow.locator('td').nth(3)).not.toHaveText('—');

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('encryptedConfig');
    expect(bodyText).not.toContain(fixture.providerSecret);
    expect(bodyText).not.toContain(fixture.sanitySecret);
    expect(bodyText).not.toContain(`https://api.sanity.io/secret/${ts}`);

    expect(capturedResponses.length).toBeGreaterThanOrEqual(2);
    for (const payload of capturedResponses) {
      expect(payload).not.toContain('encryptedConfig');
      expect(payload).not.toContain(fixture.providerSecret);
      expect(payload).not.toContain(fixture.sanitySecret);
      expect(payload).not.toContain(`https://api.sanity.io/secret/${ts}`);
    }
  });

  test('11. Audit log shows plain-word actions and the suspend reason across filters', async ({
    page,
  }) => {
    await signInAsUser(page, webBase, fixture.superAdminId);
    await page.goto(`${webBase}/admin/audit-logs`);

    await page.locator('#admin-audit-action').selectOption('GYM_STATUS_UPDATED');
    await page.locator('#admin-audit-org').selectOption(fixture.org1Id);
    await page.locator('#admin-audit-gym').selectOption(fixture.gym1Id);

    const suspendLogRow = page.locator('tbody tr', { hasText: 'Billing review pending' }).first();
    await expect(suspendLogRow).toBeVisible();
    await expect(suspendLogRow).toContainText(`Alpha Main Club ${ts}`);
    await expect(suspendLogRow).toContainText(`S10 Alpha Group ${ts}`);

    const logBody = await page.locator('tbody').innerText();
    expect(logBody).not.toContain(fixture.gym1Id);
    expect(logBody).not.toContain(fixture.org1Id);
    expect(logBody).not.toContain('{"');
  });
});
