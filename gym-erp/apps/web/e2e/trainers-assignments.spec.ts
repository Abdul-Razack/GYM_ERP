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
  gymId: string;
  b1Id: string;
  b2Id: string;
  ownerId: string;
  frontDeskId: string;
  trainerUserId: string;
  branchManagerId: string;
  memberUserId: string;
  specialtyStrengthId: string;
  specialtyStrengthName: string;
  specialtyMobilityId: string;
  specialtyMobilityName: string;
  trainerOpsId: string;
  trainerAltId: string;
  trainerWithPairId: string;
  trainerCertsId: string;
  trainerUnusedId: string;
  trainerSelfId: string;
  member1Id: string;
  member2Id: string;
  memberPairedId: string;
  memberSelfId: string;
}

function getTodayIstYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function seedTrainersFixture(ts: number): SeededFixture {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    (async () => {
      await prisma.$connect();
      const ts = ${ts};

      const org = await prisma.organization.create({
        data: { name: 'PW Trainers Group', slug: 'pw-trn-org-' + ts, email: 'pw-trn-org-' + ts + '@example.com' },
      });

      const [owner, frontDesk, trainerUser, branchManager, memberUser] = await Promise.all([
        prisma.user.create({ data: { organizationId: org.id, name: 'Trn Owner', email: 'pw-trn-own-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Trn FrontDesk', email: 'pw-trn-fd-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Trn Coach', email: 'pw-trn-usr-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Trn BranchMgr', email: 'pw-trn-mgr-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Trn Member', email: 'pw-trn-mem-' + ts + '@example.com' } }),
      ]);

      const gym = await prisma.gym.create({
        data: { organizationId: org.id, name: 'PW Trainers Club', slug: 'pw-trn-gym-' + ts, status: 'ACTIVE' },
      });

      const [b1, b2] = await Promise.all([
        prisma.branch.create({ data: { gymId: gym.id, name: 'Main Floor', slug: 'pw-trn-main-' + ts } }),
        prisma.branch.create({ data: { gymId: gym.id, name: 'Annex Floor', slug: 'pw-trn-annex-' + ts } }),
      ]);

      await prisma.userGymAccess.createMany({
        data: [
          { userId: owner.id, gymId: gym.id, branchId: null, role: 'OWNER' },
          { userId: frontDesk.id, gymId: gym.id, branchId: b1.id, role: 'FRONT_DESK' },
          { userId: trainerUser.id, gymId: gym.id, branchId: b1.id, role: 'TRAINER' },
          { userId: branchManager.id, gymId: gym.id, branchId: b1.id, role: 'MANAGER' },
          { userId: memberUser.id, gymId: gym.id, branchId: null, role: 'MEMBER' },
        ],
      });

      const specialtyStrengthName = 'Strength Conditioning ' + ts;
      const specialtyMobilityName = 'Mobility Rehab ' + ts;
      const [specStrength, specMobility] = await Promise.all([
        prisma.specialty.create({ data: { name: specialtyStrengthName } }),
        prisma.specialty.create({ data: { name: specialtyMobilityName } }),
      ]);

      const [trainerOps, trainerAlt, trainerWithPair, trainerCerts, trainerUnused, trainerSelf] =
        await Promise.all([
          prisma.trainer.create({
            data: {
              gymId: gym.id,
              trainerCode: 'TRN-OPS',
              firstName: 'Neha',
              lastName: 'Kapoor',
              email: 'neha.kapoor.' + ts + '@example.com',
              phone: '+919701' + String(ts).slice(-6),
              status: 'ACTIVE',
            },
          }),
          prisma.trainer.create({
            data: {
              gymId: gym.id,
              trainerCode: 'TRN-ALT',
              firstName: 'Kabir',
              lastName: 'Rao',
              email: 'kabir.rao.' + ts + '@example.com',
              phone: '+919702' + String(ts).slice(-6),
              status: 'ACTIVE',
            },
          }),
          prisma.trainer.create({
            data: {
              gymId: gym.id,
              trainerCode: 'TRN-ACT',
              firstName: 'Arjun',
              lastName: 'Verma',
              email: 'arjun.verma.' + ts + '@example.com',
              phone: '+919703' + String(ts).slice(-6),
              status: 'ACTIVE',
            },
          }),
          prisma.trainer.create({
            data: {
              gymId: gym.id,
              trainerCode: 'TRN-CRT',
              firstName: 'Vikram',
              lastName: 'Singh',
              email: 'vikram.singh.' + ts + '@example.com',
              phone: '+919704' + String(ts).slice(-6),
              status: 'ACTIVE',
            },
          }),
          prisma.trainer.create({
            data: {
              gymId: gym.id,
              trainerCode: 'TRN-DEL',
              firstName: 'Pooja',
              lastName: 'Nair',
              email: 'pooja.nair.' + ts + '@example.com',
              phone: '+919705' + String(ts).slice(-6),
              status: 'ACTIVE',
            },
          }),
          prisma.trainer.create({
            data: {
              gymId: gym.id,
              userId: trainerUser.id,
              trainerCode: 'TRN-SELF',
              firstName: 'Devika',
              lastName: 'Iyer',
              email: 'devika.iyer.' + ts + '@example.com',
              phone: '+919706' + String(ts).slice(-6),
              status: 'ACTIVE',
            },
          }),
        ]);

      await Promise.all([
        prisma.trainerSpecialty.create({ data: { trainerId: trainerOps.id, specialtyId: specStrength.id } }),
        prisma.trainerSpecialty.create({ data: { trainerId: trainerAlt.id, specialtyId: specMobility.id } }),
      ]);

      const [member1, member2, memberPaired, memberSelf] = await Promise.all([
        prisma.member.create({
          data: {
            gymId: gym.id,
            branchId: b1.id,
            memberCode: 'M-TR-1',
            firstName: 'Meera',
            lastName: 'Iyer',
            phone: '+919801' + String(ts).slice(-6),
            status: 'ACTIVE',
          },
        }),
        prisma.member.create({
          data: {
            gymId: gym.id,
            branchId: b1.id,
            memberCode: 'M-TR-2',
            firstName: 'Karan',
            lastName: 'Bose',
            phone: '+919802' + String(ts).slice(-6),
            status: 'ACTIVE',
          },
        }),
        prisma.member.create({
          data: {
            gymId: gym.id,
            branchId: b1.id,
            memberCode: 'M-TR-ACT',
            firstName: 'Riya',
            lastName: 'Sen',
            phone: '+919803' + String(ts).slice(-6),
            status: 'ACTIVE',
          },
        }),
        prisma.member.create({
          data: {
            gymId: gym.id,
            branchId: b1.id,
            memberCode: 'M-TR-SELF',
            firstName: 'Anil',
            lastName: 'Joshi',
            phone: '+919804' + String(ts).slice(-6),
            status: 'ACTIVE',
          },
        }),
      ]);

      await Promise.all([
        prisma.trainerAssignment.create({
          data: {
            trainerId: trainerWithPair.id,
            memberId: memberPaired.id,
            startDate: new Date(),
            status: 'ACTIVE',
            notes: 'Pre-seeded active coaching pair',
          },
        }),
        prisma.trainerAssignment.create({
          data: {
            trainerId: trainerSelf.id,
            memberId: memberSelf.id,
            startDate: new Date(),
            status: 'ACTIVE',
            notes: 'Self-trainer member plan',
          },
        }),
      ]);

      console.log(JSON.stringify({
        ts,
        orgId: org.id,
        gymId: gym.id,
        b1Id: b1.id,
        b2Id: b2.id,
        ownerId: owner.id,
        frontDeskId: frontDesk.id,
        trainerUserId: trainerUser.id,
        branchManagerId: branchManager.id,
        memberUserId: memberUser.id,
        specialtyStrengthId: specStrength.id,
        specialtyStrengthName,
        specialtyMobilityId: specMobility.id,
        specialtyMobilityName,
        trainerOpsId: trainerOps.id,
        trainerAltId: trainerAlt.id,
        trainerWithPairId: trainerWithPair.id,
        trainerCertsId: trainerCerts.id,
        trainerUnusedId: trainerUnused.id,
        trainerSelfId: trainerSelf.id,
        member1Id: member1.id,
        member2Id: member2.id,
        memberPairedId: memberPaired.id,
        memberSelfId: memberSelf.id,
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

function cleanupTrainersFixture(ids: Partial<SeededFixture>): void {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    const ids = JSON.parse(process.env.PW_CLEANUP_IDS);
    (async () => {
      await prisma.$connect();
      if (ids.gymId) {
        await prisma.trainerAssignment.deleteMany({ where: { trainer: { gymId: ids.gymId } } });
        await prisma.trainerCertification.deleteMany({ where: { trainer: { gymId: ids.gymId } } });
        await prisma.trainerSpecialty.deleteMany({ where: { trainer: { gymId: ids.gymId } } });
        await prisma.trainer.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.member.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.userGymAccess.deleteMany({ where: { gymId: ids.gymId } });
        await prisma.branch.deleteMany({ where: { gymId: ids.gymId } });
      }
      const specialtyIds = [ids.specialtyStrengthId, ids.specialtyMobilityId].filter(Boolean);
      if (specialtyIds.length > 0) {
        await prisma.specialty.deleteMany({ where: { id: { in: specialtyIds } } });
      }
      const userIds = [
        ids.ownerId,
        ids.frontDeskId,
        ids.trainerUserId,
        ids.branchManagerId,
        ids.memberUserId,
      ].filter(Boolean);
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

test.describe('Step 6 Trainers & Assignments End-to-End', () => {
  const ts = Date.now();
  const distDir = `.next-pw-trn-${ts}`;
  let fixture: SeededFixture;
  let apiProc: ChildProcessWithoutNullStreams | undefined;
  let webProc: ChildProcessWithoutNullStreams | undefined;
  let webBase = '';

  test.beforeAll(async () => {
    fixture = seedTrainersFixture(ts);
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
      cleanupTrainersFixture(fixture);
    }
  });

  test('OWNER creates trainer with specialties, filters by specialty, and verifies profile', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/trainers`);

    await expect(page.getByRole('heading', { name: 'Trainers', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Add trainer' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('input[type="file"]')).toHaveCount(0);

    await dialog.getByLabel('Trainer code', { exact: false }).fill('TRN-NEW');
    await dialog.getByLabel('First name', { exact: false }).fill('Rohan');
    await dialog.getByLabel('Last name', { exact: false }).fill('Mehta');
    await dialog.getByLabel('Phone', { exact: false }).fill('+919911' + String(ts).slice(-6));
    await dialog.getByLabel('Email', { exact: false }).fill(`rohan.mehta.${ts}@example.com`);
    await dialog.getByLabel('Bio', { exact: false }).fill('Certified barbell strength coach');

    const strengthCheckbox = dialog.getByLabel(fixture.specialtyStrengthName);
    await expect(strengthCheckbox).toBeVisible();
    await strengthCheckbox.check();

    await dialog.getByRole('button', { name: 'Create trainer' }).click();
    await expect(dialog).not.toBeVisible();

    const newRow = page.locator('tbody tr', { hasText: 'TRN-NEW' });
    await expect(newRow).toBeVisible();
    await expect(newRow).toContainText('Rohan Mehta');
    await expect(newRow).toContainText(fixture.specialtyStrengthName);

    await page.locator('#filter-specialty').selectOption(fixture.specialtyStrengthId);
    await expect(page).toHaveURL(new RegExp(`specialty=${fixture.specialtyStrengthId}`));
    await expect(page.locator('tbody tr', { hasText: 'TRN-NEW' })).toBeVisible();
    await expect(page.locator('tbody tr', { hasText: 'TRN-ALT' })).toHaveCount(0);

    await page.locator('tbody tr', { hasText: 'TRN-NEW' }).getByRole('link', { name: 'TRN-NEW' }).click();
    await expect(page.getByRole('heading', { name: 'Rohan Mehta' })).toBeVisible();
    await expect(page.getByText('Initials badge shown instead of photo')).toHaveCount(0);
    await expect(page.getByText(fixture.specialtyStrengthName)).toBeVisible();
  });

  test('OWNER adds, edits, and deletes certifications and sees Expiry chips', async ({ page }) => {
    const todayIst = getTodayIstYmd();
    const soonDate = addDaysYmd(todayIst, 10);
    const expiredDate = addDaysYmd(todayIst, -5);

    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/trainers/${fixture.trainerCertsId}`);
    await expect(page.getByRole('heading', { name: 'Vikram Singh' })).toBeVisible();

    await page.getByRole('tab', { name: /Certifications/i }).click();

    // Add expiring-soon cert (10 days)
    await page.getByRole('button', { name: 'Add certification' }).click();
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel('Certification name', { exact: false }).fill('ACE CPT');
    await dialog.getByLabel('Issuing body', { exact: false }).fill('ACE Fitness');
    await dialog.getByLabel('Issued on', { exact: false }).fill('2025-01-01');
    await dialog.getByLabel('Expires on', { exact: false }).fill(soonDate);
    await dialog.getByRole('button', { name: 'Add certification' }).click();
    await expect(dialog).not.toBeVisible();

    const aceRow = page.locator('tbody tr', { hasText: 'ACE CPT' });
    await expect(aceRow).toBeVisible();
    await expect(aceRow).toContainText('Expires in 10 days');

    // Verify duplicate cert with same name & issue date hits 409 error
    await page.getByRole('button', { name: 'Add certification' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel('Certification name', { exact: false }).fill('ACE CPT');
    await dialog.getByLabel('Issued on', { exact: false }).fill('2025-01-01');
    await dialog.getByLabel('Expires on', { exact: false }).fill(soonDate);
    await dialog.getByRole('button', { name: 'Add certification' }).click();
    await expect(dialog.getByRole('alert')).toContainText('same issue date already exists');
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    // Add expired cert and verify 'Expired' badge
    await page.getByRole('button', { name: 'Add certification' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel('Certification name', { exact: false }).fill('CPR Level 1');
    await dialog.getByLabel('Issued on', { exact: false }).fill('2024-01-01');
    await dialog.getByLabel('Expires on', { exact: false }).fill(expiredDate);
    await dialog.getByRole('button', { name: 'Add certification' }).click();
    await expect(dialog).not.toBeVisible();

    const cprRow = page.locator('tbody tr', { hasText: 'CPR Level 1' });
    await expect(cprRow).toContainText('Expired');

    // Edit CPR Level 1 -> CPR Level 2
    await cprRow.getByRole('button', { name: 'Edit' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel('Certification name', { exact: false }).fill('CPR Level 2');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.locator('tbody tr', { hasText: 'CPR Level 2' })).toBeVisible();

    // Verify list shows next cert expiry chip ('Expires in 10 days')
    await page.goto(`${webBase}/dashboard/trainers`);
    const listRow = page.locator('tbody tr', { hasText: 'TRN-CRT' });
    await expect(listRow).toContainText('Expires in 10 days');

    // Delete CPR Level 2 cleanly
    await listRow.getByRole('link', { name: 'TRN-CRT' }).click();
    await page.getByRole('tab', { name: /Certifications/i }).click();
    await page.locator('tbody tr', { hasText: 'CPR Level 2' }).getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete certification' }).click();
    await expect(page.locator('tbody tr', { hasText: 'CPR Level 2' })).toHaveCount(0);
  });

  test('OWNER assigns member from Trainer Detail, verifies Member Overview and Change trainer', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/trainers/${fixture.trainerOpsId}`);

    await page.getByRole('tab', { name: /Members/i }).click();
    await page.getByRole('button', { name: 'Assign member' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.locator(`select[name="memberId"] option[value="${fixture.member1Id}"]`)).toBeAttached();
    await dialog.locator('select[name="memberId"]').selectOption(fixture.member1Id);
    await dialog.getByLabel('Notes', { exact: false }).fill('Hypertrophy block');
    await dialog.getByRole('button', { name: 'Create assignment' }).click();
    await expect(dialog).not.toBeVisible();

    const memberRow = page.locator('tbody tr', { hasText: 'Meera Iyer' });
    await expect(memberRow).toContainText('Active');

    // Navigate to Member Detail -> Overview -> Assigned trainer & Change trainer
    await memberRow.getByRole('link', { name: 'Meera Iyer' }).click();
    await expect(page.getByRole('heading', { name: 'Meera Iyer' })).toBeVisible();
    await expect(page.getByText('Neha Kapoor (TRN-OPS)')).toBeVisible();

    await page.getByRole('button', { name: 'Change trainer' }).click();
    const changeDialog = page.getByRole('dialog');
    await expect(changeDialog.locator(`select[name="trainerId"] option[value="${fixture.trainerAltId}"]`)).toBeAttached();
    await changeDialog.locator('select[name="trainerId"]').selectOption(fixture.trainerAltId);
    await changeDialog.getByRole('button', { name: 'Create assignment' }).click();
    await expect(changeDialog).not.toBeVisible();

    await expect(page.getByText('Kabir Rao (TRN-ALT)')).toBeVisible();
  });

  test('Duplicate active trainer-member assignment shows conflict error', async ({ page }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/assignments`);

    await page.getByRole('button', { name: 'New assignment' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator(`select[name="memberId"] option[value="${fixture.memberPairedId}"]`)).toBeAttached();
    await expect(dialog.locator(`select[name="trainerId"] option[value="${fixture.trainerWithPairId}"]`)).toBeAttached();

    await dialog.locator('select[name="memberId"]').selectOption(fixture.memberPairedId);
    await dialog.locator('select[name="trainerId"]').selectOption(fixture.trainerWithPairId);
    await dialog.getByRole('button', { name: 'Create assignment' }).click();

    await expect(dialog.getByRole('alert')).toContainText('already actively assigned to this trainer');
    await expect(dialog).toBeVisible();
  });

  test('OWNER delete trainer shows friendly error when records exist, deletes unused trainer', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);

    // Trainer with assignment records -> 409 friendly error
    await page.goto(`${webBase}/dashboard/trainers/${fixture.trainerWithPairId}`);
    await page.getByRole('button', { name: 'Delete trainer' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete trainer' }).click();
    await expect(
      page.getByText('This trainer has records and cannot be deleted. Mark them inactive instead.'),
    ).toBeVisible();

    // Unused trainer -> deletes cleanly and redirects
    await page.goto(`${webBase}/dashboard/trainers/${fixture.trainerUnusedId}`);
    await page.getByRole('button', { name: 'Delete trainer' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete trainer' }).click();
    await expect(page).toHaveURL(/\/dashboard\/trainers$/);
    await expect(page.locator('tbody tr', { hasText: 'TRN-DEL' })).toHaveCount(0);
  });

  test('FRONT_DESK can create and end assignments but sees no trainer edit controls', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.frontDeskId);

    await page.goto(`${webBase}/dashboard/trainers`);
    await expect(page.getByRole('heading', { name: 'Trainers', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add trainer' })).toHaveCount(0);

    await page.goto(`${webBase}/dashboard/trainers/${fixture.trainerOpsId}`);
    await expect(page.getByRole('heading', { name: 'Neha Kapoor' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit trainer' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete trainer' })).toHaveCount(0);
    await page.getByRole('tab', { name: /Certifications/i }).click();
    await expect(page.getByRole('button', { name: 'Add certification' })).toHaveCount(0);

    await page.goto(`${webBase}/dashboard/assignments`);
    await page.getByRole('button', { name: 'New assignment' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator(`select[name="memberId"] option[value="${fixture.member2Id}"]`)).toBeAttached();
    await expect(dialog.locator(`select[name="trainerId"] option[value="${fixture.trainerOpsId}"]`)).toBeAttached();
    await dialog.locator('select[name="memberId"]').selectOption(fixture.member2Id);
    await dialog.locator('select[name="trainerId"]').selectOption(fixture.trainerOpsId);
    await dialog.getByRole('button', { name: 'Create assignment' }).click();
    await expect(dialog).not.toBeVisible();

    const row = page.locator('tbody tr', { hasText: 'Karan Bose' });
    await expect(row).toContainText('Active');
    await row.getByRole('button', { name: 'End assignment' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'End assignment' }).click();
    await expect(row).toContainText('Completed');
  });

  test('TRAINER sees read-only own profile and only own assignments', async ({ page }) => {
    await signInAsDevUser(page, webBase, fixture.trainerUserId);

    await page.goto(`${webBase}/dashboard/trainers`);
    await expect(page.getByRole('heading', { name: 'Devika Iyer' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add trainer' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit trainer' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete trainer' })).toHaveCount(0);
    await page.getByRole('tab', { name: /Members/i }).click();
    await expect(page.getByText('Anil Joshi')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Assign member' })).toHaveCount(0);

    // Direct navigation to another trainer shows error
    await page.goto(`${webBase}/dashboard/trainers/${fixture.trainerWithPairId}`);
    await expect(page.getByText('Trainers can only view their own profile.')).toBeVisible();

    // Assignments screen hides trainer filter and action buttons, shows only own assignments
    await page.goto(`${webBase}/dashboard/assignments`);
    await expect(page.locator('#filter-trainer')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'New assignment' })).toHaveCount(0);
    await expect(page.locator('tbody tr', { hasText: 'Anil Joshi' })).toBeVisible();
    await expect(page.locator('tbody tr', { hasText: 'Riya Sen' })).toHaveCount(0);
  });

  test('Branch-scoped MANAGER sees Trainers read-only without create/edit/delete controls', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.branchManagerId);

    await page.goto(`${webBase}/dashboard/trainers`);
    await expect(page.getByRole('heading', { name: 'Trainers', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add trainer' })).toHaveCount(0);

    await page.goto(`${webBase}/dashboard/trainers/${fixture.trainerOpsId}`);
    await expect(page.getByRole('heading', { name: 'Neha Kapoor' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit trainer' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete trainer' })).toHaveCount(0);
  });

  test('MEMBER is redirected away from Trainers and Assignments screens', async ({ page }) => {
    await signInAsDevUser(page, webBase, fixture.memberUserId);

    await page.goto(`${webBase}/dashboard/trainers`);
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto(`${webBase}/dashboard/assignments`);
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});

