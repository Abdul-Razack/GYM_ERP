import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ConnectionStatus, ProviderType } from '@gym-erp/database';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class ConnectProviderDto {
  @ApiProperty({ enum: ProviderType })
  @IsEnum(ProviderType)
  providerType!: ProviderType;

  @ApiPropertyOptional({ nullable: true, description: 'Omit or null for gym-level connection' })
  @IsOptional()
  @IsString()
  branchId?: string | null;

  @ApiProperty({
    description: 'Vendor API key / personal access token only (never a DB connection string)',
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(10)
  @MaxLength(512)
  @Matches(/^(?!postgres(?:ql)?:\/\/)(?!https?:\/\/)/i, {
    message: 'apiKey must be a vendor API token, never a connection string or URL.',
  })
  apiKey!: string;

  @ApiPropertyOptional({ nullable: true, example: 'calm-pond-123456' })
  @IsOptional()
  @Matches(/^[a-zA-Z0-9_-]{3,64}$/, {
    message: 'projectRef must be 3-64 alphanumeric, dash, or underscore characters.',
  })
  projectRef?: string | null;

  @ApiPropertyOptional({ description: 'Optional Sanity dataset name' })
  @IsOptional()
  @Matches(/^[a-z0-9_-]{1,64}$/, {
    message: 'dataset must be lowercase alphanumeric, dash, or underscore.',
  })
  dataset?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  verifyImmediately?: boolean;
}

export class UpdateProviderDto {
  @ApiPropertyOptional({
    description: 'New vendor API key / token to rotate encrypted secret',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MinLength(10)
  @MaxLength(512)
  @Matches(/^(?!postgres(?:ql)?:\/\/)(?!https?:\/\/)/i, {
    message: 'apiKey must be a vendor API token, never a connection string or URL.',
  })
  apiKey?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Matches(/^[a-zA-Z0-9_-]{3,64}$/, {
    message: 'projectRef must be 3-64 alphanumeric, dash, or underscore characters.',
  })
  projectRef?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^[a-z0-9_-]{1,64}$/, {
    message: 'dataset must be lowercase alphanumeric, dash, or underscore.',
  })
  dataset?: string;
}

export class QueryProvidersDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  branchId?: string;

  @ApiPropertyOptional({ enum: ProviderType })
  @IsOptional()
  @IsEnum(ProviderType)
  providerType?: ProviderType;

  @ApiPropertyOptional({ enum: ConnectionStatus })
  @IsOptional()
  @IsEnum(ConnectionStatus)
  status?: ConnectionStatus;
}

export class QueryAdminProvidersDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  gymId?: string;

  @ApiPropertyOptional({ enum: ProviderType })
  @IsOptional()
  @IsEnum(ProviderType)
  providerType?: ProviderType;

  @ApiPropertyOptional({ enum: ConnectionStatus })
  @IsOptional()
  @IsEnum(ConnectionStatus)
  status?: ConnectionStatus;
}

export class AdminProviderConnectionViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  gymId!: string;

  @ApiProperty()
  gymName!: string;

  @ApiProperty()
  gymSlug!: string;

  @ApiProperty({ type: String, nullable: true })
  branchId!: string | null;

  @ApiProperty({ enum: ProviderType })
  providerType!: ProviderType;

  @ApiProperty({ enum: ConnectionStatus })
  status!: ConnectionStatus;

  @ApiProperty({ type: String, nullable: true })
  projectRef!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastTestedAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastErrorAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lastErrorMessage!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty()
  hasEncryptedConfig!: boolean;
}

export class PaginatedAdminProvidersViewDto {
  @ApiProperty({ type: [AdminProviderConnectionViewDto] })
  items!: AdminProviderConnectionViewDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  offset!: number;
}

export class AdminContentCheckResultDto {
  @ApiProperty()
  connectionId!: string;

  @ApiProperty({ enum: ['WORKING', 'NOT_WORKING'] })
  status!: 'WORKING' | 'NOT_WORKING';

  @ApiProperty({ type: String, nullable: true })
  message!: string | null;

  @ApiProperty({ format: 'date-time' })
  checkedAt!: string;
}

