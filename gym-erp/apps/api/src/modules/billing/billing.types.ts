import {
  InvoiceStatus,
  MemberInvoiceStatus,
  MemberPaymentStatus,
  PaymentStatus,
  Prisma,
} from '@gym-erp/database';
import { round2 } from './billing-gst.util';

export const MEMBER_PAYMENT_INCLUDE = {
  invoice: {
    select: {
      invoiceNumber: true,
      currency: true,
      member: {
        select: {
          firstName: true,
          lastName: true,
          memberCode: true,
        },
      },
    },
  },
} satisfies Prisma.MemberPaymentInclude;

export const MEMBER_INVOICE_INCLUDE = {
  member: {
    select: {
      firstName: true,
      lastName: true,
      memberCode: true,
      branchId: true,
    },
  },
  subscription: {
    select: {
      planVersion: {
        select: {
          plan: {
            select: {
              name: true,
            },
          },
        },
      },
    },
  },
  payments: {
    include: MEMBER_PAYMENT_INCLUDE,
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.MemberInvoiceInclude;

export interface MemberPaymentView {
  id: string;
  memberInvoiceId: string;
  invoiceNumber: string;
  currency: string;
  memberFirstName: string;
  memberLastName: string;
  memberCode: string;
  amount: string;
  gateway: string;
  gatewayRef: string | null;
  status: MemberPaymentStatus;
  failureReason: string | null;
  paidAt: Date | null;
  refundedAmount: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MemberInvoiceView {
  id: string;
  gymId: string;
  memberId: string;
  memberFirstName: string;
  memberLastName: string;
  memberCode: string;
  subscriptionId: string | null;
  planName: string | null;
  invoiceNumber: string;
  currency: string;
  dueDate: Date;
  status: MemberInvoiceStatus;
  issuedAt: Date;
  notes: string | null;
  subtotal: string;
  taxAmount: string;
  discountAmount: string;
  totalAmount: string;
  amountPaid: string;
  balanceDue: string;
  isGst: boolean;
  gstRate: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  sacCode: string | null;
  supplierGstin: string | null;
  customerGstin: string | null;
  placeOfSupply: string | null;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  payments?: MemberPaymentView[];
}

export interface MemberInvoiceSummaryView {
  currency: string;
  totalBilledThisMonth: string;
  totalCollectedThisMonth: string;
  totalOutstanding: string;
  overdueCount: number;
  overdueAmount: string;
}

export interface SaasPaymentTransactionView {
  id: string;
  invoiceId: string;
  amount: string;
  currency: string;
  gateway: string;
  gatewayRef: string | null;
  status: PaymentStatus;
  failureReason: string | null;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SaasInvoiceView {
  id: string;
  organizationId: string;
  organizationName: string;
  gymId: string | null;
  gymName: string | null;
  invoiceNumber: string;
  billingPeriodStart: Date;
  billingPeriodEnd: Date;
  baseSubscription: string;
  neonUsageCost: string;
  sanityUsageCost: string;
  maintenanceCost: string;
  markupRate: string;
  totalAmount: string;
  amountPaid: string;
  balanceDue: string;
  isGst: boolean;
  gstRate: string;
  taxAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  sacCode: string | null;
  supplierGstin: string | null;
  customerGstin: string | null;
  placeOfSupply: string | null;
  currency: string;
  status: InvoiceStatus;
  dueDate: Date;
  issuedAt: Date | null;
  paidAt: Date | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  payments?: SaasPaymentTransactionView[];
}

export function serializeMemberPayment(row: {
  id: string;
  memberInvoiceId: string;
  amount: Prisma.Decimal;
  gateway: string;
  gatewayRef: string | null;
  status: MemberPaymentStatus;
  failureReason: string | null;
  paidAt: Date | null;
  refundedAmount: Prisma.Decimal;
  createdAt: Date;
  updatedAt: Date;
  invoice?: {
    invoiceNumber: string;
    currency?: string;
    member: {
      firstName: string;
      lastName: string;
      memberCode: string;
    };
  };
}): MemberPaymentView {
  const { invoice, ...paymentFields } = row;
  return {
    ...paymentFields,
    invoiceNumber: invoice?.invoiceNumber ?? '',
    currency: invoice?.currency ?? 'INR',
    memberFirstName: invoice?.member.firstName ?? '',
    memberLastName: invoice?.member.lastName ?? '',
    memberCode: invoice?.member.memberCode ?? '',
    amount: row.amount.toFixed(2),
    refundedAmount: row.refundedAmount.toFixed(2),
  };
}

export function serializeMemberInvoice(
  row: {
    id: string;
    gymId: string;
    memberId: string;
    subscriptionId: string | null;
    invoiceNumber: string;
    currency: string;
    dueDate: Date;
    status: MemberInvoiceStatus;
    issuedAt: Date;
    notes: string | null;
    subtotal: Prisma.Decimal;
    taxAmount: Prisma.Decimal;
    discountAmount: Prisma.Decimal;
    totalAmount: Prisma.Decimal;
    isGst: boolean;
    gstRate: Prisma.Decimal;
    cgstAmount: Prisma.Decimal;
    sgstAmount: Prisma.Decimal;
    igstAmount: Prisma.Decimal;
    sacCode: string | null;
    supplierGstin: string | null;
    customerGstin: string | null;
    placeOfSupply: string | null;
    paidAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    member?: {
      firstName: string;
      lastName: string;
      memberCode: string;
      branchId?: string | null;
    };
    subscription?: {
      planVersion: {
        plan: {
          name: string;
        };
      };
    } | null;
    payments?: Array<Parameters<typeof serializeMemberPayment>[0]>;
  },
): MemberInvoiceView {
  const netPaid = round2(
    (row.payments ?? []).reduce((sum, payment) => {
      if (
        payment.status !== MemberPaymentStatus.SUCCESS &&
        payment.status !== MemberPaymentStatus.REFUNDED
      ) {
        return sum;
      }
      return sum + Math.max(0, Number(payment.amount) - Number(payment.refundedAmount));
    }, 0),
  );
  const balanceDue =
    row.status === MemberInvoiceStatus.CANCELLED
      ? 0
      : Math.max(0, round2(Number(row.totalAmount) - netPaid));

  return {
    id: row.id,
    gymId: row.gymId,
    memberId: row.memberId,
    memberFirstName: row.member?.firstName ?? '',
    memberLastName: row.member?.lastName ?? '',
    memberCode: row.member?.memberCode ?? '',
    subscriptionId: row.subscriptionId,
    planName: row.subscription?.planVersion.plan.name ?? null,
    invoiceNumber: row.invoiceNumber,
    currency: row.currency,
    dueDate: row.dueDate,
    status: row.status,
    issuedAt: row.issuedAt,
    notes: row.notes,
    subtotal: row.subtotal.toFixed(2),
    taxAmount: row.taxAmount.toFixed(2),
    discountAmount: row.discountAmount.toFixed(2),
    totalAmount: row.totalAmount.toFixed(2),
    amountPaid: netPaid.toFixed(2),
    balanceDue: balanceDue.toFixed(2),
    isGst: row.isGst,
    gstRate: row.gstRate.toFixed(2),
    cgstAmount: row.cgstAmount.toFixed(2),
    sgstAmount: row.sgstAmount.toFixed(2),
    igstAmount: row.igstAmount.toFixed(2),
    sacCode: row.sacCode,
    supplierGstin: row.supplierGstin,
    customerGstin: row.customerGstin,
    placeOfSupply: row.placeOfSupply,
    paidAt: row.paidAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.payments ? { payments: row.payments.map(serializeMemberPayment) } : {}),
  };
}

export function serializeSaasPayment(row: {
  id: string;
  invoiceId: string;
  amount: Prisma.Decimal;
  currency: string;
  gateway: string;
  gatewayRef: string | null;
  status: PaymentStatus;
  failureReason: string | null;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): SaasPaymentTransactionView {
  return {
    ...row,
    amount: row.amount.toFixed(2),
  };
}

export function serializeSaasInvoice(row: {
  id: string;
  organizationId: string;
  gymId: string | null;
  invoiceNumber: string;
  billingPeriodStart: Date;
  billingPeriodEnd: Date;
  baseSubscription: Prisma.Decimal;
  neonUsageCost: Prisma.Decimal;
  sanityUsageCost: Prisma.Decimal;
  maintenanceCost: Prisma.Decimal;
  markupRate: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
  isGst: boolean;
  gstRate: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  cgstAmount: Prisma.Decimal;
  sgstAmount: Prisma.Decimal;
  igstAmount: Prisma.Decimal;
  sacCode: string | null;
  supplierGstin: string | null;
  customerGstin: string | null;
  placeOfSupply: string | null;
  currency: string;
  status: InvoiceStatus;
  dueDate: Date;
  issuedAt: Date | null;
  paidAt: Date | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  organization?: { name: string } | null;
  gyms?: { name: string } | null;
  payment_transactions?: Array<Parameters<typeof serializeSaasPayment>[0]>;
}): SaasInvoiceView {
  const netPaid = round2(
    (row.payment_transactions ?? []).reduce((sum, txRow) => {
      if (txRow.status !== PaymentStatus.SUCCESS) return sum;
      return sum + Number(txRow.amount);
    }, 0),
  );
  const balanceDue =
    row.status === InvoiceStatus.CANCELLED
      ? 0
      : Math.max(0, round2(Number(row.totalAmount) - netPaid));

  return {
    id: row.id,
    organizationId: row.organizationId,
    organizationName: row.organization?.name ?? '',
    gymId: row.gymId,
    gymName: row.gyms?.name ?? null,
    invoiceNumber: row.invoiceNumber,
    billingPeriodStart: row.billingPeriodStart,
    billingPeriodEnd: row.billingPeriodEnd,
    baseSubscription: row.baseSubscription.toFixed(2),
    neonUsageCost: row.neonUsageCost.toFixed(2),
    sanityUsageCost: row.sanityUsageCost.toFixed(2),
    maintenanceCost: row.maintenanceCost.toFixed(2),
    markupRate: row.markupRate.toFixed(4),
    totalAmount: row.totalAmount.toFixed(2),
    amountPaid: netPaid.toFixed(2),
    balanceDue: balanceDue.toFixed(2),
    isGst: row.isGst,
    gstRate: row.gstRate.toFixed(2),
    taxAmount: row.taxAmount.toFixed(2),
    cgstAmount: row.cgstAmount.toFixed(2),
    sgstAmount: row.sgstAmount.toFixed(2),
    igstAmount: row.igstAmount.toFixed(2),
    sacCode: row.sacCode,
    supplierGstin: row.supplierGstin,
    customerGstin: row.customerGstin,
    placeOfSupply: row.placeOfSupply,
    currency: row.currency,
    status: row.status,
    dueDate: row.dueDate,
    issuedAt: row.issuedAt,
    paidAt: row.paidAt,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.payment_transactions
      ? { payments: row.payment_transactions.map(serializeSaasPayment) }
      : {}),
  };
}

