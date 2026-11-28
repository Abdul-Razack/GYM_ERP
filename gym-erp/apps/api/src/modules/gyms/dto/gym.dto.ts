import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { GymStatus } from '@gym-erp/database';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const STATE_CODE_REGEX = /^[0-9]{2}$/;

export class CreateGymDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  organizationId!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 'iron-main' })
  @IsString()
  @IsNotEmpty()
  @Matches(/^[a-z0-9-]+$/, { message: 'slug must be lowercase alphanumeric with hyphens' })
  @MaxLength(80)
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  ownerUserId?: string;

  @ApiPropertyOptional({ default: 'INR' })
  @IsOptional()
  @IsString()
  @Matches(/^(INR|USD|EUR|GBP)$/, { message: 'currency must be INR, USD, EUR, or GBP' })
  currency?: string;

  @ApiPropertyOptional({ default: 'Asia/Kolkata' })
  @IsOptional()
  @IsString()
  timezone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  gstEnabled?: boolean;

  @ApiPropertyOptional({ nullable: true, example: '29ABCDE1234F1Z5' })
  @IsOptional()
  @Matches(GSTIN_REGEX, { message: 'gstin must be a valid 15-character uppercase Indian GSTIN' })
  gstin?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '29' })
  @IsOptional()
  @Matches(STATE_CODE_REGEX, { message: 'gstStateCode must be a 2-digit GST state code' })
  gstStateCode?: string | null;

  @ApiPropertyOptional({ default: 0, minimum: 0, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  defaultGstRate?: number;

  @ApiPropertyOptional({ nullable: true, example: '999722' })
  @IsOptional()
  @IsString()
  defaultSacCode?: string | null;
}

export class UpdateGymProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  description?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  logoUrl?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @Matches(/^[+\d\s()-]{7,20}$/, {
    message: 'Phone number must be 7 to 20 digits or symbols (+, -, spaces, parentheses).',
  })
  phone?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsEmail()
  email?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  address?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  timezone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  gstEnabled?: boolean;

  @ApiPropertyOptional({ nullable: true, example: '29ABCDE1234F1Z5' })
  @IsOptional()
  @Matches(GSTIN_REGEX, { message: 'gstin must be a valid 15-character uppercase Indian GSTIN' })
  gstin?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '29' })
  @IsOptional()
  @Matches(STATE_CODE_REGEX, { message: 'gstStateCode must be a 2-digit GST state code' })
  gstStateCode?: string | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  defaultGstRate?: number;

  @ApiPropertyOptional({ nullable: true, example: '999722' })
  @IsOptional()
  @IsString()
  defaultSacCode?: string | null;
}

export class QueryAdminGymsDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search by gym name, slug, organization name, or owner email' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: GymStatus })
  @IsOptional()
  @IsEnum(GymStatus)
  status?: GymStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  organizationId?: string;
}

export class UpdateGymStatusDto {
  @ApiProperty({ enum: GymStatus })
  @IsEnum(GymStatus)
  status!: GymStatus;

  @ApiPropertyOptional({ description: 'Required when suspending or cancelling a gym' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AdminGymViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  organizationId!: string;

  @ApiProperty()
  organizationName!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: String, nullable: true })
  logoUrl!: string | null;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  timezone!: string;

  @ApiProperty({ enum: GymStatus })
  status!: GymStatus;

  @ApiProperty({ type: String, nullable: true })
  phone!: string | null;

  @ApiProperty({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty({ type: String, nullable: true })
  address!: string | null;

  @ApiProperty({ type: String, nullable: true })
  ownerName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  ownerEmail!: string | null;

  @ApiProperty()
  branchCount!: number;

  @ApiProperty()
  memberCount!: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastActivityAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class PaginatedAdminGymsViewDto {
  @ApiProperty({ type: [AdminGymViewDto] })
  items!: AdminGymViewDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  offset!: number;
}

export class GymViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  organizationId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: String, nullable: true })
  logoUrl!: string | null;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  timezone!: string;

  @ApiProperty({ enum: GymStatus })
  status!: GymStatus;

  @ApiProperty({ type: String, nullable: true })
  phone!: string | null;

  @ApiProperty({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty({ type: String, nullable: true })
  address!: string | null;

  @ApiProperty()
  gstEnabled!: boolean;

  @ApiProperty({ type: String, nullable: true })
  gstin!: string | null;

  @ApiProperty({ type: String, nullable: true })
  gstStateCode!: string | null;

  @ApiProperty()
  defaultGstRate!: string;

  @ApiProperty({ type: String, nullable: true })
  defaultSacCode!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}


