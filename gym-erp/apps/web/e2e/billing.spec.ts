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
  branchManagerId: string;
  frontDeskId: string;
  trainerUserId: string;
  memberUserId: string;
  planId: string;
  memberNonGstId: string;
  memberGstId: string;
  memberCancelId: string;
  memberSeqId: string;
  memberB2Id: string;
  memberDetailId: string;
  seededB1InvoiceNumber: string;
  seededB2InvoiceNumber: string;
}

function getTodayIstYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function seedBillingFixture(ts: number): SeededFixture {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    (async () => {
      await prisma.$connect();
      const ts = ${ts};

      const org = await prisma.organization.create({
        data: { name: 'PW Billing Group', slug: 'pw-bill-org-' + ts, email: 'pw-bill-org-' + ts + '@example.com' },
      });

      const [owner, branchManager, frontDesk, trainerUser, memberUser] = await Promise.all([
        prisma.user.create({ data: { organizationId: org.id, name: 'Bill Owner', email: 'pw-bill-own-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Bill BranchMgr', email: 'pw-bill-mgr-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Bill FrontDesk', email: 'pw-bill-fd-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Bill Trainer', email: 'pw-bill-trn-' + ts + '@example.com' } }),
        prisma.user.create({ data: { organizationId: org.id, name: 'Bill Member', email: 'pw-bill-mem-' + ts + '@example.com' } }),
      ]);

      const gym = await prisma.gym.create({
        data: {
          organizationId: org.id,
          name: 'PW Iron Club',
          slug: 'pw-bill-gym-' + ts,
          status: 'ACTIVE',
          currency: 'INR',
          address: '42 MG Road, Bengaluru 560001',
          phone: '+918040001234',
          gstEnabled: true,
          gstin: '29ABCDE1234F1Z5',
          gstStateCode: '29',
          defaultGstRate: 18,
          defaultSacCode: '999722',
        },
      });

      const [b1, b2] = await Promise.all([
        prisma.branch.create({ data: { gymId: gym.id, name: 'Indiranagar', slug: 'pw-bill-b1-' + ts } }),
        prisma.branch.create({ data: { gymId: gym.id, name: 'Koramangala', slug: 'pw-bill-b2-' + ts } }),
      ]);

      await prisma.userGymAccess.createMany({
        data: [
          { userId: owner.id, gymId: gym.id, branchId: null, role: 'OWNER' },
          { userId: branchManager.id, gymId: gym.id, branchId: b1.id, role: 'MANAGER' },
          { userId: frontDesk.id, gymId: gym.id, branchId: b1.id, role: 'FRONT_DESK' },
          { userId: trainerUser.id, gymId: gym.id, branchId: b1.id, role: 'TRAINER' },
          { userId: memberUser.id, gymId: gym.id, branchId: null, role: 'MEMBER' },
        ],
      });

      const plan = await prisma.membershipPlan.create({
        data: { gymId: gym.id, code: 'BILL-GOLD-' + ts, name: 'Gold Billing Plan', isActive: true },
      });
      await prisma.membershipPlanVersion.create({
        data: {
          planId: plan.id,
          version: 1,
          name: 'Monthly Gold',
          durationDays: 30,
          price: 3000,
          currency: 'INR',
          maxFreezeDays: 5,
          isActive: true,
        },
      });

      const phoneTail = String(ts).slice(-6);
      const [memberNonGst, memberGst, memberCancel, memberSeq, memberB2, memberDetail] =
        await Promise.all([
          prisma.member.create({
            data: { gymId: gym.id, branchId: b1.id, memberCode: 'BM-NG1', firstName: 'Aarav', lastName: 'Sharma', phone: '+919811' + phoneTail },
          }),
          prisma.member.create({
            data: { gymId: gym.id, branchId: b1.id, memberCode: 'BM-GST', firstName: 'Diya', lastName: 'Patel', phone: '+919812' + phoneTail },
          }),
          prisma.member.create({
            data: { gymId: gym.id, branchId: b1.id, memberCode: 'BM-CAN', firstName: 'Kabir', lastName: 'Verma', phone: '+919813' + phoneTail },
          }),
          prisma.member.create({
            data: { gymId: gym.id, branchId: b1.id, memberCode: 'BM-SEQ', firstName: 'Neha', lastName: 'Nair', phone: '+919814' + phoneTail },
          }),
          prisma.member.create({
            data: { gymId: gym.id, branchId: b2.id, memberCode: 'BM-B2', firstName: 'Rohan', lastName: 'Gupta', phone: '+919815' + phoneTail },
          }),
          prisma.member.create({
            data: { gymId: gym.id, branchId: b1.id, memberCode: 'BM-DET', firstName: 'Sanya', lastName: 'Joshi', phone: '+919816' + phoneTail },
          }),
        ]);

      // Seed one b1 invoice and one b2 invoice for branch scope / filter verification
      const seq1 = await prisma.$queryRawUnsafe(
        'SELECT public.fn_next_member_invoice_number($1) AS num',
        gym.id,
      );
      const seq2 = await prisma.$queryRawUnsafe(
        'SELECT public.fn_next_member_invoice_number($1) AS num',
        gym.id,
      );
      const seededB1InvoiceNumber = seq1[0].num;
      const seededB2InvoiceNumber = seq2[0].num;

      await prisma.memberInvoice.create({
        data: {
          gymId: gym.id,
          memberId: memberNonGst.id,
          invoiceNumber: seededB1InvoiceNumber,
          currency: 'INR',
          dueDate: new Date('2026-12-25T00:00:00.000Z'),
          status: 'PENDING',
          subtotal: 500,
          discountAmount: 0,
          taxAmount: 0,
          totalAmount: 500,
          isGst: false,
          notes: 'B1 Seed Locker Fee',
        },
      });
      await prisma.memberInvoice.create({
        data: {
          gymId: gym.id,
          memberId: memberB2.id,
          invoiceNumber: seededB2InvoiceNumber,
          currency: 'INR',
          dueDate: new Date('2026-12-25T00:00:00.000Z'),
          status: 'PENDING',
          subtotal: 750,
          discountAmount: 0,
          taxAmount: 0,
          totalAmount: 750,
          isGst: false,
          notes: 'B2 Seed Cross-Branch Fee',
        },
      });

      console.log(JSON.stringify({
        ts,
        orgId: org.id,
        gymId: gym.id,
        b1Id: b1.id,
        b2Id: b2.id,
        ownerId: owner.id,
        branchManagerId: branchManager.id,
        frontDeskId: frontDesk.id,
        trainerUserId: trainerUser.id,
        memberUserId: memberUser.id,
        planId: plan.id,
        memberNonGstId: memberNonGst.id,
        memberGstId: memberGst.id,
        memberCancelId: memberCancel.id,
        memberSeqId: memberSeq.id,
        memberB2Id: memberB2.id,
        memberDetailId: memberDetail.id,
        seededB1InvoiceNumber,
        seededB2InvoiceNumber,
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

function cleanupBillingFixture(ids: Partial<SeededFixture>): void {
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient({ datasourceUrl: process.env.PW_ADMIN_URL });
    const ids = JSON.parse(process.env.PW_CLEANUP_IDS);
    (async () => {
      await prisma.$connect();
      const userIds = [
        ids.ownerId,
        ids.branchManagerId,
        ids.frontDeskId,
        ids.trainerUserId,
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
          await prisma.memberPayment.deleteMany({ where: { invoice: { gymId: ids.gymId } } });
          await prisma.memberInvoice.deleteMany({ where: { gymId: ids.gymId } });
          await prisma.memberInvoiceSequence.deleteMany({ where: { gymId: ids.gymId } });
          await prisma.memberSubscription.deleteMany({ where: { member: { gymId: ids.gymId } } });
          await prisma.membershipPlanVersion.deleteMany({ where: { plan: { gymId: ids.gymId } } });
          await prisma.membershipPlan.deleteMany({ where: { gymId: ids.gymId } });
          await prisma.member.deleteMany({ where: { gymId: ids.gymId } });
          await prisma.userGymAccess.deleteMany({ where: { gymId: ids.gymId } });
          await prisma.branch.deleteMany({ where: { gymId: ids.gymId } });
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

async function createInvoiceViaSheet(
  page: Page,
  opts: {
    memberId?: string;
    subtotal: string;
    discount?: string;
    isGst: boolean;
    gstRate?: string;
    supplierStateCode?: string;
    placeOfSupply?: string;
    customerGstin?: string;
    notes?: string;
  },
): Promise<{ id: string; invoiceNumber: string; totalAmount: string; taxAmount: string }> {
  await page.getByRole('button', { name: 'New invoice' }).click();
  const dialog = page.locator('dialog[open]').last();
  await expect(dialog).toBeVisible();

  if (opts.memberId) {
    const memberSel = dialog.locator('select[name="memberId"]');
    await expect(memberSel.locator(`option[value="${opts.memberId}"]`)).toBeAttached();
    await memberSel.selectOption(opts.memberId);
  }

  await dialog.locator('input[name="subtotal"]').fill(opts.subtotal);
  if (opts.discount !== undefined) {
    await dialog.locator('input[name="discountAmount"]').fill(opts.discount);
  }

  const gstCheckbox = dialog.locator('input[name="isGst"]');
  if (opts.isGst) {
    await gstCheckbox.check();
    if (opts.gstRate !== undefined) {
      await dialog.locator('input[name="gstRate"]').fill(opts.gstRate);
    }
    if (opts.supplierStateCode !== undefined) {
      await dialog.locator('input[name="supplierStateCode"]').fill(opts.supplierStateCode);
    }
    if (opts.placeOfSupply !== undefined) {
      await dialog.locator('input[name="placeOfSupply"]').fill(opts.placeOfSupply);
    }
    if (opts.customerGstin !== undefined) {
      await dialog.locator('input[name="customerGstin"]').fill(opts.customerGstin);
    }
  } else {
    await gstCheckbox.uncheck();
  }

  if (opts.notes !== undefined) {
    await dialog.locator('textarea[name="notes"]').fill(opts.notes);
  }

  const createResPromise = page.waitForResponse(
    (res) => res.url().includes('/api/v1/member-invoices') && res.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: 'Create invoice' }).click();
  const createRes = await createResPromise;
  expect(createRes.status()).toBe(201);
  const body = (await createRes.json()) as {
    id: string;
    invoiceNumber: string;
    totalAmount: string;
    taxAmount: string;
  };
  await expect(dialog).not.toBeVisible();
  return body;
}

test.describe('Step 7 Billing End-to-End', () => {
  const ts = Date.now();
  const distDir = `.next-pw-bill-${ts}`;
  let fixture: SeededFixture;
  let apiProc: ChildProcessWithoutNullStreams | undefined;
  let webProc: ChildProcessWithoutNullStreams | undefined;
  let webBase = '';

  test.beforeAll(async () => {
    fixture = seedBillingFixture(ts);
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
      cleanupBillingFixture(fixture);
    }
  });

  test('OWNER: creates non-GST invoice, partial pay (Partially paid), full pay (Paid), and partial refund', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/billing`);
    await expect(page.getByRole('heading', { name: 'Billing', exact: true })).toBeVisible();

    const created = await createInvoiceViaSheet(page, {
      memberId: fixture.memberNonGstId,
      subtotal: '1000',
      isGst: false,
      notes: 'Non-GST PT Pack',
    });
    expect(created.totalAmount).toBe('1000.00');
    expect(created.taxAmount).toBe('0.00');

    const row = page.locator('tbody tr', { hasText: created.invoiceNumber });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Pending');
    await row.click();

    const drawer = page.locator('dialog[open]').first();
    await expect(drawer).toContainText(created.invoiceNumber);

    // Partial payment 400 -> Partially paid
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await drawer.locator('input[name="amount"]').fill('400');
    await drawer.locator('select[name="gateway"]').selectOption('UPI');
    await drawer.locator('input[name="gatewayRef"]').fill(`UPI-${ts}-1`);
    await drawer.getByRole('button', { name: 'Save payment' }).click();

    await expect(drawer).toContainText('Partially paid');
    await expect(drawer).toContainText('₹600.00');

    // Remaining 600 -> Paid
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await expect(drawer.locator('input[name="amount"]')).toHaveValue('600.00');
    await drawer.locator('select[name="gateway"]').selectOption('CASH');
    await drawer.getByRole('button', { name: 'Save payment' }).click();

    await expect(drawer).toContainText('Paid');
    await expect(drawer).toContainText('₹0.00');

    // Partial refund 150 of CASH payment -> Partially paid again
    await drawer.locator('li', { hasText: '₹600.00' }).getByRole('button', { name: 'Refund' }).click();
    const refundDialog = page.locator('dialog[open]').filter({ hasText: 'Refund payment?' });
    await expect(refundDialog).toBeVisible();
    await refundDialog.locator('input[type="number"]').fill('150');
    await refundDialog.getByPlaceholder('Reason for refund...').fill('Partial adjustment');
    await refundDialog.getByRole('button', { name: 'Confirm refund' }).click();

    await expect(refundDialog).not.toBeVisible();
    await expect(drawer).toContainText('Partially paid');
    await expect(drawer).toContainText('Refunded: ₹150.00');
  });

  test('GST same state shows CGST + SGST and different state shows IGST matching API response', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/billing`);

    // 1. Same state (29 vs 29 -> 9% CGST + 9% SGST on 1000 = 1180)
    await page.getByRole('button', { name: 'New invoice' }).click();
    let dialog = page.locator('dialog[open]').last();
    await dialog.locator('select[name="memberId"]').selectOption(fixture.memberGstId);
    await dialog.locator('input[name="subtotal"]').fill('1000');
    await dialog.locator('input[name="isGst"]').check();
    await dialog.locator('input[name="gstRate"]').fill('18');
    await dialog.locator('input[name="supplierStateCode"]').fill('29');
    await dialog.locator('input[name="placeOfSupply"]').fill('29');
    await expect(dialog).toContainText('CGST (9%)');
    await expect(dialog).toContainText('SGST (9%)');
    await expect(dialog).toContainText('₹90.00');
    await expect(dialog).toContainText('₹1,180.00');

    const intraResPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/member-invoices') && res.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Create invoice' }).click();
    const intraBody = await (await intraResPromise).json();
    expect(intraBody.cgstAmount).toBe('90.00');
    expect(intraBody.sgstAmount).toBe('90.00');
    expect(intraBody.igstAmount).toBe('0.00');
    expect(intraBody.totalAmount).toBe('1180.00');
    await expect(dialog).not.toBeVisible();

    await page.locator('tbody tr', { hasText: intraBody.invoiceNumber }).click();
    let drawer = page.locator('dialog[open]').first();
    await expect(drawer).toContainText('CGST (9%)');
    await expect(drawer).toContainText('SGST (9%)');
    await expect(drawer).toContainText('₹1,180.00');
    await drawer.getByRole('button', { name: 'Close panel' }).click();

    // 2. Different state (29 vs 27 -> 18% IGST on 1000 = 1180)
    await page.getByRole('button', { name: 'New invoice' }).click();
    dialog = page.locator('dialog[open]').last();
    await dialog.locator('select[name="memberId"]').selectOption(fixture.memberGstId);
    await dialog.locator('input[name="subtotal"]').fill('1000');
    await dialog.locator('input[name="isGst"]').check();
    await dialog.locator('input[name="gstRate"]').fill('18');
    await dialog.locator('input[name="supplierStateCode"]').fill('29');
    await dialog.locator('input[name="placeOfSupply"]').fill('27');
    await dialog.locator('input[name="customerGstin"]').fill('27XYZAB5678C1Z2');
    await expect(dialog).toContainText('IGST (18%)');
    await expect(dialog).toContainText('₹180.00');
    await expect(dialog).toContainText('₹1,180.00');

    const interResPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/member-invoices') && res.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Create invoice' }).click();
    const interBody = await (await interResPromise).json();
    expect(interBody.cgstAmount).toBe('0.00');
    expect(interBody.sgstAmount).toBe('0.00');
    expect(interBody.igstAmount).toBe('180.00');
    expect(interBody.totalAmount).toBe('1180.00');
    await expect(dialog).not.toBeVisible();

    await page.locator('tbody tr', { hasText: interBody.invoiceNumber }).click();
    drawer = page.locator('dialog[open]').first();
    await expect(drawer).toContainText('IGST (18%)');
    await expect(drawer).toContainText('₹180.00');
    await expect(drawer).toContainText('₹1,180.00');
  });

  test('Invalid GSTIN shows a plain validation error', async ({ page }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/billing`);

    await page.getByRole('button', { name: 'New invoice' }).click();
    const dialog = page.locator('dialog[open]').last();
    await dialog.locator('select[name="memberId"]').selectOption(fixture.memberGstId);
    await dialog.locator('input[name="subtotal"]').fill('500');
    await dialog.locator('input[name="isGst"]').check();
    await dialog.locator('input[name="placeOfSupply"]').fill('29');
    await dialog.locator('input[name="customerGstin"]').fill('NOT-A-VALID-GSTIN');
    await dialog.getByRole('button', { name: 'Create invoice' }).click();

    await expect(dialog).toContainText('Customer GSTIN must be 15 valid uppercase characters');
    await expect(dialog).toBeVisible();
  });

  test('Overpayment and lowering total below paid are blocked with plain errors', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/billing`);

    const created = await createInvoiceViaSheet(page, {
      memberId: fixture.memberCancelId,
      subtotal: '800',
      isGst: false,
      notes: 'Overpay guard test',
    });

    await page.locator('tbody tr', { hasText: created.invoiceNumber }).click();
    const drawer = page.locator('dialog[open]').first();

    // Overpayment blocked with plain error
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await drawer.locator('input[name="amount"]').fill('950');
    await drawer.getByRole('button', { name: 'Save payment' }).click();
    await expect(drawer).toContainText('Payment amount cannot exceed the remaining balance');

    // Valid partial payment 500
    await drawer.locator('input[name="amount"]').fill('500');
    await drawer.getByRole('button', { name: 'Save payment' }).click();
    await expect(drawer).toContainText('Partially paid');

    // Trying to edit subtotal down to 300 (< 500 paid) hits plain API error
    await drawer.getByRole('button', { name: 'Edit invoice' }).click();
    await drawer.locator('input[name="subtotal"]').fill('300');
    await drawer.getByRole('button', { name: 'Save invoice', exact: true }).click();
    await expect(drawer.getByRole('alert')).toContainText(
      'Cannot lower invoice total below what has already been paid.',
    );
  });

  test('Cancel Pending invoice works and Cancel invoice with payment shows "Refund them first."', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/billing`);

    // 1. Pending invoice cancels cleanly
    const pendingInv = await createInvoiceViaSheet(page, {
      memberId: fixture.memberCancelId,
      subtotal: '400',
      isGst: false,
      notes: 'Cancel pending test',
    });
    await page.locator('tbody tr', { hasText: pendingInv.invoiceNumber }).click();
    let drawer = page.locator('dialog[open]').first();
    await drawer.getByRole('button', { name: 'Cancel invoice' }).click();
    let confirmDlg = page.locator('dialog[open]').filter({ hasText: 'Cancel invoice?' });
    await confirmDlg.locator('textarea').fill('Member changed plan');
    await confirmDlg.getByRole('button', { name: 'Cancel invoice' }).click();
    await expect(confirmDlg).not.toBeVisible();
    await expect(drawer).toContainText('Cancelled');
    await drawer.getByRole('button', { name: 'Close panel' }).click();

    // 2. Invoice with payment cannot be cancelled until refunded
    const paidInv = await createInvoiceViaSheet(page, {
      memberId: fixture.memberCancelId,
      subtotal: '600',
      isGst: false,
      notes: 'Cancel with payment test',
    });
    await page.locator('tbody tr', { hasText: paidInv.invoiceNumber }).click();
    drawer = page.locator('dialog[open]').first();
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await drawer.locator('input[name="amount"]').fill('200');
    await drawer.getByRole('button', { name: 'Save payment' }).click();
    await expect(drawer).toContainText('Partially paid');

    await drawer.getByRole('button', { name: 'Cancel invoice' }).click();
    confirmDlg = page.locator('dialog[open]').filter({ hasText: 'Cancel invoice?' });
    await confirmDlg.locator('textarea').fill('Attempt cancel before refund');
    await confirmDlg.getByRole('button', { name: 'Cancel invoice' }).click();
    await expect(confirmDlg).not.toBeVisible();
    await expect(drawer.getByRole('alert')).toContainText(
      'This invoice has payments. Refund them first.',
    );
  });

  test('Mark overdue works for OWNER and MANAGER', async ({ page }) => {
    // 1. OWNER marks an invoice overdue
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/billing`);

    const ownerInv = await createInvoiceViaSheet(page, {
      memberId: fixture.memberCancelId,
      subtotal: '350',
      isGst: false,
      notes: 'Owner overdue test',
    });
    await page.locator('tbody tr', { hasText: ownerInv.invoiceNumber }).click();
    let drawer = page.locator('dialog[open]').first();
    await drawer.getByRole('button', { name: 'Mark overdue' }).click();
    let overdueDlg = page.locator('dialog[open]').filter({ hasText: 'Mark invoice as overdue?' });
    await overdueDlg.getByRole('button', { name: 'Mark overdue' }).click();
    await expect(overdueDlg).not.toBeVisible();
    await expect(drawer).toContainText('Overdue');

    // 2. MANAGER marks an own-branch invoice overdue
    await signInAsDevUser(page, webBase, fixture.branchManagerId);
    await page.goto(`${webBase}/dashboard/billing`);

    const mgrInv = await createInvoiceViaSheet(page, {
      memberId: fixture.memberCancelId,
      subtotal: '450',
      isGst: false,
      notes: 'Manager overdue test',
    });
    await page.locator('tbody tr', { hasText: mgrInv.invoiceNumber }).click();
    drawer = page.locator('dialog[open]').first();
    await drawer.getByRole('button', { name: 'Mark overdue' }).click();
    overdueDlg = page.locator('dialog[open]').filter({ hasText: 'Mark invoice as overdue?' });
    await overdueDlg.getByRole('button', { name: 'Mark overdue' }).click();
    await expect(overdueDlg).not.toBeVisible();
    await expect(drawer).toContainText('Overdue');
  });

  test('Invoice numbers are sequential and unique when two are created quickly', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/billing`);

    const inv1 = await createInvoiceViaSheet(page, {
      memberId: fixture.memberSeqId,
      subtotal: '250',
      isGst: false,
      notes: 'Seq test 1',
    });
    const inv2 = await createInvoiceViaSheet(page, {
      memberId: fixture.memberSeqId,
      subtotal: '300',
      isGst: false,
      notes: 'Seq test 2',
    });

    expect(inv1.invoiceNumber).not.toBe(inv2.invoiceNumber);
    const seqNum1 = Number(inv1.invoiceNumber.split('-').pop());
    const seqNum2 = Number(inv2.invoiceNumber.split('-').pop());
    expect(seqNum2).toBe(seqNum1 + 1);
  });

  test('FRONT_DESK can create invoices and record payments, without edit, cancel, refund, or overdue controls', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.frontDeskId);
    await page.goto(`${webBase}/dashboard/billing`);

    const fdInv = await createInvoiceViaSheet(page, {
      memberId: fixture.memberSeqId,
      subtotal: '700',
      isGst: false,
      notes: 'Front desk fee',
    });

    await page.locator('tbody tr', { hasText: fdInv.invoiceNumber }).click();
    const drawer = page.locator('dialog[open]').first();
    await expect(drawer).toContainText(fdInv.invoiceNumber);

    // Edit, Mark overdue, Cancel buttons must not exist for FRONT_DESK
    await expect(drawer.getByRole('button', { name: 'Edit invoice' })).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: 'Mark overdue' })).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: 'Cancel invoice' })).toHaveCount(0);

    // Can record payment
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await drawer.locator('input[name="amount"]').fill('300');
    await drawer.locator('select[name="gateway"]').selectOption('CARD');
    await drawer.getByRole('button', { name: 'Save payment' }).click();

    await expect(drawer).toContainText('Partially paid');
    // Refund button must not exist for FRONT_DESK
    await expect(drawer.getByRole('button', { name: 'Refund' })).toHaveCount(0);
  });

  test('TRAINER and MEMBER cannot see Billing nav and are redirected away from /dashboard/billing', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.trainerUserId);
    await expect(page.locator('aside nav a', { hasText: 'Billing' })).toHaveCount(0);
    await page.goto(`${webBase}/dashboard/billing`);
    await expect(page).toHaveURL(/\/dashboard$/);

    await signInAsDevUser(page, webBase, fixture.memberUserId);
    await expect(page.locator('aside nav a', { hasText: 'Billing' })).toHaveCount(0);
    await page.goto(`${webBase}/dashboard/billing`);
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('Branch-scoped MANAGER sees only own-branch invoices', async ({ page }) => {
    await signInAsDevUser(page, webBase, fixture.branchManagerId);
    await page.goto(`${webBase}/dashboard/billing`);

    await expect(page.locator('select[name="branch"]')).toHaveCount(0);
    await expect(
      page.locator('tbody tr', { hasText: fixture.seededB1InvoiceNumber }),
    ).toBeVisible();
    await expect(
      page.locator('tbody tr', { hasText: fixture.seededB2InvoiceNumber }),
    ).toHaveCount(0);
  });

  test('Filters and tab state survive a page refresh', async ({ page }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/billing`);

    // Filter Invoices tab by status OVERDUE + search
    await page.locator('select[name="status"]').selectOption('PENDING');
    await page.locator('input[name="search"]').fill(fixture.seededB1InvoiceNumber);
    await expect(page).toHaveURL(new RegExp(`search=${fixture.seededB1InvoiceNumber}`));
    await page.reload();

    await expect(page.locator('select[name="status"]')).toHaveValue('PENDING');
    await expect(page.locator('input[name="search"]')).toHaveValue(fixture.seededB1InvoiceNumber);
    await expect(
      page.locator('tbody tr', { hasText: fixture.seededB1InvoiceNumber }),
    ).toBeVisible();

    // Switch to Payments tab, choose method + status, reload, and confirm preserved
    await page.getByRole('tab', { name: 'Payments' }).click();
    await expect(page).toHaveURL(/tab=payments/);
    await page.locator('select[name="method"]').selectOption('UPI');
    await page.locator('select[name="status"]').selectOption('SUCCESS');
    await expect(page).toHaveURL(/method=UPI/);
    await expect(page).toHaveURL(/status=SUCCESS/);

    await page.reload();
    await expect(page.getByRole('tab', { name: 'Payments' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.locator('select[name="method"]')).toHaveValue('UPI');
    await expect(page.locator('select[name="status"]')).toHaveValue('SUCCESS');
    const todayIst = getTodayIstYmd();
    await expect(page.locator('input[name="to"]')).toHaveValue(todayIst);

    // Clear filters on Payments tab and confirm clicking a payment row opens its invoice drawer
    await page.locator('select[name="method"]').selectOption('');
    await page.locator('select[name="status"]').selectOption('');
    await page.locator('input[name="search"]').fill('');
    const firstPayRow = page.locator('tbody tr').first();
    await expect(firstPayRow).toBeVisible();
    await firstPayRow.click();
    await expect(page.locator('dialog[open]').first()).toContainText('Payment history');
  });

  test('Print view renders invoice number and totals in print media', async ({ page }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);
    await page.goto(`${webBase}/dashboard/billing`);

    await page.locator('tbody tr', { hasText: fixture.seededB1InvoiceNumber }).click();
    const drawer = page.locator('dialog[open]').first();
    await expect(drawer).toContainText(fixture.seededB1InvoiceNumber);

    await page.emulateMedia({ media: 'print' });
    const printSheet = page.locator('.invoice-print-sheet');
    await expect(printSheet).toBeVisible();
    await expect(printSheet.locator('header')).toBeVisible();
    await expect(printSheet.locator('footer')).toBeVisible();
    await expect(printSheet.locator('footer')).toContainText('PW Iron Club');
    await expect(printSheet).toContainText('PW Iron Club');
    await expect(printSheet).toContainText(fixture.seededB1InvoiceNumber);
    await expect(printSheet).toContainText('₹500.00');
    await expect(printSheet).toContainText('Aarav Sharma');
    await page.emulateMedia({ media: 'screen' });
  });

  test('Member detail shows outstanding balance & invoice shortcuts, and Subscriptions toast creates pre-filled invoice', async ({
    page,
  }) => {
    await signInAsDevUser(page, webBase, fixture.ownerId);

    // 1. Subscriptions "Add subscription" -> toast "Create invoice" action -> pre-filled sheet
    await page.goto(`${webBase}/dashboard/subscriptions`);
    await page.getByRole('button', { name: 'Add subscription' }).click();
    const subDlg = page.locator('dialog[open]').last();
    await expect(
      subDlg.locator(`select[name="memberId"] option[value="${fixture.memberDetailId}"]`),
    ).toBeAttached();
    await subDlg.locator('select[name="memberId"]').selectOption(fixture.memberDetailId);
    const planSel = subDlg.locator('select[name="planVersionId"]');
    await expect(planSel.locator('option')).toHaveCount(2);
    const planVersionVal = await planSel.locator('option').nth(1).getAttribute('value');
    await planSel.selectOption(planVersionVal!);
    await subDlg.getByRole('button', { name: 'Create subscription' }).click();
    await expect(subDlg).not.toBeVisible();

    const toastAction = page.locator('.toast-popover').getByRole('button', { name: 'Create invoice' });
    await expect(toastAction).toBeVisible();
    await toastAction.click();

    const invSheet = page.locator('dialog[open]').last();
    await expect(invSheet).toBeVisible();
    await expect(invSheet.locator('select[name="memberId"]')).toHaveValue(fixture.memberDetailId);
    await expect(invSheet.locator('input[name="subtotal"]')).toHaveValue('3000');
    await invSheet.locator('input[name="isGst"]').uncheck();

    const createdFromSubPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/member-invoices') && res.request().method() === 'POST',
    );
    await invSheet.getByRole('button', { name: 'Create invoice' }).click();
    const createdFromSub = await (await createdFromSubPromise).json();
    expect(createdFromSub.totalAmount).toBe('3000.00');
    await expect(invSheet).not.toBeVisible();

    // 2. Member detail Overview shows outstanding balance + Invoices tab "Record payment" shortcut
    await page.goto(`${webBase}/dashboard/members/${fixture.memberDetailId}`);
    await expect(page.getByText('Outstanding balance')).toBeVisible();
    await expect(page.getByText('₹3,000.00')).toBeVisible();

    await page.getByRole('tab', { name: 'Invoices' }).click();
    const invRow = page.locator('tbody tr', { hasText: createdFromSub.invoiceNumber });
    await expect(invRow).toBeVisible();
    await invRow.getByRole('button', { name: 'Record payment' }).click();

    const drawer = page.locator('dialog[open]').first();
    await expect(drawer).toContainText(createdFromSub.invoiceNumber);
    await expect(drawer.locator('input[name="amount"]')).toHaveValue('3000.00');
    await drawer.getByRole('button', { name: 'Save payment' }).click();
    await expect(drawer).toContainText('Paid');
    await drawer.getByRole('button', { name: 'Close panel' }).click();

    // Member detail Renew -> toast "Create invoice" action opens pre-filled sheet
    await page.getByRole('tab', { name: 'Subscriptions' }).click();
    await page.getByRole('button', { name: 'Renew' }).click();
    const renewDlg = page.locator('dialog[open]').last();
    await renewDlg.getByRole('button', { name: 'Create subscription' }).click();
    await expect(renewDlg).not.toBeVisible();

    const renewToastAction = page
      .locator('.toast-popover')
      .getByRole('button', { name: 'Create invoice' });
    await expect(renewToastAction).toBeVisible();
    await renewToastAction.click();
    const renewInvSheet = page.locator('dialog[open]').last();
    await expect(renewInvSheet).toContainText('Sanya Joshi (BM-DET)');
    await expect(renewInvSheet.locator('input[name="subtotal"]')).toHaveValue('3000');
    await renewInvSheet.getByRole('button', { name: 'Cancel' }).click();
  });
});

