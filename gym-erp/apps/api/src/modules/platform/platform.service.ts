import { Injectable } from '@nestjs/common';
import {
  ConnectionStatus,
  GymStatus,
  InvoiceStatus,
  OrganizationStatus,
  PaymentStatus,
} from '@gym-erp/database';
import { getIstCurrentMonthBoundsUtc, getIstTodayBoundsUtc } from '../../common/utils/ist-date.util';
import { PrismaService } from '../../database/prisma.service';
import { round2 } from '../billing/billing-gst.util';

@Injectable()
export class PlatformService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview() {
    const { dayStartUtc, nextDayStartUtc } = getIstTodayBoundsUtc();
    const { monthStartUtc, nextMonthStartUtc } = getIstCurrentMonthBoundsUtc();

    const [
      orgGroups,
      gymGroups,
      totalBranches,
      totalMembers,
      checkInsToday,
      billedMonthRows,
      collectedMonthPayments,
      openInvoices,
      suspendedGyms,
      errorProviders,
    ] = await Promise.all([
      this.prisma.admin.organization.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.admin.gym.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.admin.branch.count(),
      this.prisma.admin.member.count(),
      this.prisma.admin.attendanceRecord.count({
        where: {
          checkInTime: {
            gte: dayStartUtc,
            lt: nextDayStartUtc,
          },
        },
      }),
      this.prisma.admin.invoice.findMany({
        where: {
          status: { notIn: [InvoiceStatus.DRAFT, InvoiceStatus.CANCELLED] },
          OR: [
            { issuedAt: { gte: monthStartUtc, lt: nextMonthStartUtc } },
            { issuedAt: null, createdAt: { gte: monthStartUtc, lt: nextMonthStartUtc } },
          ],
        },
        select: { totalAmount: true, currency: true },
      }),
      this.prisma.admin.paymentTransaction.findMany({
        where: {
          status: PaymentStatus.SUCCESS,
          OR: [
            { paidAt: { gte: monthStartUtc, lt: nextMonthStartUtc } },
            { paidAt: null, createdAt: { gte: monthStartUtc, lt: nextMonthStartUtc } },
          ],
        },
        select: { amount: true },
      }),
      this.prisma.admin.invoice.findMany({
        where: {
          status: {
            in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE],
          },
        },
        include: {
          organization: { select: { name: true } },
          payment_transactions: {
            where: { status: PaymentStatus.SUCCESS },
            select: { amount: true },
          },
        },
        orderBy: { dueDate: 'asc' },
      }),
      this.prisma.admin.gym.findMany({
        where: { status: GymStatus.SUSPENDED },
        select: {
          id: true,
          name: true,
          status: true,
          organization: { select: { name: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 10,
      }),
      this.prisma.admin.providerConnection.findMany({
        where: { status: ConnectionStatus.ERROR },
        select: {
          id: true,
          gymId: true,
          providerType: true,
          status: true,
          lastErrorMessage: true,
          gym: { select: { name: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 10,
      }),
    ]);

    const orgCounts: Record<OrganizationStatus, number> = {
      [OrganizationStatus.ACTIVE]: 0,
      [OrganizationStatus.SUSPENDED]: 0,
      [OrganizationStatus.CANCELLED]: 0,
    };
    for (const row of orgGroups) {
      orgCounts[row.status] = row._count._all;
    }

    const gymsByStatus: Record<GymStatus, number> = {
      [GymStatus.TRIAL]: 0,
      [GymStatus.ACTIVE]: 0,
      [GymStatus.SUSPENDED]: 0,
      [GymStatus.CANCELLED]: 0,
    };
    for (const row of gymGroups) {
      gymsByStatus[row.status] = row._count._all;
    }

    const totalOrganizations =
      orgCounts[OrganizationStatus.ACTIVE] +
      orgCounts[OrganizationStatus.SUSPENDED] +
      orgCounts[OrganizationStatus.CANCELLED];
    const totalGyms =
      gymsByStatus[GymStatus.TRIAL] +
      gymsByStatus[GymStatus.ACTIVE] +
      gymsByStatus[GymStatus.SUSPENDED] +
      gymsByStatus[GymStatus.CANCELLED];

    const billedThisMonth = round2(
      billedMonthRows.reduce((sum, row) => sum + Number(row.totalAmount), 0),
    );
    const collectedThisMonth = round2(
      collectedMonthPayments.reduce((sum, row) => sum + Number(row.amount), 0),
    );

    let outstandingTotal = 0;
    let overdueCount = 0;
    let overdueTotal = 0;
    const overdueInvoices: Array<{
      id: string;
      invoiceNumber: string;
      organizationName: string;
      currency: string;
      balanceDue: string;
      status: InvoiceStatus;
      dueDate: Date;
    }> = [];

    for (const inv of openInvoices) {
      const paid = round2(
        inv.payment_transactions.reduce((sum, tx) => sum + Number(tx.amount), 0),
      );
      const due = Math.max(0, round2(Number(inv.totalAmount) - paid));
      outstandingTotal = round2(outstandingTotal + due);
      if (inv.status === InvoiceStatus.OVERDUE) {
        overdueCount += 1;
        overdueTotal = round2(overdueTotal + due);
        if (overdueInvoices.length < 10) {
          overdueInvoices.push({
            id: inv.id,
            invoiceNumber: inv.invoiceNumber,
            organizationName: inv.organization.name,
            currency: inv.currency,
            balanceDue: due.toFixed(2),
            status: inv.status,
            dueDate: inv.dueDate,
          });
        }
      }
    }

    return {
      totalOrganizations,
      activeOrganizations: orgCounts[OrganizationStatus.ACTIVE],
      suspendedOrganizations: orgCounts[OrganizationStatus.SUSPENDED],
      totalGyms,
      gymsByStatus,
      totalBranches,
      totalMembers,
      checkInsToday,
      saasBilling: {
        currency: billedMonthRows[0]?.currency ?? openInvoices[0]?.currency ?? 'INR',
        billedThisMonth: billedThisMonth.toFixed(2),
        collectedThisMonth: collectedThisMonth.toFixed(2),
        outstanding: outstandingTotal.toFixed(2),
        overdueCount,
        overdueAmount: overdueTotal.toFixed(2),
      },
      attention: {
        suspendedGyms: suspendedGyms.map((g) => ({
          id: g.id,
          name: g.name,
          organizationName: g.organization.name,
          status: g.status,
        })),
        overdueInvoices,
        errorProviders: errorProviders.map((p) => ({
          id: p.id,
          gymId: p.gymId,
          gymName: p.gym.name,
          providerType: p.providerType,
          status: p.status,
          lastErrorMessage: p.lastErrorMessage,
        })),
      },
    };
  }
}

