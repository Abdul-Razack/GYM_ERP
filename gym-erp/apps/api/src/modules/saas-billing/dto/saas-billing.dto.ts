import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { InvoiceStatus, PaymentStatus } from '@gym-erp/database';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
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

export class CreateSaasInvoiceDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  organizationId!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  gymId?: string | null;

  @ApiProperty()
  @IsDateString()
  billingPeriodStart!: string;

  @ApiProperty()
  @IsDateString()
  billingPeriodEnd!: string;

  @ApiProperty({ minimum: 0 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  baseSubscription!: number;

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  neonUsageCost?: number;

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  sanityUsageCost?: number;

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  maintenanceCost?: number;

  @ApiPropertyOptional({ default: 0, minimum: 0, maximum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(1)
  markupRate?: number;

  @ApiPropertyOptional({ default: false })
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

  @ApiPropertyOptional({ type: String, nullable: true, example: '998314' })
  @IsOptional()
  @IsString()
  sacCode?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '29PLATF1234G1Z9' })
  @IsOptional()
  @Matches(GSTIN_PATTERN, { message: 'supplierGstin must be a valid 15-character uppercase GSTIN' })
  supplierGstin?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '29ABCDE1234F1Z5' })
  @IsOptional()
  @Matches(GSTIN_PATTERN, { message: 'customerGstin must be a valid 15-character uppercase GSTIN' })
  customerGstin?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '29' })
  @IsOptional()
  @Matches(STATE_CODE_PATTERN, { message: 'placeOfSupply must be a 2-digit GST state code' })
  placeOfSupply?: string | null;

  @ApiPropertyOptional({ enum: BILLING_CURRENCIES, default: 'INR' })
  @IsOptional()
  @IsString()
  @IsIn(BILLING_CURRENCIES)
  currency?: string;

  @ApiProperty()
  @IsDateString()
  dueDate!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  notes?: string | null;
}

export class QuerySaasInvoicesDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  organizationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  gymId?: string;

  @ApiPropertyOptional({ enum: InvoiceStatus })
  @IsOptional()
  @IsEnum(InvoiceStatus)
  status?: InvoiceStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  isGst?: boolean;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString()
  dueFrom?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString()
  dueTo?: string;
}

export class CreateSaasPaymentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  invoiceId!: string;

  @ApiProperty({ minimum: 0.01 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount!: number;

  @ApiPropertyOptional({ enum: BILLING_CURRENCIES })
  @IsOptional()
  @IsString()
  @IsIn(BILLING_CURRENCIES)
  currency?: string;

  @ApiProperty({ default: 'STRIPE' })
  @IsString()
  @IsNotEmpty()
  gateway!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  gatewayRef?: string | null;

  @ApiPropertyOptional({
    enum: [PaymentStatus.PENDING, PaymentStatus.SUCCESS],
    default: PaymentStatus.SUCCESS,
  })
  @IsOptional()
  @IsIn([PaymentStatus.PENDING, PaymentStatus.SUCCESS])
  status?: PaymentStatus;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDateString()
  paidAt?: string | null;
}

export class UpdateSaasPaymentDto {
  @ApiProperty({ enum: [PaymentStatus.SUCCESS, PaymentStatus.FAILED, PaymentStatus.REFUNDED] })
  @IsIn([PaymentStatus.SUCCESS, PaymentStatus.FAILED, PaymentStatus.REFUNDED])
  status!: PaymentStatus;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  failureReason?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDateString()
  paidAt?: string | null;
}

export class SaasPaymentTransactionViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  invoiceId!: string;

  @ApiProperty()
  amount!: string;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  gateway!: string;

  @ApiProperty({ type: String, nullable: true })
  gatewayRef!: string | null;

  @ApiProperty({ enum: PaymentStatus })
  status!: PaymentStatus;

  @ApiProperty({ type: String, nullable: true })
  failureReason!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  paidAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class SaasInvoiceViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  organizationId!: string;

  @ApiProperty()
  organizationName!: string;

  @ApiProperty({ type: String, nullable: true })
  gymId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  gymName!: string | null;

  @ApiProperty()
  invoiceNumber!: string;

  @ApiProperty({ format: 'date-time' })
  billingPeriodStart!: string;

  @ApiProperty({ format: 'date-time' })
  billingPeriodEnd!: string;

  @ApiProperty()
  baseSubscription!: string;

  @ApiProperty()
  neonUsageCost!: string;

  @ApiProperty()
  sanityUsageCost!: string;

  @ApiProperty()
  maintenanceCost!: string;

  @ApiProperty()
  markupRate!: string;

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
  taxAmount!: string;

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

  @ApiProperty()
  currency!: string;

  @ApiProperty({ enum: InvoiceStatus })
  status!: InvoiceStatus;

  @ApiProperty({ format: 'date-time' })
  dueDate!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  issuedAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  paidAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiPropertyOptional({ type: [SaasPaymentTransactionViewDto] })
  payments?: SaasPaymentTransactionViewDto[];
}

export class PaginatedSaasInvoicesViewDto {
  @ApiProperty({ type: [SaasInvoiceViewDto] })
  items!: SaasInvoiceViewDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  offset!: number;
}

export class SaasPaymentWithInvoiceViewDto {
  @ApiProperty({ type: SaasPaymentTransactionViewDto })
  payment!: SaasPaymentTransactionViewDto;

  @ApiProperty({ type: SaasInvoiceViewDto })
  invoice!: SaasInvoiceViewDto;
}

