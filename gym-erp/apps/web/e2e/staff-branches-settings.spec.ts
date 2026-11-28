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
  ts: number;
  orgId: string;
  otherOrgId: string;
  otherOrgEmail: string;
  gymId: string;
  b1Id: string;
  b2Id: string;
  ownerId: string;
  ownerAccessId: string;
  gymManagerId: string;
  branchManagerId: string;
  frontDeskId: string;
  trainerUserId: string;
  memberUserId: string;
  holdMemberId: string;
}

function seedFixture(ts: number): SeededFixture {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    (async () => {
      await prisma.$connect();
      const ts = ${ts};

      const org = await prisma.organization.create({
        data: { name: 'PW S8 Org', slug: 'pw-s8-org-' + ts, email: 'pw-s8-org-' + ts + '@example.com' },
      });
      const otherOrg = await prisma.organization.create({
        data: { name: 'PW S8 Other', slug: 'pw-s8-oth-' + ts, email: 'pw-s8-oth-' + ts + '@example.com' },
      });

      const otherOrgEmail = 'pw-s8-external-' + ts + '@example.com';
      await prisma.user.create({
        data: { organizationId: otherOrg.id, name: 'External User', email: otherOrgEmail },
      });

      const [owner, gymManager, branchManager, frontDesk, trainerUser, memberUser] = await Promise.all([
        prisma.user.create({ data: { organizationId: org.id, name: 'Step8 Owner', email: 'pw-s8-own-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Step8 GymMgr', email: 'pw-s8-gmgr-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Step8 BranchMgr', email: 'pw-s8-bmgr-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Step8 FrontDesk', email: 'pw-s8-fd-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Step8 Trainer', email: 'pw-s8-trn-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Step8 Member', email: 'pw-s8-mem-' + ts + '@example.com' } }),
      ]);

      const gym = await prisma.gym.create({
        data: {
          organizationId: org.id,
          name: 'PW Pulse Club',
          slug: 'pw-s8-gym-' + ts,
          status: 'ACTIVE',
          currency: 'INR',
          timezone: 'Asia/Kolkata',
          address: '100 100ft Rd, Indiranagar',
          phone: '+918040008888',
          email: 'desk@pulseclub.in',
        },
      });

      const [b1, b2] = await Promise.all([
        prisma.branch.create({ data: { gymId: gym.id, name: 'Koramangala', slug: 'pw-s8-b1-' + ts } }),
        prisma.branch.create({ data: { gymId: gym.id, name: 'Indiranagar', slug: 'pw-s8-b2-' + ts } }),
      ]);

      const ownerAccess = await prisma.userGymAccess.create({
        data: { userId: owner.id, gymId: gym.id, branchId: null, role: 'OWNER' },
      });
      await prisma.userGymAccess.createMany({
        data: [
          { userId: gymManager.id, gymId: gym.id, branchId: null, role: 'MANAGER' },
          { userId: branchManager.id, gymId: gym.id, branchId: b1.id, role: 'MANAGER' },
          { userId: frontDesk.id, gymId: gym.id, branchId: b1.id, role: 'FRONT_DESK' },
          { userId: trainerUser.id, gymId: gym.id, branchId: b1.id, role: 'TRAINER' },
          { userId: memberUser.id, gymId: gym.id, branchId: null, role: 'MEMBER' },
        ],
      });

      const holdMember = await prisma.member.create({
        data: {
          gymId: gym.id,
          branchId: b1.id,
          memberCode: 'S8-HOLD-' + ts,
          firstName: 'Rohan',
          lastName: 'Deshmukh',
          phone: '+919800112233',
          status: 'ACTIVE',
        },
      });

      console.log(JSON.stringify({
        ts,
        orgId: org.id,
        otherOrgId: otherOrg.id,
        otherOrgEmail,
        gymId: gym.id,
        b1Id: b1.id,
        b2Id: b2.id,
        ownerId: owner.id,
        ownerAccessId: ownerAccess.id,
        gymManagerId: gymManager.id,
        branchManagerId: branchManager.id,
        frontDeskId: frontDesk.id,
        trainerUserId: trainerUser.id,
        memberUserId: memberUser.id,
        holdMemberId: holdMember.id,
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

function cleanupFixture(ids: Partial<SeededFixture>): void {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    const ids = JSON.parse(process.env.PW_CLEANUP_IDS);
    (async () => {
      await prisma.$connect();
      const orgIds = [ids.orgId, ids.otherOrgId].filter(Boolean);
      await prisma.$executeRawUnsafe('ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;');
      try {
        if (ids.gymId || orgIds.length > 0) {
          await prisma.auditLog.deleteMany({
            where: {
              OR: [
                ...(ids.gymId ? [{ gymId: ids.gymId }] : []),
                ...(orgIds.length > 0 ? [{ organizationId: { in: orgIds } }] : []),
              ],
            },
          });
        }
        if (ids.gymId) {
          await prisma.member.deleteMany({ where: { gymId: ids.gymId } });
          await prisma.userGymAccess.deleteMany({ where: { gymId: ids.gymId } });
          await prisma.branch.deleteMany({ where: { gymId: ids.gymId } });
          await prisma.gym.deleteMany({ where: { id: ids.gymId } });
        }
        if (orgIds.length > 0) {
          await prisma.user.deleteMany({ where: { organizationId: { in: orgIds } } });
          await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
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

test.describe.serial('Step 8 Staff, Branches & Gym Settings End-to-End', () => {
  const ts = Date.now();
  const distDir = `.next-pw-s8-${ts}`;
  let fixture: SeededFixture;
  let apiProc: ChildProcessWithoutNullStreams | undefined;
  let webProc: ChildProcessWithoutNullStreams | undefined;
  let webBase = '';

  test.beforeAll(async () => {
    fixture = seedFixture(ts);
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
      cleanupFixture(fixture);
    }
  });

  test('OWNER creates a branch, sees it in the header switcher without reload, and blocks duplicate name', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/branches`);
    await expect(page.getByRole('heading', { name: 'Branches', exact: true })).toBeVisible();

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/\b(Neon|Sanity|Tenant|Provider)\b/i);
    expect(bodyText).not.toContain(fixture.gymId);
    expect(bodyText).not.toContain(fixture.b1Id);

    const koraRow = page.locator('tbody tr', { hasText: 'Koramangala' });
    await expect(koraRow).toBeVisible();
    await expect(koraRow).toContainText('1'); // memberCount from holdMember

    await page.getByRole('button', { name: 'Add branch' }).click();
    const dlg = page.locator('dialog[open]').last();
    await expect(dlg).toBeVisible();

    await dlg.locator('input[name="name"]').fill('Whitefield');
    await dlg.locator('textarea[name="address"]').fill('ITPL Main Rd');
    await dlg.locator('input[name="phone"]').fill('+918011223344');
    await dlg.getByRole('button', { name: 'Add branch' }).click();
    await expect(dlg).not.toBeVisible();

    const wfRow = page.locator('tbody tr', { hasText: 'Whitefield' });
    await expect(wfRow).toBeVisible();
    await expect(wfRow).toContainText('Active');

    // Header branch switcher updates immediately without reload
    await expect(page.locator('select[name="activeBranch"] option', { hasText: 'Whitefield' })).toBeAttached();

    // Duplicate name blocked cleanly
    await page.getByRole('button', { name: 'Add branch' }).click();
    const dupDlg = page.locator('dialog[open]').last();
    await dupDlg.locator('input[name="name"]').fill('whitefield');
    await dupDlg.getByRole('button', { name: 'Add branch' }).click();
    await expect(dupDlg).toContainText('A branch with this name already exists');
    await dupDlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(dupDlg).not.toBeVisible();
  });

  test('OWNER marks branch inactive, deletes empty branch, and sees friendly error deleting branch with members', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/branches`);

    // Delete empty Whitefield branch created in previous test
    await page.getByRole('button', { name: 'Delete Whitefield' }).click();
    const confirmWf = page.locator('dialog[open]').filter({ hasText: 'Delete Whitefield?' });
    await confirmWf.getByRole('button', { name: 'Delete branch' }).click();
    await expect(confirmWf).not.toBeVisible();
    await expect(page.locator('tbody tr', { hasText: 'Whitefield' })).toHaveCount(0);
    await expect(page.locator('select[name="activeBranch"] option', { hasText: 'Whitefield' })).toHaveCount(0);

    // Deleting Koramangala (with seeded member) fails cleanly with plain message
    await page.getByRole('button', { name: 'Delete Koramangala' }).click();
    const confirmKora = page.locator('dialog[open]').filter({ hasText: 'Delete Koramangala?' });
    await confirmKora.getByRole('button', { name: 'Delete branch' }).click();
    await expect(confirmKora).not.toBeVisible();
    await expect(
      page
        .getByRole('alert')
        .filter({
          hasText:
            'This branch has members or records and cannot be deleted. Mark it inactive instead.',
        })
        .first(),
    ).toBeVisible();
    await expect(page.locator('tbody tr', { hasText: 'Koramangala' })).toBeVisible();

    // Edit Indiranagar to Inactive -> badge updates + filter by Inactive survives URL reload
    await page.getByRole('button', { name: 'Edit Indiranagar' }).click();
    const editDlg = page.locator('dialog[open]').last();
    await editDlg.locator('select[name="status"]').selectOption('INACTIVE');
    await editDlg.getByRole('button', { name: 'Save changes' }).click();
    await expect(editDlg).not.toBeVisible();

    const indRow = page.locator('tbody tr', { hasText: 'Indiranagar' });
    await expect(indRow).toContainText('Inactive');

    await page.locator('select[name="status"]').selectOption('INACTIVE');
    await expect(page.locator('tbody tr', { hasText: 'Indiranagar' })).toBeVisible();
    await expect(page.locator('tbody tr', { hasText: 'Koramangala' })).toHaveCount(0);

    await page.reload();
    await expect(page.locator('select[name="status"]')).toHaveValue('INACTIVE');
    await expect(page.locator('tbody tr', { hasText: 'Indiranagar' })).toBeVisible();

    // Restore Indiranagar to ACTIVE
    await page.getByRole('button', { name: 'Edit Indiranagar' }).click();
    const restoreDlg = page.locator('dialog[open]').last();
    await restoreDlg.locator('select[name="status"]').selectOption('ACTIVE');
    await restoreDlg.getByRole('button', { name: 'Save changes' }).click();
    await expect(restoreDlg).not.toBeVisible();
  });

  test('OWNER adds staff member (user + gym-access) and persists across reload', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/staff`);
    await expect(page.getByRole('heading', { name: 'Staff', exact: true })).toBeVisible();

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/\b(Neon|Sanity|Tenant|Provider)\b/i);
    expect(bodyText).not.toContain(fixture.ownerId);
    expect(bodyText).not.toContain(fixture.ownerAccessId);

    const newEmail = `pw-s8-ananya-${ts}@example.com`;
    await page.getByRole('button', { name: 'Add staff' }).click();
    const dlg = page.locator('dialog[open]').last();
    await expect(dlg).toBeVisible();

    await dlg.locator('input[name="name"]').fill('Ananya Rao');
    await dlg.locator('input[name="email"]').fill(newEmail);
    await dlg.locator('select[name="role"]').selectOption('FRONT_DESK');
    await dlg.locator('select[name="branchId"]').selectOption(fixture.b1Id);
    await dlg.getByRole('button', { name: 'Add staff' }).click();
    await expect(dlg).not.toBeVisible();

    const ananyaRow = page.locator('tbody tr', { hasText: 'Ananya Rao' });
    await expect(ananyaRow).toBeVisible();
    await expect(ananyaRow).toContainText(newEmail);
    await expect(ananyaRow).toContainText('Front desk');
    await expect(ananyaRow).toContainText('Koramangala');
    await expect(ananyaRow).toContainText('Active');

    await page.reload();
    await expect(page.locator('tbody tr', { hasText: 'Ananya Rao' })).toBeVisible();
  });

  test('Partial failure on Add staff shows recovery message and Grant access completes assignment', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/staff`);

    let interceptedOnce = false;
    await page.route('**/api/v1/gym-access', async (route) => {
      if (route.request().method() === 'POST' && !interceptedOnce) {
        interceptedOnce = true;
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Temporary failure' }),
        });
        return;
      }
      await route.continue();
    });

    const partialEmail = `pw-s8-vikram-${ts}@example.com`;
    await page.getByRole('button', { name: 'Add staff' }).click();
    const dlg = page.locator('dialog[open]').last();
    await dlg.locator('input[name="name"]').fill('Vikram Nair');
    await dlg.locator('input[name="email"]').fill(partialEmail);
    await dlg.locator('select[name="role"]').selectOption('TRAINER');
    await dlg.locator('select[name="branchId"]').selectOption(fixture.b1Id);
    await dlg.getByRole('button', { name: 'Add staff' }).click();
    await expect(dlg).not.toBeVisible();

    await expect(
      page
        .getByRole('alert')
        .filter({
          hasText: 'Staff was created but access was not granted. Try again from the list.',
        })
        .first(),
    ).toBeVisible();

    const vikramRow = page.locator('tbody tr', { hasText: 'Vikram Nair' });
    await expect(vikramRow).toBeVisible();
    await expect(vikramRow).toContainText('No access');

    // Grant access from the list recovers cleanly
    await page.unroute('**/api/v1/gym-access');
    await page.getByRole('button', { name: 'Grant access to Vikram Nair' }).click();
    const grantDlg = page.locator('dialog[open]').last();
    await grantDlg.locator('select[name="role"]').selectOption('TRAINER');
    await grantDlg.locator('select[name="branchId"]').selectOption(fixture.b1Id);
    await grantDlg.getByRole('button', { name: 'Grant access' }).click();
    await expect(grantDlg).not.toBeVisible();

    await expect(vikramRow).toContainText('Trainer');
    await expect(vikramRow).toContainText('Koramangala');
  });

  test('Add staff rejects email belonging to another organization cleanly', async ({ page }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/staff`);

    await page.getByRole('button', { name: 'Add staff' }).click();
    const dlg = page.locator('dialog[open]').last();
    await dlg.locator('input[name="name"]').fill('Cross Org Candidate');
    await dlg.locator('input[name="email"]').fill(fixture.otherOrgEmail);
    await dlg.getByRole('button', { name: 'Add staff' }).click();

    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('This email already belongs to another organization.');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
  });

  test('OWNER edits staff role/branch, cannot downgrade own OWNER role, and revokes staff access', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/staff`);

    // Edit Vikram Nair from Trainer (Koramangala) -> Manager (All branches)
    await page.getByRole('button', { name: 'Edit Vikram Nair' }).click();
    const editDlg = page.locator('dialog[open]').last();
    await editDlg.locator('select[name="role"]').selectOption('MANAGER');
    await editDlg.locator('select[name="branchId"]').selectOption('');
    await editDlg.getByRole('button', { name: 'Save changes' }).click();
    await expect(editDlg).not.toBeVisible();

    const vikramRow = page.locator('tbody tr', { hasText: 'Vikram Nair' });
    await expect(vikramRow).toContainText('Manager');
    await expect(vikramRow).toContainText('All branches');

    // Attempt own OWNER role downgrade -> blocked with plain API message
    await page.getByRole('button', { name: 'Edit Step8 Owner' }).click();
    const selfEditDlg = page.locator('dialog[open]').last();
    await selfEditDlg.locator('select[name="role"]').selectOption('MANAGER');
    await selfEditDlg.getByRole('button', { name: 'Save changes' }).click();
    await expect(selfEditDlg).toBeVisible();
    await expect(selfEditDlg).toContainText('An OWNER cannot downgrade their own OWNER access.');
    await selfEditDlg.getByRole('button', { name: 'Cancel' }).click();

    // Revoke Vikram Nair access via ConfirmDialog -> reverts to No access (user NOT deleted)
    await page.getByRole('button', { name: 'Revoke access for Vikram Nair' }).click();
    const confirmRevoke = page
      .locator('dialog[open]')
      .filter({ hasText: 'Revoke access for Vikram Nair?' });
    await expect(confirmRevoke).toContainText('They will no longer be able to open this gym.');
    await confirmRevoke.getByRole('button', { name: 'Revoke access' }).click();
    await expect(confirmRevoke).not.toBeVisible();

    await expect(vikramRow).toBeVisible();
    await expect(vikramRow).toContainText('No access');
  });

  test('OWNER validates and saves Gym settings profile and inspects filtered Activity log', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);

    await page.route('**/logo-preview.svg', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#0f766e"/></svg>',
      }),
    );

    await page.goto(`${webBase}/dashboard/settings`);
    await expect(page.getByRole('heading', { name: 'Gym settings', exact: true })).toBeVisible();
    await expect(page.getByText('Currency: INR')).toBeVisible();
    await expect(page.locator('select[name="timezone"]')).toHaveValue('Asia/Kolkata');

    // Invalid email/phone validation
    await page.locator('input[name="phone"]').fill('12');
    await page.locator('input[name="email"]').fill('bad-email');
    await page.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.getByText('Enter a valid phone number')).toBeVisible();
    await expect(page.getByText('Enter a valid email address.')).toBeVisible();

    // Save valid profile update + logo preview
    await page.locator('input[name="name"]').fill('PW Pulse Club Pro');
    await page.locator('input[name="phone"]').fill('+91 80555 12345');
    await page.locator('input[name="email"]').fill('team@pulseclub.in');
    await page.locator('input[name="logoUrl"]').fill(`${webBase}/logo-preview.svg`);
    await page.locator('textarea[name="description"]').fill('Strength and conditioning hub');

    const logoImg = page.locator('img[alt="Gym logo preview"]');
    await expect(logoImg).toBeVisible();
    await expect
      .poll(() => logoImg.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);

    await page.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.locator('header')).toContainText('PW Pulse Club Pro');

    // Switch to Activity log tab -> verify humanized labels, no raw IDs, filters work
    await page.getByRole('tab', { name: 'Activity log' }).click();
    await expect(page.getByRole('heading', { name: 'Activity log', exact: true })).toBeVisible();

    const tableText = await page.locator('table').innerText();
    expect(tableText).toContain('Gym profile updated');
    expect(tableText).toContain('Step8 Owner');
    expect(tableText).not.toContain(fixture.gymId);
    expect(tableText).not.toContain(fixture.ownerId);
    expect(tableText).not.toMatch(/\b(Neon|Sanity|Tenant|Provider)\b/i);

    await page.locator('#audit-action-filter').selectOption('GYM_PROFILE_UPDATED');
    await page.locator('#audit-user-filter').selectOption(fixture.ownerId);
    await expect(page.locator('tbody tr', { hasText: 'Gym profile updated' }).first()).toBeVisible();
  });

  test('Role permissions: MANAGER read-only Staff, FRONT_DESK/TRAINER read-only Branches/Profile, branch-scoped read-only, MEMBER redirected', async ({
    page,
  }) => {
    // 1. Gym-wide MANAGER: reads Staff (no write buttons), edits nothing on Staff, sees Activity log
    await signInAsDevUser(page, webBase, fixture.gymManagerId);
    await page.goto(`${webBase}/dashboard/staff`);
    await expect(page.getByRole('heading', { name: 'Staff', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add staff' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Revoke access/ })).toHaveCount(0);

    await page.goto(`${webBase}/dashboard/settings`);
    await expect(page.getByRole('tab', { name: 'Activity log' })).toBeVisible();

    // 2. Branch-scoped MANAGER: sees only Koramangala read-only on Branches, read-only Settings without Activity log
    await signInAsDevUser(page, webBase, fixture.branchManagerId);
    await page.goto(`${webBase}/dashboard/branches`);
    await expect(page.locator('tbody tr', { hasText: 'Koramangala' })).toBeVisible();
    await expect(page.locator('tbody tr', { hasText: 'Indiranagar' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add branch' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(0);

    await page.goto(`${webBase}/dashboard/settings`);
    await expect(page.getByRole('tab', { name: 'Gym profile' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Activity log' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Save profile' })).toHaveCount(0);

    // 3. FRONT_DESK: Staff hidden & redirects, Branches read-only, Settings read-only without Activity log
    await signInAsDevUser(page, webBase, fixture.frontDeskId);
    const fdNav = await page.locator('aside nav a').allTextContents();
    expect(fdNav).toContain('Branches');
    expect(fdNav).not.toContain('Staff');
    expect(fdNav).not.toContain('Settings');

    await page.goto(`${webBase}/dashboard/staff`);
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto(`${webBase}/dashboard/branches`);
    await expect(page.getByRole('button', { name: 'Add branch' })).toHaveCount(0);

    await page.goto(`${webBase}/dashboard/settings`);
    await expect(page.getByRole('button', { name: 'Save profile' })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Activity log' })).toHaveCount(0);

    // 4. TRAINER: Staff hidden & redirects, Branches read-only, Settings read-only without Activity log
    await signInAsDevUser(page, webBase, fixture.trainerUserId);
    await page.goto(`${webBase}/dashboard/staff`);
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto(`${webBase}/dashboard/branches`);
    await expect(page.locator('tbody tr', { hasText: 'Koramangala' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add branch' })).toHaveCount(0);

    await page.goto(`${webBase}/dashboard/settings`);
    await expect(page.getByRole('button', { name: 'Save profile' })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Activity log' })).toHaveCount(0);

    // 5. MEMBER: cannot open Branches, Staff, or Settings -> redirects to /dashboard
    await signInAsDevUser(page, webBase, fixture.memberUserId);
    for (const restricted of ['/dashboard/branches', '/dashboard/staff', '/dashboard/settings']) {
      await page.goto(`${webBase}${restricted}`);
      await expect(page).toHaveURL(/\/dashboard$/);
    }
  });
});

