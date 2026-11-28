import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MemberInvoiceStatus, MemberPaymentStatus, Prisma } from '@gym-erp/database';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { PaginatedResult, resolveScopedBranchId } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { round2 } from '../billing/billing-gst.util';
import {
  MEMBER_INVOICE_INCLUDE,
  MEMBER_PAYMENT_INCLUDE,
  MemberInvoiceView,
  MemberPaymentView,
  serializeMemberInvoice,
  serializeMemberPayment,
} from '../billing/billing.types';
import {
  CreateMemberPaymentDto,
  QueryMemberPaymentsDto,
  RefundMemberPaymentDto,
  UpdateMemberPaymentDto,
} from './dto/member-payment.dto';

export interface MemberPaymentWithInvoiceResult {
  payment: MemberPaymentView;
  invoice: MemberInvoiceView;
}

@Injectable()
export class MemberPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async create(
    tenant: AuthenticatedTenantContext,
    dto: CreateMemberPaymentDto,
  ): Promise<MemberPaymentWithInvoiceResult> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const invoice = await tx.memberInvoice.findUnique({
          where: { id: dto.memberInvoiceId },
          include: { member: { select: { branchId: true } } },
        });
        if (!invoice) {
          throw new NotFoundException('Member invoice not found in active gym.');
        }
        resolveScopedBranchId(tenant, invoice.member.branchId);

        if (invoice.status === MemberInvoiceStatus.CANCELLED) {
          throw new UnprocessableEntityException('Cannot create payment for a CANCELLED invoice.');
        }

        const paymentStatus = dto.status ?? MemberPaymentStatus.SUCCESS;
        const paidAt =
          paymentStatus === MemberPaymentStatus.SUCCESS
            ? dto.paidAt
              ? new Date(dto.paidAt)
              : new Date()
            : null;

        const created = await tx.memberPayment.create({
          data: {
            memberInvoiceId: invoice.id,
            amount: round2(dto.amount),
            gateway: (dto.gateway ?? 'MANUAL').trim().toUpperCase(),
            gatewayRef: dto.gatewayRef ?? null,
            status: paymentStatus,
            paidAt,
          },
          include: MEMBER_PAYMENT_INCLUDE,
        });

        const updatedInvoice = await tx.memberInvoice.findUniqueOrThrow({
          where: { id: invoice.id },
          include: MEMBER_INVOICE_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'MEMBER_PAYMENT_CREATED',
          resourceType: 'MemberPayment',
          resourceId: created.id,
          details: {
            memberInvoiceId: created.memberInvoiceId,
            amount: created.amount.toFixed(2),
            status: created.status,
            invoiceStatus: updatedInvoice.status,
          },
        });

        return {
          payment: serializeMemberPayment(created),
          invoice: serializeMemberInvoice(updatedInvoice),
        };
      },
    );
  }

  async findAll(
    tenant: AuthenticatedTenantContext,
    query: QueryMemberPaymentsDto,
  ): Promise<PaginatedResult<MemberPaymentView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const invoiceId = query.invoiceId?.trim() || query.memberInvoiceId?.trim();
    const methodFilter = query.method?.trim().toUpperCase() || query.gateway?.trim().toUpperCase();
    const memberId = query.memberId?.trim();
    const effectiveBranchId = resolveScopedBranchId(tenant, query.branchId);
    const search = query.search?.trim();

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const andClauses: Prisma.MemberPaymentWhereInput[] = [];
        if (invoiceId) {
          andClauses.push({ memberInvoiceId: invoiceId });
        }
        if (query.status) {
          andClauses.push({ status: query.status });
        }
        if (methodFilter) {
          andClauses.push({ gateway: methodFilter });
        }
        if (memberId || effectiveBranchId) {
          andClauses.push({
            invoice: {
              ...(memberId ? { memberId } : {}),
              ...(effectiveBranchId ? { member: { branchId: effectiveBranchId } } : {}),
            },
          });
        }
        if (query.from || query.to) {
          const dateBounds: Prisma.DateTimeFilter = {
            ...(query.from ? { gte: new Date(query.from) } : {}),
            ...(query.to ? { lte: new Date(query.to) } : {}),
          };
          andClauses.push({
            OR: [{ paidAt: dateBounds }, { paidAt: null, createdAt: dateBounds }],
          });
        }
        if (search) {
          const searchTerms = search.split(/\s+/).filter(Boolean);
          andClauses.push({
            OR: [
              { gatewayRef: { contains: search, mode: 'insensitive' } },
              { invoice: { invoiceNumber: { contains: search, mode: 'insensitive' } } },
              { invoice: { member: { memberCode: { contains: search, mode: 'insensitive' } } } },
              { invoice: { member: { firstName: { contains: search, mode: 'insensitive' } } } },
              { invoice: { member: { lastName: { contains: search, mode: 'insensitive' } } } },
              ...(searchTerms.length === 2
                ? [
                    {
                      invoice: {
                        member: {
                          AND: [
                            { firstName: { contains: searchTerms[0], mode: 'insensitive' as const } },
                            { lastName: { contains: searchTerms[1], mode: 'insensitive' as const } },
                          ],
                        },
                      },
                    },
                  ]
                : []),
            ],
          });
        }

        const where: Prisma.MemberPaymentWhereInput =
          andClauses.length > 0 ? { AND: andClauses } : {};

        const [rows, total] = await Promise.all([
          tx.memberPayment.findMany({
            where,
            include: MEMBER_PAYMENT_INCLUDE,
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          tx.memberPayment.count({ where }),
        ]);

        return {
          items: rows.map(serializeMemberPayment),
          total,
          limit,
          offset,
        };
      },
    );
  }

  async findMine(tenant: AuthenticatedTenantContext): Promise<MemberPaymentView[]> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const rows = await tx.memberPayment.findMany({
          where: {
            invoice: {
              gymId: tenant.gymId,
              member: { gymId: tenant.gymId, userId: tenant.userId },
            },
          },
          include: MEMBER_PAYMENT_INCLUDE,
          orderBy: { createdAt: 'desc' },
        });
        return rows.map(serializeMemberPayment);
      },
    );
  }

  async findOne(tenant: AuthenticatedTenantContext, paymentId: string): Promise<MemberPaymentView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const payment = await tx.memberPayment.findUniqueOrThrow({
          where: { id: paymentId },
          include: {
            invoice: {
              select: {
                invoiceNumber: true,
                member: { select: { firstName: true, lastName: true, memberCode: true, branchId: true } },
              },
            },
          },
        });
        resolveScopedBranchId(tenant, payment.invoice.member.branchId);
        return serializeMemberPayment(payment);
      },
    );
  }

  async updateStatus(
    tenant: AuthenticatedTenantContext,
    paymentId: string,
    dto: UpdateMemberPaymentDto,
  ): Promise<MemberPaymentWithInvoiceResult> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.memberPayment.findUniqueOrThrow({
          where: { id: paymentId },
          include: { invoice: { include: { member: { select: { branchId: true } } } } },
        });
        resolveScopedBranchId(tenant, existing.invoice.member.branchId);

        if (existing.status !== MemberPaymentStatus.PENDING) {
          throw new UnprocessableEntityException(
            `Only PENDING payments can transition status directly (current: ${existing.status}).`,
          );
        }

        const updated = await tx.memberPayment.update({
          where: { id: existing.id },
          data: {
            status: dto.status,
            ...(dto.gatewayRef !== undefined ? { gatewayRef: dto.gatewayRef } : {}),
            ...(dto.failureReason !== undefined ? { failureReason: dto.failureReason } : {}),
            paidAt:
              dto.status === MemberPaymentStatus.SUCCESS
                ? dto.paidAt
                  ? new Date(dto.paidAt)
                  : new Date()
                : null,
          },
          include: MEMBER_PAYMENT_INCLUDE,
        });

        const updatedInvoice = await tx.memberInvoice.findUniqueOrThrow({
          where: { id: updated.memberInvoiceId },
          include: MEMBER_INVOICE_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'MEMBER_PAYMENT_STATUS_UPDATED',
          resourceType: 'MemberPayment',
          resourceId: updated.id,
          details: { status: updated.status, invoiceStatus: updatedInvoice.status },
        });

        return {
          payment: serializeMemberPayment(updated),
          invoice: serializeMemberInvoice(updatedInvoice),
        };
      },
    );
  }

  async refund(
    tenant: AuthenticatedTenantContext,
    paymentId: string,
    dto: RefundMemberPaymentDto,
  ): Promise<MemberPaymentWithInvoiceResult> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.memberPayment.findUniqueOrThrow({
          where: { id: paymentId },
          include: { invoice: { include: { member: { select: { branchId: true } } } } },
        });
        resolveScopedBranchId(tenant, existing.invoice.member.branchId);

        if (existing.status !== MemberPaymentStatus.SUCCESS) {
          throw new UnprocessableEntityException('Only SUCCESS payments can be refunded.');
        }

        const paidAmt = round2(Number(existing.amount));
        const nextRefunded = round2(Number(existing.refundedAmount) + dto.refundAmount);
        if (nextRefunded > paidAmt) {
          throw new UnprocessableEntityException(
            `Refund exceeds paid amount (${nextRefunded} > ${paidAmt}).`,
          );
        }

        const nextStatus =
          nextRefunded === paidAmt ? MemberPaymentStatus.REFUNDED : MemberPaymentStatus.SUCCESS;

        const updated = await tx.memberPayment.update({
          where: { id: existing.id },
          data: {
            refundedAmount: nextRefunded,
            status: nextStatus,
          },
          include: MEMBER_PAYMENT_INCLUDE,
        });

        const updatedInvoice = await tx.memberInvoice.findUniqueOrThrow({
          where: { id: updated.memberInvoiceId },
          include: MEMBER_INVOICE_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'MEMBER_PAYMENT_REFUNDED',
          resourceType: 'MemberPayment',
          resourceId: updated.id,
          details: {
            refundAmount: round2(dto.refundAmount),
            totalRefunded: updated.refundedAmount.toFixed(2),
            invoiceStatus: updatedInvoice.status,
            reason: dto.reason ?? null,
          },
        });

        return {
          payment: serializeMemberPayment(updated),
          invoice: serializeMemberInvoice(updatedInvoice),
        };
      },
    );
  }
}

