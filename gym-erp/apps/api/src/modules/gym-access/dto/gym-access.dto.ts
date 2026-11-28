import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { GymRole, UserStatus } from '@gym-erp/database';
import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class GrantGymAccessDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  userId!: string;

  @ApiPropertyOptional({ nullable: true, description: 'Omit or null for gym-wide access' })
  @IsOptional()
  @IsString()
  branchId?: string | null;

  @ApiProperty({ enum: GymRole })
  @IsEnum(GymRole)
  role!: GymRole;
}

export class UpdateGymAccessDto {
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  branchId?: string | null;

  @ApiPropertyOptional({ enum: GymRole })
  @IsOptional()
  @IsEnum(GymRole)
  role?: GymRole;
}

export class GymAccessViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  userId!: string;

  @ApiProperty()
  gymId!: string;

  @ApiProperty({ type: String, nullable: true })
  branchId!: string | null;

  @ApiProperty({ enum: GymRole })
  role!: GymRole;

  @ApiProperty()
  userName!: string;

  @ApiProperty()
  userEmail!: string;

  @ApiProperty({ enum: UserStatus })
  userStatus!: UserStatus;

  @ApiProperty({ type: String, nullable: true })
  branchName!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class RevokeGymAccessResponseDto {
  @ApiProperty()
  deleted!: boolean;

  @ApiProperty()
  id!: string;
}

