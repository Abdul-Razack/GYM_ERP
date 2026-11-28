import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AttendanceMethod } from '@gym-erp/database';
import { IsDateString, IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export enum WebhookAttendanceAction {
  CHECK_IN = 'CHECK_IN',
  CHECK_OUT = 'CHECK_OUT',
}

export class AttendanceWebhookDto {
  @ApiProperty({ enum: WebhookAttendanceAction, example: WebhookAttendanceAction.CHECK_IN })
  @IsEnum(WebhookAttendanceAction)
  action!: WebhookAttendanceAction;

  @ApiProperty({ description: 'Gym member ID (pass-by-ID strictly enforced)' })
  @IsString()
  @IsNotEmpty()
  memberId!: string;

  @ApiPropertyOptional({ enum: AttendanceMethod, default: AttendanceMethod.BIOMETRIC })
  @IsOptional()
  @IsEnum(AttendanceMethod)
  method?: AttendanceMethod;

  @ApiPropertyOptional({ description: 'ISO event timestamp recorded on the device' })
  @IsOptional()
  @IsDateString()
  timestamp?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  notes?: string | null;
}

