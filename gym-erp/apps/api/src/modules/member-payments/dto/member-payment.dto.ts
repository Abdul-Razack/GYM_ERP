import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MemberPaymentStatus } from '@gym-erp/database';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { MemberInvoiceViewDto, MemberPaymentViewDto } from '../../member-invoices/dto/member-invoice.dto';

export class CreateMemberPaymentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  memberInvoiceId!: string;

  @ApiProperty({ minimum: 0.01 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount!: number;

  @ApiPropertyOptional({ default: 'MANUAL' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  gateway?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  gatewayRef?: string | null;

  @ApiPropertyOptional({
    enum: [MemberPaymentStatus.PENDING, MemberPaymentStatus.SUCCESS],
    default: MemberPaymentStatus.SUCCESS,
  })
  @IsOptional()
  @IsIn([MemberPaymentStatus.PENDING, MemberPaymentStatus.SUCCESS])
  status?: MemberPaymentStatus;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  @IsOptional()
  @IsDateString()
  paidAt?: string | null;
}

export class UpdateMemberPaymentDto {
  @ApiProperty({ enum: [MemberPaymentStatus.SUCCESS, MemberPaymentStatus.FAILED] })
  @IsIn([MemberPaymentStatus.SUCCESS, MemberPaymentStatus.FAILED])
  status!: MemberPaymentStatus;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  gatewayRef?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  failureReason?: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  @IsOptional()
  @IsDateString()
  paidAt?: string | null;
}

export class RefundMemberPaymentDto {
  @ApiProperty({ minimum: 0.01 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  refundAmount!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  reason?: string | null;
}

export class QueryMemberPaymentsDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Filter by member invoice ID (alias for memberInvoiceId)' })
  @IsOptional()
  @IsString()
  invoiceId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  memberInvoiceId?: string;

  @ApiPropertyOptional({ description: 'Filter by member ID' })
  @IsOptional()
  @IsString()
  memberId?: string;

  @ApiPropertyOptional({ description: 'Filter payments for members in branch (gym-wide roles)' })
  @IsOptional()
  @IsString()
  branchId?: string;

  @ApiPropertyOptional({ enum: MemberPaymentStatus })
  @IsOptional()
  @IsEnum(MemberPaymentStatus)
  status?: MemberPaymentStatus;

  @ApiPropertyOptional({ description: 'Filter by payment method (alias for gateway)' })
  @IsOptional()
  @IsString()
  method?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  gateway?: string;

  @ApiPropertyOptional({ description: 'Search by invoice number, member name, member code, or reference' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: 'Filter payments from date/time (ISO date-time)' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'Filter payments through date/time (ISO date-time)' })
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class PaginatedMemberPaymentsViewDto {
  @ApiProperty({ type: [MemberPaymentViewDto] })
  items!: MemberPaymentViewDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  offset!: number;
}

export class MemberPaymentWithInvoiceViewDto {
  @ApiProperty({ type: MemberPaymentViewDto })
  payment!: MemberPaymentViewDto;

  @ApiProperty({ type: MemberInvoiceViewDto })
  invoice!: MemberInvoiceViewDto;
}


