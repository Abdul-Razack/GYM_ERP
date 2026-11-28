import {
  BadRequestException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InvoiceStatus, PaymentStatus, Prisma } from '@gym-erp/database';
import { randomBytes } from 'node:crypto';
import { AuthenticatedTenantContext, AuthenticatedUser } from '../../auth/auth-provider.interface';
import { PaginatedResult } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { calculateGstBreakdown, round2 } from '../billing/billing-gst.util';
import {
  SaasInvoiceView,
  SaasPaymentTransactionView,
  serializeSaasInvoice,
  serializeSaasPayment,
} from '../billing/billing.types';
import {
  CreateSaasInvoiceDto,
  CreateSaasPaymentDto,
  QuerySaasInvoicesDto,
  UpdateSaasPaymentDto,
} from './dto/saas-billing.dto';

export interface SaasPaymentWithInvoiceResult {
  payment: SaasPaymentTransactionView;
  invoice: SaasInvoiceView;
}

const SAAS_INVOICE_ADMIN_INCLUDE = {
  organization: { select: { name: true } },
  gyms: { select: { name: true } },
  payment_transactions: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.InvoiceInclude;

@Injectable()
export class SaasBillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async createForSuperAdmin(
    actor: AuthenticatedUser,
    dto: CreateSaasInvoiceDto,
  ): Promise<SaasInvoiceView> {
    const baseSub = round2(dto.baseSubscription);
    const neonCost = round2(dto.neonUsageCost ?? 0);
    const sanityCost = round2(dto.sanityUsageCost ?? 0);
    const maintCost = round2(dto.maintenanceCost ?? 0);
    const markupRate = dto.markupRate ?? 0;

    const usageWithMarkup = round2((neonCost + sanityCost) * (1 + markupRate));
    const subtotal = round2(baseSub + usageWithMarkup + maintCost);

    const tax = calculateGstBreakdown({
      taxableAmount: subtotal,
      isGst: dto.isGst ?? false,
      gstRate: dto.gstRate ?? 0,
      supplierGstin: dto.supplierGstin,
      supplierStateCode: dto.supplierGstin ? dto.supplierGstin.slice(0, 2) : null,
      customerGstin: dto.customerGstin,
      placeOfSupply: dto.placeOfSupply,
      sacCode: dto.sacCode,
    });

    const totalAmount = round2(subtotal + tax.taxAmount);
    const year = new Date().getUTCFullYear();
    const invoiceNumber = `SINV-${year}-${randomBytes(4).toString('hex').toUpperCase()}`;

    return this.prisma.admin.$transaction(async (tx) => {
      const created = await tx.invoice.create({
        data: {
          organizationId: dto.organizationId,
          gymId: dto.gymId ?? null,
          invoiceNumber,
          billingPeriodStart: new Date(dto.billingPeriodStart),
          billingPeriodEnd: new Date(dto.billingPeriodEnd),
          baseSubscription: baseSub,
          neonUsageCost: neonCost,
          sanityUsageCost: sanityCost,
          maintenanceCost: maintCost,
          markupRate,
          totalAmount,
          isGst: tax.isGst,
          gstRate: tax.gstRate,
          taxAmount: tax.taxAmount,
          cgstAmount: tax.cgstAmount,
          sgstAmount: tax.sgstAmount,
          igstAmount: tax.igstAmount,
          sacCode: tax.sacCode,
          supplierGstin: tax.supplierGstin,
          customerGstin: tax.customerGstin,
          placeOfSupply: tax.placeOfSupply,
          currency: dto.currency ?? 'INR',
          status: InvoiceStatus.DRAFT,
          dueDate: new Date(dto.dueDate),
          issuedAt: null,
          paidAt: null,
          notes: dto.notes ?? null,
        },
        include: SAAS_INVOICE_ADMIN_INCLUDE,
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: created.organizationId,
        gymId: created.gymId,
        userId: actor.id,
        action: 'SAAS_INVOICE_CREATED',
        resourceType: 'Invoice',
        resourceId: created.id,
        details: {
          invoiceNumber: created.invoiceNumber,
          isGst: created.isGst,
          totalAmount: created.totalAmount.toFixed(2),
        },
      });

      return serializeSaasInvoice(created);
    });
  }

  async findAllForSuperAdmin(
    query: QuerySaasInvoicesDto,
  ): Promise<PaginatedResult<SaasInvoiceView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const dueFrom = query.dueFrom ? new Date(query.dueFrom) : undefined;
    const dueTo = query.dueTo ? new Date(query.dueTo) : undefined;
    if (dueFrom && dueTo && dueFrom > dueTo) {
      throw new BadRequestException('dueFrom must not be after dueTo.');
    }

    const where: Prisma.InvoiceWhereInput = {
      ...(query.organizationId ? { organizationId: query.organizationId } : {}),
      ...(query.gymId ? { gymId: query.gymId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.isGst !== undefined ? { isGst: query.isGst } : {}),
      ...(dueFrom || dueTo
        ? {
            dueDate: {
              ...(dueFrom ? { gte: dueFrom } : {}),
              ...(dueTo ? { lte: dueTo } : {}),
            },
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.admin.invoice.findMany({
        where,
        include: SAAS_INVOICE_ADMIN_INCLUDE,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.admin.invoice.count({ where }),
    ]);

    return {
      items: rows.map(serializeSaasInvoice),
      total,
      limit,
      offset,
    };
  }

  async findOneForSuperAdmin(invoiceId: string): Promise<SaasInvoiceView> {
    const inv = await this.prisma.admin.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: SAAS_INVOICE_ADMIN_INCLUDE,
    });
    return serializeSaasInvoice(inv);
  }

  async findAllForTenant(
    tenant: AuthenticatedTenantContext,
    query: QuerySaasInvoicesDto,
  ): Promise<PaginatedResult<SaasInvoiceView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const where: Prisma.InvoiceWhereInput = {
          ...(query.status ? { status: query.status } : {}),
          ...(query.isGst !== undefined ? { isGst: query.isGst } : {}),
        };

        const [rows, total] = await Promise.all([
          tx.invoice.findMany({
            where,
            include: { payment_transactions: { orderBy: { createdAt: 'asc' } } },
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          tx.invoice.count({ where }),
        ]);

        return {
          items: rows.map(serializeSaasInvoice),
          total,
          limit,
          offset,
        };
      },
    );
  }

  async findOneForTenant(
    tenant: AuthenticatedTenantContext,
    invoiceId: string,
  ): Promise<SaasInvoiceView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const inv = await tx.invoice.findUniqueOrThrow({
          where: { id: invoiceId },
          include: { payment_transactions: { orderBy: { createdAt: 'asc' } } },
        });
        return serializeSaasInvoice(inv);
      },
    );
  }

  async issueForSuperAdmin(actor: AuthenticatedUser, invoiceId: string): Promise<SaasInvoiceView> {
    return this.prisma.admin.$transaction(async (tx) => {
      const existing = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
      if (existing.status !== InvoiceStatus.DRAFT) {
        throw new UnprocessableEntityException(
          `Only DRAFT SaaS invoices can be issued (current: ${existing.status}).`,
        );
      }

      const updated = await tx.invoice.update({
        where: { id: existing.id },
        data: {
          status: InvoiceStatus.PENDING,
          issuedAt: new Date(),
        },
        include: SAAS_INVOICE_ADMIN_INCLUDE,
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: updated.organizationId,
        gymId: updated.gymId,
        userId: actor.id,
        action: 'SAAS_INVOICE_ISSUED',
        resourceType: 'Invoice',
        resourceId: updated.id,
      });

      return serializeSaasInvoice(updated);
    });
  }

  async markOverdueForSuperAdmin(
    actor: AuthenticatedUser,
    invoiceId: string,
  ): Promise<SaasInvoiceView> {
    return this.prisma.admin.$transaction(async (tx) => {
      const existing = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
      if (
        existing.status !== InvoiceStatus.PENDING &&
        existing.status !== InvoiceStatus.PARTIALLY_PAID
      ) {
        throw new UnprocessableEntityException(
          `Only PENDING or PARTIALLY_PAID SaaS invoices can become OVERDUE (current: ${existing.status}).`,
        );
      }

      const updated = await tx.invoice.update({
        where: { id: existing.id },
        data: { status: InvoiceStatus.OVERDUE },
        include: SAAS_INVOICE_ADMIN_INCLUDE,
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: updated.organizationId,
        gymId: updated.gymId,
        userId: actor.id,
        action: 'SAAS_INVOICE_MARKED_OVERDUE',
        resourceType: 'Invoice',
        resourceId: updated.id,
      });

      return serializeSaasInvoice(updated);
    });
  }

  async cancelForSuperAdmin(actor: AuthenticatedUser, invoiceId: string): Promise<SaasInvoiceView> {
    return this.prisma.admin.$transaction(async (tx) => {
      const existing = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
      if (
        existing.status !== InvoiceStatus.DRAFT &&
        existing.status !== InvoiceStatus.PENDING &&
        existing.status !== InvoiceStatus.OVERDUE
      ) {
        throw new UnprocessableEntityException(
          `Cannot cancel SaaS invoice in ${existing.status} status.`,
        );
      }

      const successCount = await tx.paymentTransaction.count({
        where: { invoiceId: existing.id, status: PaymentStatus.SUCCESS },
      });
      if (successCount > 0) {
        throw new UnprocessableEntityException(
          'Cannot cancel SaaS invoice that already has SUCCESS payment transactions.',
        );
      }

      const updated = await tx.invoice.update({
        where: { id: existing.id },
        data: { status: InvoiceStatus.CANCELLED },
        include: SAAS_INVOICE_ADMIN_INCLUDE,
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: updated.organizationId,
        gymId: updated.gymId,
        userId: actor.id,
        action: 'SAAS_INVOICE_CANCELLED',
        resourceType: 'Invoice',
        resourceId: updated.id,
      });

      return serializeSaasInvoice(updated);
    });
  }

  async recordPaymentForSuperAdmin(
    actor: AuthenticatedUser,
    dto: CreateSaasPaymentDto,
  ): Promise<SaasPaymentWithInvoiceResult> {
    return this.prisma.admin.$transaction(async (tx) => {
      const invoice = await tx.invoice.findUniqueOrThrow({
        where: { id: dto.invoiceId },
        include: { payment_transactions: { select: { amount: true, status: true } } },
      });
      const paymentCurrency = dto.currency ?? invoice.currency;
      if (paymentCurrency !== invoice.currency) {
        throw new UnprocessableEntityException(
          `Payment currency ${paymentCurrency} does not match invoice currency ${invoice.currency}.`,
        );
      }

      const paymentStatus = dto.status ?? PaymentStatus.SUCCESS;
      const amount = round2(dto.amount);
      if (
        paymentStatus === PaymentStatus.SUCCESS &&
        invoice.status !== InvoiceStatus.DRAFT &&
        invoice.status !== InvoiceStatus.CANCELLED
      ) {
        const settled = round2(
          invoice.payment_transactions.reduce(
            (sum, p) => (p.status === PaymentStatus.SUCCESS ? sum + Number(p.amount) : sum),
            0,
          ),
        );
        const remaining = round2(Number(invoice.totalAmount) - settled);
        if (amount > remaining) {
          throw new UnprocessableEntityException(
            'Payment exceeds the remaining balance due.',
          );
        }
      }
      const paidAt =
        paymentStatus === PaymentStatus.SUCCESS
          ? dto.paidAt
            ? new Date(dto.paidAt)
            : new Date()
          : null;

      const created = await tx.paymentTransaction.create({
        data: {
          invoiceId: invoice.id,
          amount,
          currency: paymentCurrency,
          gateway: dto.gateway.trim().toUpperCase(),
          gatewayRef: dto.gatewayRef ?? null,
          status: paymentStatus,
          paidAt,
        },
      });

      const updatedInvoice = await tx.invoice.findUniqueOrThrow({
        where: { id: invoice.id },
        include: SAAS_INVOICE_ADMIN_INCLUDE,
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: updatedInvoice.organizationId,
        gymId: updatedInvoice.gymId,
        userId: actor.id,
        action: 'SAAS_PAYMENT_RECORDED',
        resourceType: 'PaymentTransaction',
        resourceId: created.id,
        details: {
          invoiceId: created.invoiceId,
          amount: created.amount.toFixed(2),
          status: created.status,
          invoiceStatus: updatedInvoice.status,
        },
      });

      return {
        payment: serializeSaasPayment(created),
        invoice: serializeSaasInvoice(updatedInvoice),
      };
    });
  }

  async updatePaymentForSuperAdmin(
    actor: AuthenticatedUser,
    paymentId: string,
    dto: UpdateSaasPaymentDto,
  ): Promise<SaasPaymentWithInvoiceResult> {
    return this.prisma.admin.$transaction(async (tx) => {
      const existing = await tx.paymentTransaction.findUniqueOrThrow({ where: { id: paymentId } });

      if (dto.status === PaymentStatus.REFUNDED && existing.status !== PaymentStatus.SUCCESS) {
        throw new UnprocessableEntityException('Only SUCCESS payments can be refunded.');
      }
      if (
        (dto.status === PaymentStatus.SUCCESS || dto.status === PaymentStatus.FAILED) &&
        existing.status !== PaymentStatus.PENDING
      ) {
        throw new UnprocessableEntityException(
          `Cannot set status ${dto.status} from ${existing.status}.`,
        );
      }

      const updated = await tx.paymentTransaction.update({
        where: { id: existing.id },
        data: {
          status: dto.status,
          ...(dto.failureReason !== undefined ? { failureReason: dto.failureReason } : {}),
          ...(dto.status === PaymentStatus.SUCCESS
            ? { paidAt: dto.paidAt ? new Date(dto.paidAt) : new Date() }
            : {}),
        },
      });

      const updatedInvoice = await tx.invoice.findUniqueOrThrow({
        where: { id: updated.invoiceId },
        include: SAAS_INVOICE_ADMIN_INCLUDE,
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: updatedInvoice.organizationId,
        gymId: updatedInvoice.gymId,
        userId: actor.id,
        action: 'SAAS_PAYMENT_STATUS_UPDATED',
        resourceType: 'PaymentTransaction',
        resourceId: updated.id,
        details: { status: updated.status, invoiceStatus: updatedInvoice.status },
      });

      return {
        payment: serializeSaasPayment(updated),
        invoice: serializeSaasInvoice(updatedInvoice),
      };
    });
  }
}

