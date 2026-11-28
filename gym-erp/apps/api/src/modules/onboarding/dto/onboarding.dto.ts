import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class OnboardingBaseDto {
  @ApiProperty()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Gym name is required.' })
  @MaxLength(120)
  gymName!: string;

  @ApiPropertyOptional({ description: 'Defaults to Google profile name when omitted' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Owner name cannot be blank.' })
  @MaxLength(120)
  ownerName?: string;

  @ApiProperty({ example: '+919876543210' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Phone number is required.' })
  @Matches(/^[+\d\s()-]{7,20}$/, {
    message: 'Enter a valid phone number (7 to 20 digits or symbols).',
  })
  phone!: string;

  @ApiProperty()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Address is required.' })
  @MaxLength(300)
  address!: string;

  @ApiProperty()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'City is required.' })
  @MaxLength(120)
  city!: string;

  @ApiPropertyOptional({ default: 'Asia/Kolkata' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  timezone?: string;

  @ApiPropertyOptional({ default: 'INR' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter uppercase ISO code (e.g. INR).' })
  currency?: string;

  @ApiPropertyOptional({ default: 'Main branch' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Branch name cannot be blank.' })
  @MaxLength(120)
  firstBranchName?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(300)
  firstBranchAddress?: string | null;
}

export class RegisterOnboardingDto extends OnboardingBaseDto {
  @ApiProperty({ description: 'Google OIDC id_token issued during Google sign-in' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  id_token!: string;
}

export class DevRegisterOnboardingDto extends OnboardingBaseDto {
  @ApiProperty({ description: 'Verified test owner email for local dev-mode onboarding only' })
  @Transform(trimString)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email!: string;
}

export class RegisterOnboardingResponseDto {
  @ApiProperty()
  userId!: string;
}

export class OnboardingChecklistDto {
  @ApiProperty()
  hasMember!: boolean;

  @ApiProperty()
  hasPlan!: boolean;

  @ApiProperty()
  hasStaff!: boolean;

  @ApiProperty()
  hasCheckIn!: boolean;
}

export class OnboardingStatusResponseDto {
  @ApiProperty()
  hasOwnerGym!: boolean;

  @ApiProperty({ type: String, nullable: true })
  gymId!: string | null;

  @ApiProperty({ type: OnboardingChecklistDto })
  checklist!: OnboardingChecklistDto;
}

