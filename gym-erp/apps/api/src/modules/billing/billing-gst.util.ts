import { BadRequestException, UnprocessableEntityException } from '@nestjs/common';

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const STATE_CODE_PATTERN = /^[0-9]{2}$/;
export const BILLING_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP'] as const;

export interface GstCalculationInput {
  taxableAmount: number;
  isGst: boolean;
  gstRate?: number | null;
  supplierGstin?: string | null;
  supplierStateCode?: string | null;
  customerGstin?: string | null;
  placeOfSupply?: string | null;
  sacCode?: string | null;
}

export interface GstCalculationOutput {
  isGst: boolean;
  gstRate: number;
  taxAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  sacCode: string | null;
  supplierGstin: string | null;
  customerGstin: string | null;
  placeOfSupply: string | null;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Computes consistent GST (intra-state CGST+SGST or inter-state IGST) or Non-GST tax breakdown.
 * Enforces exact DB constraint reconciliation:
 *   taxAmount = cgstAmount + sgstAmount + igstAmount, cgstAmount === sgstAmount.
 */
export function calculateGstBreakdown(input: GstCalculationInput): GstCalculationOutput {
  if (input.taxableAmount < 0) {
    throw new BadRequestException('Taxable invoice amount cannot be negative.');
  }

  if (!input.isGst) {
    if (input.gstRate !== undefined && input.gstRate !== null && input.gstRate > 0) {
      throw new BadRequestException('Cannot set non-zero gstRate when isGst is false.');
    }
    return {
      isGst: false,
      gstRate: 0,
      taxAmount: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      sacCode: null,
      supplierGstin: null,
      customerGstin: null,
      placeOfSupply: null,
    };
  }

  const supplierGstin = input.supplierGstin?.trim().toUpperCase() ?? null;
  if (!supplierGstin || !GSTIN_PATTERN.test(supplierGstin)) {
    throw new UnprocessableEntityException(
      'Valid 15-character supplierGstin (or enabled gym GST profile) is required for a GST invoice.',
    );
  }

  const gstRate = input.gstRate ?? 0;
  if (gstRate < 0 || gstRate > 100) {
    throw new BadRequestException('gstRate must be between 0 and 100.');
  }

  const customerGstin = input.customerGstin?.trim().toUpperCase() ?? null;
  if (customerGstin && !GSTIN_PATTERN.test(customerGstin)) {
    throw new BadRequestException('customerGstin must be a valid 15-character uppercase GSTIN.');
  }

  const supplierState =
    input.supplierStateCode?.trim() ?? supplierGstin.slice(0, 2);
  if (!STATE_CODE_PATTERN.test(supplierState)) {
    throw new BadRequestException('supplierStateCode must be a 2-digit GST state code.');
  }

  const placeOfSupply =
    input.placeOfSupply?.trim() ??
    (customerGstin ? customerGstin.slice(0, 2) : null) ??
    supplierState;
  if (!STATE_CODE_PATTERN.test(placeOfSupply)) {
    throw new BadRequestException('placeOfSupply must be a 2-digit GST state code.');
  }

  const sacCode = input.sacCode?.trim() || null;

  if (placeOfSupply !== supplierState) {
    const igstAmount = round2((input.taxableAmount * gstRate) / 100);
    return {
      isGst: true,
      gstRate: round2(gstRate),
      taxAmount: igstAmount,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount,
      sacCode,
      supplierGstin,
      customerGstin,
      placeOfSupply,
    };
  }

  const half = round2((input.taxableAmount * gstRate) / 200);
  const totalTax = round2(half + half);
  return {
    isGst: true,
    gstRate: round2(gstRate),
    taxAmount: totalTax,
    cgstAmount: half,
    sgstAmount: half,
    igstAmount: 0,
    sacCode,
    supplierGstin,
    customerGstin,
    placeOfSupply,
  };
}

