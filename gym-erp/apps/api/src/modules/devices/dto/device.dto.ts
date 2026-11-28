import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class CreateDeviceDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  branchId!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  deviceType!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  identifier!: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_tld: false })
  apiEndpoint?: string | null;

  @ApiPropertyOptional({
    description: 'Unique URL-safe webhook path slug; auto-generated if omitted',
    example: 'alpha-main-gate-01',
  })
  @IsOptional()
  @Matches(/^[a-zA-Z0-9_-]{4,64}$/, {
    message: 'webhookPath must be 4-64 alphanumeric, dash, or underscore characters.',
  })
  webhookPath?: string;

  @ApiPropertyOptional({
    description: 'HMAC signing secret (min 16 chars); auto-generated securely if omitted',
  })
  @IsOptional()
  @IsString()
  @MinLength(16)
  webhookSecret?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown> | null;
}

export class UpdateDeviceDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  deviceType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  identifier?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_tld: false })
  apiEndpoint?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^[a-zA-Z0-9_-]{4,64}$/, {
    message: 'webhookPath must be 4-64 alphanumeric, dash, or underscore characters.',
  })
  webhookPath?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown> | null;
}

export class QueryDevicesDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  isActive?: boolean;
}
