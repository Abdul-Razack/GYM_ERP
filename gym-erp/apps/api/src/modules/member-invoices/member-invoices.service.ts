import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MemberInvoiceStatus, MemberPaymentStatus, Prisma } from '@gym-erp/database';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { PaginatedResult, resolveScopedBranchId } from '../../common/dto/pagination-query.dto';
import { getIstCurrentMonthBoundsUtc } from '../../common/utils/ist-date.util';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { calculateGstBreakdown, round2 } from '../billing/billing-gst.util';
import {
  MEMBER_INVOICE_INCLUDE,
  MemberInvoiceSummaryView,
  MemberInvoiceView,
  serializeMemberInvoice,
} from '../billing/billing.types';
import {
  CancelMemberInvoiceDto,
  CreateMemberInvoiceDto,
  QueryMemberInvoicesDto,
  QueryMemberInvoiceSummaryDto,
  UpdateMemberInvoiceDto,
} from './dto/member-invoice.dto';

function computeInvoiceNetPaid(
  payments: readonly {
    amount: Prisma.Decimal;
    refundedAmount: Prisma.Decimal;
    status: MemberPaymentStatus;
  }[],
): number {
  return round2(
    payments.reduce((sum, p) => {
      if (p.status !== MemberPaymentStatus.SUCCESS && p.status !== MemberPaymentStatus.REFUNDED) {
        return sum;
      }
      return sum + Math.max(0, Number(p.amount) - Number(p.refundedAmount));
    }, 0),
  );
}

@Injectable()
export class MemberInvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async create(
    tenant: AuthenticatedTenantContext,
    dto: CreateMemberInvoiceDto,
  ): Promise<MemberInvoiceView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const [gym, member] = await Promise.all([
          tx.gym.findUniqueOrThrow({
            where: { id: tenant.gymId },
            select: {
              currency: true,
              gstEnabled: true,
              gstin: true,
              gstStateCode: true,
              defaultGstRate: true,
              defaultSacCode: true,
            },
          }),
          tx.member.findUnique({
            where: { id: dto.memberId },
            select: { id: true, branchId: true },
          }),
        ]);

        if (!member) {
          throw new NotFoundException('Member not found in active gym.');
        }
        resolveScopedBranchId(tenant, member.branchId);

        let derivedSubtotal: number | undefined;
        let derivedCurrency: string | undefined;
        if (dto.subscriptionId) {
          const sub = await tx.memberSubscription.findUnique({
            where: { id: dto.subscriptionId },
            include: { planVersion: { select: { price: true, currency: true } } },
          });
          if (!sub) {
            throw new NotFoundException('Subscription not found in active gym.');
          }
          if (sub.memberId !== member.id) {
            throw new UnprocessableEntityException('Subscription does not belong to the specified member.');
          }
          derivedSubtotal = Number(sub.planVersion.price);
          derivedCurrency = sub.planVersion.currency;
        }

        const subtotal = round2(dto.subtotal ?? derivedSubtotal ?? Number.NaN);
        if (Number.isNaN(subtotal)) {
          throw new BadRequestException('subtotal is required when subscriptionId is not provided.');
        }

        const discountAmount = round2(dto.discountAmount ?? 0);
        if (discountAmount > subtotal) {
          throw new BadRequestException('discountAmount cannot exceed subtotal.');
        }

        const taxableAmount = round2(subtotal - discountAmount);
        const effectiveIsGst = dto.isGst ?? gym.gstEnabled;
        const tax = calculateGstBreakdown({
          taxableAmount,
          isGst: effectiveIsGst,
          gstRate: dto.gstRate ?? (effectiveIsGst ? Number(gym.defaultGstRate) : 0),
          supplierGstin: dto.supplierGstin ?? gym.gstin,
          supplierStateCode:
            dto.supplierStateCode !== undefined ? dto.supplierStateCode : gym.gstStateCode,
          customerGstin: dto.customerGstin,
          placeOfSupply: dto.placeOfSupply,
          sacCode: dto.sacCode ?? gym.defaultSacCode,
        });

        const totalAmount = round2(subtotal + tax.taxAmount - discountAmount);
        const currency = dto.currency ?? derivedCurrency ?? gym.currency;

        const seqRows = await tx.$queryRaw<Array<{ invoiceNumber: string }>>`
          SELECT public.fn_next_member_invoice_number(${tenant.gymId}) AS "invoiceNumber";
        `;
        const invoiceNumber = seqRows[0]?.invoiceNumber;
        if (!invoiceNumber) {
          throw new Error('Failed to generate sequential member invoice number.');
        }

        const created = await tx.memberInvoice.create({
          data: {
            gymId: tenant.gymId,
            memberId: member.id,
            subscriptionId: dto.subscriptionId ?? null,
            invoiceNumber,
            currency,
            dueDate: new Date(dto.dueDate),
            status: MemberInvoiceStatus.PENDING,
            paidAt: null,
            notes: dto.notes ?? null,
            subtotal,
            discountAmount,
            taxAmount: tax.taxAmount,
            totalAmount,
            isGst: tax.isGst,
            gstRate: tax.gstRate,
            cgstAmount: tax.cgstAmount,
            sgstAmount: tax.sgstAmount,
            igstAmount: tax.igstAmount,
            sacCode: tax.sacCode,
            supplierGstin: tax.supplierGstin,
            customerGstin: tax.customerGstin,
            placeOfSupply: tax.placeOfSupply,
          },
          include: MEMBER_INVOICE_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'MEMBER_INVOICE_CREATED',
          resourceType: 'MemberInvoice',
          resourceId: created.id,
          details: {
            invoiceNumber: created.invoiceNumber,
            memberId: created.memberId,
            isGst: created.isGst,
            totalAmount: created.totalAmount.toFixed(2),
          },
        });

        return serializeMemberInvoice(created);
      },
    );
  }

  async findAll(
    tenant: AuthenticatedTenantContext,
    query: QueryMemberInvoicesDto,
  ): Promise<PaginatedResult<MemberInvoiceView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const effectiveBranchId = resolveScopedBranchId(tenant, query.branchId);
    const search = query.search?.trim();

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const searchTerms = search ? search.split(/\s+/).filter(Boolean) : [];
        const where: Prisma.MemberInvoiceWhereInput = {
          gymId: tenant.gymId,
          ...(query.memberId ? { memberId: query.memberId } : {}),
          ...(query.subscriptionId ? { subscriptionId: query.subscriptionId } : {}),
          ...(query.status ? { status: query.status } : {}),
          ...(query.isGst !== undefined ? { isGst: query.isGst } : {}),
          ...(effectiveBranchId ? { member: { branchId: effectiveBranchId } } : {}),
          ...(query.dueFrom || query.dueTo
            ? {
                dueDate: {
                  ...(query.dueFrom ? { gte: new Date(query.dueFrom) } : {}),
                  ...(query.dueTo ? { lte: new Date(query.dueTo) } : {}),
                },
              }
            : {}),
          ...(search
            ? {
                OR: [
                  { invoiceNumber: { contains: search, mode: 'insensitive' } },
                  { member: { memberCode: { contains: search, mode: 'insensitive' } } },
                  { member: { firstName: { contains: search, mode: 'insensitive' } } },
                  { member: { lastName: { contains: search, mode: 'insensitive' } } },
                  ...(searchTerms.length === 2
                    ? [
                        {
                          member: {
                            AND: [
                              { firstName: { contains: searchTerms[0], mode: 'insensitive' as const } },
                              { lastName: { contains: searchTerms[1], mode: 'insensitive' as const } },
                            ],
                          },
                        },
                      ]
                    : []),
                ],
              }
            : {}),
        };

        const [rows, total] = await Promise.all([
          tx.memberInvoice.findMany({
            where,
            include: MEMBER_INVOICE_INCLUDE,
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          tx.memberInvoice.count({ where }),
        ]);

        return {
          items: rows.map(serializeMemberInvoice),
          total,
          limit,
          offset,
        };
      },
    );
  }

  async getSummary(
    tenant: AuthenticatedTenantContext,
    query: QueryMemberInvoiceSummaryDto,
  ): Promise<MemberInvoiceSummaryView> {
    const effectiveBranchId = resolveScopedBranchId(tenant, query.branchId);
    const { monthStartUtc, nextMonthStartUtc } = getIstCurrentMonthBoundsUtc();
    const branchScopeFilter: Prisma.MemberWhereInput | undefined = effectiveBranchId
      ? { branchId: effectiveBranchId }
      : undefined;

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const [gym, billedMonthRows, collectedMonthPayments, openInvoices] = await Promise.all([
          tx.gym.findUniqueOrThrow({
            where: { id: tenant.gymId },
            select: { currency: true },
          }),
          tx.memberInvoice.findMany({
            where: {
              gymId: tenant.gymId,
              status: { not: MemberInvoiceStatus.CANCELLED },
              issuedAt: { gte: monthStartUtc, lt: nextMonthStartUtc },
              ...(branchScopeFilter ? { member: branchScopeFilter } : {}),
            },
            select: { totalAmount: true },
          }),
          tx.memberPayment.findMany({
            where: {
              status: { in: [MemberPaymentStatus.SUCCESS, MemberPaymentStatus.REFUNDED] },
              invoice: {
                gymId: tenant.gymId,
                ...(branchScopeFilter ? { member: branchScopeFilter } : {}),
              },
              OR: [
                { paidAt: { gte: monthStartUtc, lt: nextMonthStartUtc } },
                { paidAt: null, createdAt: { gte: monthStartUtc, lt: nextMonthStartUtc } },
              ],
            },
            select: { amount: true, refundedAmount: true },
          }),
          tx.memberInvoice.findMany({
            where: {
              gymId: tenant.gymId,
              status: {
                in: [
                  MemberInvoiceStatus.PENDING,
                  MemberInvoiceStatus.PARTIALLY_PAID,
                  MemberInvoiceStatus.OVERDUE,
                ],
              },
              ...(branchScopeFilter ? { member: branchScopeFilter } : {}),
            },
            select: {
              status: true,
              totalAmount: true,
              payments: {
                select: { amount: true, refundedAmount: true, status: true },
              },
            },
          }),
        ]);

        const totalBilled = round2(
          billedMonthRows.reduce((sum, row) => sum + Number(row.totalAmount), 0),
        );
        const totalCollected = round2(
          collectedMonthPayments.reduce(
            (sum, p) => sum + Math.max(0, Number(p.amount) - Number(p.refundedAmount)),
            0,
          ),
        );

        let totalOutstanding = 0;
        let overdueCount = 0;
        let overdueAmount = 0;

        for (const inv of openInvoices) {
          const paid = computeInvoiceNetPaid(inv.payments);
          const balance = Math.max(0, round2(Number(inv.totalAmount) - paid));
          totalOutstanding = round2(totalOutstanding + balance);
          if (inv.status === MemberInvoiceStatus.OVERDUE) {
            overdueCount += 1;
            overdueAmount = round2(overdueAmount + balance);
          }
        }

        return {
          currency: gym.currency,
          totalBilledThisMonth: totalBilled.toFixed(2),
          totalCollectedThisMonth: totalCollected.toFixed(2),
          totalOutstanding: totalOutstanding.toFixed(2),
          overdueCount,
          overdueAmount: overdueAmount.toFixed(2),
        };
      },
    );
  }

  async findMine(tenant: AuthenticatedTenantContext): Promise<MemberInvoiceView[]> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const rows = await tx.memberInvoice.findMany({
          where: { gymId: tenant.gymId, member: { gymId: tenant.gymId, userId: tenant.userId } },
          include: MEMBER_INVOICE_INCLUDE,
          orderBy: { createdAt: 'desc' },
        });
        return rows.map(serializeMemberInvoice);
      },
    );
  }

  async findOne(tenant: AuthenticatedTenantContext, invoiceId: string): Promise<MemberInvoiceView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const inv = await tx.memberInvoice.findUniqueOrThrow({
          where: { id: invoiceId },
          include: MEMBER_INVOICE_INCLUDE,
        });
        resolveScopedBranchId(tenant, inv.member.branchId);
        return serializeMemberInvoice(inv);
      },
    );
  }

  async update(
    tenant: AuthenticatedTenantContext,
    invoiceId: string,
    dto: UpdateMemberInvoiceDto,
  ): Promise<MemberInvoiceView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const [gym, existing] = await Promise.all([
          tx.gym.findUniqueOrThrow({
            where: { id: tenant.gymId },
            select: { gstin: true, gstStateCode: true, defaultGstRate: true, defaultSacCode: true },
          }),
          tx.memberInvoice.findUniqueOrThrow({
            where: { id: invoiceId },
            include: { member: { select: { branchId: true } } },
          }),
        ]);
        resolveScopedBranchId(tenant, existing.member.branchId);

        if (
          existing.status === MemberInvoiceStatus.CANCELLED ||
          existing.status === MemberInvoiceStatus.PAID
        ) {
          throw new UnprocessableEntityException(
            `Cannot modify invoice in ${existing.status} status.`,
          );
        }

        const nextSubtotal = round2(dto.subtotal ?? Number(existing.subtotal));
        const nextDiscount = round2(dto.discountAmount ?? Number(existing.discountAmount));
        if (nextDiscount > nextSubtotal) {
          throw new BadRequestException('discountAmount cannot exceed subtotal.');
        }

        const nextIsGst = dto.isGst ?? existing.isGst;
        const taxableAmount = round2(nextSubtotal - nextDiscount);
        const nextRate = nextIsGst
          ? dto.gstRate ??
            (existing.isGst ? Number(existing.gstRate) : Number(gym.defaultGstRate))
          : dto.gstRate ?? 0;

        const tax = calculateGstBreakdown({
          taxableAmount,
          isGst: nextIsGst,
          gstRate: nextRate,
          supplierGstin:
            dto.supplierGstin !== undefined
              ? dto.supplierGstin
              : existing.supplierGstin ?? gym.gstin,
          supplierStateCode:
            dto.supplierStateCode !== undefined ? dto.supplierStateCode : gym.gstStateCode,
          customerGstin:
            dto.customerGstin !== undefined ? dto.customerGstin : existing.customerGstin,
          placeOfSupply:
            dto.placeOfSupply !== undefined ? dto.placeOfSupply : existing.placeOfSupply,
          sacCode: dto.sacCode !== undefined ? dto.sacCode : existing.sacCode ?? gym.defaultSacCode,
        });

        const totalAmount = round2(nextSubtotal + tax.taxAmount - nextDiscount);

        const updated = await tx.memberInvoice.update({
          where: { id: existing.id },
          data: {
            subtotal: nextSubtotal,
            discountAmount: nextDiscount,
            taxAmount: tax.taxAmount,
            totalAmount,
            isGst: tax.isGst,
            gstRate: tax.gstRate,
            cgstAmount: tax.cgstAmount,
            sgstAmount: tax.sgstAmount,
            igstAmount: tax.igstAmount,
            sacCode: tax.sacCode,
            supplierGstin: tax.supplierGstin,
            customerGstin: tax.customerGstin,
            placeOfSupply: tax.placeOfSupply,
            ...(dto.dueDate !== undefined ? { dueDate: new Date(dto.dueDate) } : {}),
            ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          },
          include: MEMBER_INVOICE_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'MEMBER_INVOICE_UPDATED',
          resourceType: 'MemberInvoice',
          resourceId: updated.id,
          details: {
            updatedFields: Object.keys(dto),
            totalAmount: updated.totalAmount.toFixed(2),
          },
        });

        return serializeMemberInvoice(updated);
      },
    );
  }

  async markOverdue(tenant: AuthenticatedTenantContext, invoiceId: string): Promise<MemberInvoiceView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.memberInvoice.findUniqueOrThrow({
          where: { id: invoiceId },
          include: { member: { select: { branchId: true } } },
        });
        resolveScopedBranchId(tenant, existing.member.branchId);

        await tx.$queryRaw`SELECT id FROM public.fn_mark_member_invoice_overdue(${invoiceId});`;

        const reloaded = await tx.memberInvoice.findUniqueOrThrow({
          where: { id: invoiceId },
          include: MEMBER_INVOICE_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'MEMBER_INVOICE_MARKED_OVERDUE',
          resourceType: 'MemberInvoice',
          resourceId: reloaded.id,
        });

        return serializeMemberInvoice(reloaded);
      },
    );
  }

  async cancel(
    tenant: AuthenticatedTenantContext,
    invoiceId: string,
    dto: CancelMemberInvoiceDto,
  ): Promise<MemberInvoiceView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.memberInvoice.findUniqueOrThrow({
          where: { id: invoiceId },
          include: {
            member: { select: { branchId: true } },
            payments: { select: { status: true } },
          },
        });
        resolveScopedBranchId(tenant, existing.member.branchId);

        if (
          existing.status !== MemberInvoiceStatus.CANCELLED &&
          existing.payments.some((payment) => payment.status === MemberPaymentStatus.SUCCESS)
        ) {
          throw new UnprocessableEntityException('This invoice has payments. Refund them first.');
        }

        await tx.$queryRaw`
          SELECT id FROM public.fn_cancel_member_invoice(${invoiceId}, ${dto.reason ?? null});
        `;

        const reloaded = await tx.memberInvoice.findUniqueOrThrow({
          where: { id: invoiceId },
          include: MEMBER_INVOICE_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'MEMBER_INVOICE_CANCELLED',
          resourceType: 'MemberInvoice',
          resourceId: reloaded.id,
          details: { reason: dto.reason ?? null },
        });

        return serializeMemberInvoice(reloaded);
      },
    );
  }
}

