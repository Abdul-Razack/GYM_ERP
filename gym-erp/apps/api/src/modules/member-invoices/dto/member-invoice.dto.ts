import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MemberInvoiceStatus, MemberPaymentStatus } from '@gym-erp/database';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import {
  BILLING_CURRENCIES,
  GSTIN_PATTERN,
  STATE_CODE_PATTERN,
} from '../../billing/billing-gst.util';

export class CreateMemberInvoiceDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  memberId!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  subscriptionId?: string | null;

  @ApiPropertyOptional({ description: 'Required unless auto-derived from subscriptionId planVersion price', minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  subtotal?: number;

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  discountAmount?: number;

  @ApiPropertyOptional({ enum: BILLING_CURRENCIES })
  @IsOptional()
  @IsString()
  @IsIn(BILLING_CURRENCIES)
  currency?: string;

  @ApiProperty()
  @IsDateString()
  dueDate!: string;

  @ApiPropertyOptional({ description: 'Defaults to active gym gstEnabled setting when omitted' })
  @IsOptional()
  @IsBoolean()
  isGst?: boolean;

  @ApiPropertyOptional({ minimum: 0, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  gstRate?: number;

  @ApiPropertyOptional({ type: String, nullable: true, example: '999722' })
  @IsOptional()
  @IsString()
  sacCode?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '29ABCDE1234F1Z5' })
  @IsOptional()
  @Matches(GSTIN_PATTERN, { message: 'supplierGstin must be a valid 15-character uppercase GSTIN' })
  supplierGstin?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '29' })
  @IsOptional()
  @Matches(STATE_CODE_PATTERN, { message: 'supplierStateCode must be a 2-digit GST state code' })
  supplierStateCode?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '27XYZAB5678C1Z2' })
  @IsOptional()
  @Matches(GSTIN_PATTERN, { message: 'customerGstin must be a valid 15-character uppercase GSTIN' })
  customerGstin?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '29' })
  @IsOptional()
  @Matches(STATE_CODE_PATTERN, { message: 'placeOfSupply must be a 2-digit GST state code' })
  placeOfSupply?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  notes?: string | null;
}

export class UpdateMemberInvoiceDto {
  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  subtotal?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  discountAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isGst?: boolean;

  @ApiPropertyOptional({ minimum: 0, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  gstRate?: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  sacCode?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(GSTIN_PATTERN, { message: 'supplierGstin must be a valid 15-character uppercase GSTIN' })
  supplierGstin?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(STATE_CODE_PATTERN, { message: 'supplierStateCode must be a 2-digit GST state code' })
  supplierStateCode?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(GSTIN_PATTERN, { message: 'customerGstin must be a valid 15-character uppercase GSTIN' })
  customerGstin?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(STATE_CODE_PATTERN, { message: 'placeOfSupply must be a 2-digit GST state code' })
  placeOfSupply?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  notes?: string | null;
}

export class CancelMemberInvoiceDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  reason?: string | null;
}

export class QueryMemberInvoicesDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  memberId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  subscriptionId?: string;

  @ApiPropertyOptional({ enum: MemberInvoiceStatus })
  @IsOptional()
  @IsEnum(MemberInvoiceStatus)
  status?: MemberInvoiceStatus;

  @ApiPropertyOptional({ description: 'Search by invoice number, member name, or member code' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: 'Filter invoices for members in branch (gym-wide roles)' })
  @IsOptional()
  @IsString()
  branchId?: string;

  @ApiPropertyOptional({ description: 'Filter by minimum due date (ISO date-time)' })
  @IsOptional()
  @IsDateString()
  dueFrom?: string;

  @ApiPropertyOptional({ description: 'Filter by maximum due date (ISO date-time)' })
  @IsOptional()
  @IsDateString()
  dueTo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  isGst?: boolean;
}

export class QueryMemberInvoiceSummaryDto {
  @ApiPropertyOptional({ description: 'Optional branch filter (gym-wide roles only)' })
  @IsOptional()
  @IsString()
  branchId?: string;
}

export class MemberInvoiceSummaryViewDto {
  @ApiProperty()
  currency!: string;

  @ApiProperty()
  totalBilledThisMonth!: string;

  @ApiProperty()
  totalCollectedThisMonth!: string;

  @ApiProperty()
  totalOutstanding!: string;

  @ApiProperty()
  overdueCount!: number;

  @ApiProperty()
  overdueAmount!: string;
}

export class MemberPaymentViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  memberInvoiceId!: string;

  @ApiProperty()
  invoiceNumber!: string;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  memberFirstName!: string;

  @ApiProperty()
  memberLastName!: string;

  @ApiProperty()
  memberCode!: string;

  @ApiProperty()
  amount!: string;

  @ApiProperty()
  gateway!: string;

  @ApiProperty({ type: String, nullable: true })
  gatewayRef!: string | null;

  @ApiProperty({ enum: MemberPaymentStatus })
  status!: MemberPaymentStatus;

  @ApiProperty({ type: String, nullable: true })
  failureReason!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  paidAt!: string | null;

  @ApiProperty()
  refundedAmount!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class MemberInvoiceViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  gymId!: string;

  @ApiProperty()
  memberId!: string;

  @ApiProperty()
  memberFirstName!: string;

  @ApiProperty()
  memberLastName!: string;

  @ApiProperty()
  memberCode!: string;

  @ApiProperty({ type: String, nullable: true })
  subscriptionId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  planName!: string | null;

  @ApiProperty()
  invoiceNumber!: string;

  @ApiProperty()
  currency!: string;

  @ApiProperty({ format: 'date-time' })
  dueDate!: string;

  @ApiProperty({ enum: MemberInvoiceStatus })
  status!: MemberInvoiceStatus;

  @ApiProperty({ format: 'date-time' })
  issuedAt!: string;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty()
  subtotal!: string;

  @ApiProperty()
  taxAmount!: string;

  @ApiProperty()
  discountAmount!: string;

  @ApiProperty()
  totalAmount!: string;

  @ApiProperty()
  amountPaid!: string;

  @ApiProperty()
  balanceDue!: string;

  @ApiProperty()
  isGst!: boolean;

  @ApiProperty()
  gstRate!: string;

  @ApiProperty()
  cgstAmount!: string;

  @ApiProperty()
  sgstAmount!: string;

  @ApiProperty()
  igstAmount!: string;

  @ApiProperty({ type: String, nullable: true })
  sacCode!: string | null;

  @ApiProperty({ type: String, nullable: true })
  supplierGstin!: string | null;

  @ApiProperty({ type: String, nullable: true })
  customerGstin!: string | null;

  @ApiProperty({ type: String, nullable: true })
  placeOfSupply!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  paidAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiPropertyOptional({ type: [MemberPaymentViewDto] })
  payments?: MemberPaymentViewDto[];
}

export class PaginatedMemberInvoicesViewDto {
  @ApiProperty({ type: [MemberInvoiceViewDto] })
  items!: MemberInvoiceViewDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  offset!: number;
}

