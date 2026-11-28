import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AssignmentStatus, Gender, TrainerStatus } from '@gym-erp/database';
import {
  IsDateString,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class CreateSpecialtyDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  name!: string;
}

export class CreateTrainerDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  userId?: string | null;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  trainerCode!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  firstName!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  lastName!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsEmail()
  email?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  phone?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDateString()
  dateOfBirth?: string | null;

  @ApiPropertyOptional({ enum: Gender, nullable: true })
  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  photoUrl?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  bio?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  hiredAt?: string;
}

export class UpdateTrainerDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  userId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  firstName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  lastName?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsEmail()
  email?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  phone?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDateString()
  dateOfBirth?: string | null;

  @ApiPropertyOptional({ enum: Gender, nullable: true })
  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  photoUrl?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  bio?: string | null;

  @ApiPropertyOptional({ enum: TrainerStatus })
  @IsOptional()
  @IsEnum(TrainerStatus)
  status?: TrainerStatus;
}

export class QueryTrainersDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: TrainerStatus })
  @IsOptional()
  @IsEnum(TrainerStatus)
  status?: TrainerStatus;

  @ApiPropertyOptional({ description: 'Filter by global specialty ID' })
  @IsOptional()
  @IsString()
  specialtyId?: string;

  @ApiPropertyOptional({ description: 'Search by trainer name, code, or phone' })
  @IsOptional()
  @IsString()
  search?: string;
}

export class AddTrainerCertificationDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  certificationName!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  issuingOrganization?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDateString()
  issuedAt?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;
}

export class UpdateTrainerCertificationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  certificationName?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  issuingOrganization?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDateString()
  issuedAt?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;
}

export class AddTrainerSpecialtyDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  specialtyId!: string;
}

export class CreateTrainerAssignmentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  trainerId!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  memberId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDateString()
  endDate?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  notes?: string | null;
}

export class UpdateTrainerAssignmentDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDateString()
  endDate?: string | null;

  @ApiPropertyOptional({ enum: AssignmentStatus })
  @IsOptional()
  @IsEnum(AssignmentStatus)
  status?: AssignmentStatus;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  notes?: string | null;
}

export class QueryTrainerAssignmentsDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  trainerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  memberId?: string;

  @ApiPropertyOptional({ enum: AssignmentStatus })
  @IsOptional()
  @IsEnum(AssignmentStatus)
  status?: AssignmentStatus;

  @ApiPropertyOptional({ description: 'Search by member name, phone, or code' })
  @IsOptional()
  @IsString()
  search?: string;
}

export class SpecialtyViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class TrainerCertificationViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  trainerId!: string;

  @ApiProperty()
  certificationName!: string;

  @ApiProperty({ type: String, nullable: true })
  issuingOrganization!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  issuedAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  expiresAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class TrainerSpecialtyViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  trainerId!: string;

  @ApiProperty()
  specialtyId!: string;

  @ApiPropertyOptional({ type: SpecialtyViewDto })
  specialty?: SpecialtyViewDto;
}

export class TrainerListItemViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  gymId!: string;

  @ApiProperty({ type: String, nullable: true })
  userId!: string | null;

  @ApiProperty()
  trainerCode!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty()
  lastName!: string;

  @ApiProperty({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  dateOfBirth!: string | null;

  @ApiProperty({ enum: Gender, nullable: true })
  gender!: Gender | null;

  @ApiProperty({ type: String, nullable: true })
  photoUrl!: string | null;

  @ApiProperty({ type: String, nullable: true })
  bio!: string | null;

  @ApiProperty({ enum: TrainerStatus })
  status!: TrainerStatus;

  @ApiProperty({ format: 'date-time' })
  hiredAt!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty()
  activeAssignmentCount!: number;

  @ApiProperty({ type: [String] })
  specialties!: string[];

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  nextCertExpiry!: string | null;
}

export class PaginatedTrainersViewDto {
  @ApiProperty({ type: [TrainerListItemViewDto] })
  items!: TrainerListItemViewDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  offset!: number;
}

export class TrainerDetailViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  gymId!: string;

  @ApiProperty({ type: String, nullable: true })
  userId!: string | null;

  @ApiProperty()
  trainerCode!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty()
  lastName!: string;

  @ApiProperty({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  dateOfBirth!: string | null;

  @ApiProperty({ enum: Gender, nullable: true })
  gender!: Gender | null;

  @ApiProperty({ type: String, nullable: true })
  photoUrl!: string | null;

  @ApiProperty({ type: String, nullable: true })
  bio!: string | null;

  @ApiProperty({ enum: TrainerStatus })
  status!: TrainerStatus;

  @ApiProperty({ format: 'date-time' })
  hiredAt!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty()
  activeAssignmentCount!: number;

  @ApiProperty({ type: [TrainerCertificationViewDto] })
  certifications!: TrainerCertificationViewDto[];

  @ApiProperty({ type: [TrainerSpecialtyViewDto] })
  specialties!: TrainerSpecialtyViewDto[];
}

export class TrainerAssignmentViewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  trainerId!: string;

  @ApiProperty()
  trainerFirstName!: string;

  @ApiProperty()
  trainerLastName!: string;

  @ApiProperty()
  trainerCode!: string;

  @ApiProperty()
  memberId!: string;

  @ApiProperty()
  memberFirstName!: string;

  @ApiProperty()
  memberLastName!: string;

  @ApiProperty()
  memberCode!: string;

  @ApiProperty({ format: 'date-time' })
  startDate!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  endDate!: string | null;

  @ApiProperty({ enum: AssignmentStatus })
  status!: AssignmentStatus;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ format: 'date-time' })
  assignedAt!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class PaginatedTrainerAssignmentsViewDto {
  @ApiProperty({ type: [TrainerAssignmentViewDto] })
  items!: TrainerAssignmentViewDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  offset!: number;
}

export class DeleteTrainerResponseDto {
  @ApiProperty()
  deleted!: boolean;

  @ApiProperty()
  id!: string;
}
