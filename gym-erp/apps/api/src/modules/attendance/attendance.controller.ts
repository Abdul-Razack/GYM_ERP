import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { GymRole } from '@gym-erp/database';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { CurrentTenant, Roles } from '../../common/decorators/auth.decorators';
import { AttendanceService } from './attendance.service';
import {
  AttendanceRecordViewDto,
  AttendanceSummaryViewDto,
  CheckInDto,
  CheckOutDto,
  PaginatedAttendanceViewDto,
  QueryAttendanceDto,
  QueryAttendanceSummaryDto,
  UpdateAttendanceNotesDto,
} from './dto/attendance.dto';

@ApiTags('Attendance')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Post('check-in')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'Check in member at branch (enforces composite FKs + single open check-in)' })
  @ApiCreatedResponse({ type: AttendanceRecordViewDto })
  checkIn(@CurrentTenant() tenant: AuthenticatedTenantContext, @Body() dto: CheckInDto) {
    return this.attendanceService.checkIn(tenant, dto);
  }

  @Post('check-out')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'Check out member from active open check-in (computes durationMinutes)' })
  @ApiCreatedResponse({ type: AttendanceRecordViewDto })
  checkOut(@CurrentTenant() tenant: AuthenticatedTenantContext, @Body() dto: CheckOutDto) {
    return this.attendanceService.checkOut(tenant, dto);
  }

  @Get('me')
  @ApiOperation({ summary: 'List caller own attendance records in active gym' })
  @ApiOkResponse({ type: [AttendanceRecordViewDto] })
  findMine(@CurrentTenant() tenant: AuthenticatedTenantContext) {
    return this.attendanceService.findMine(tenant);
  }

  @Get('today-summary')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'Get today check-in totals, currently inside count, and average stay (Asia/Kolkata day)' })
  @ApiOkResponse({ type: AttendanceSummaryViewDto })
  getTodaySummary(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Query() query: QueryAttendanceSummaryDto,
  ) {
    return this.attendanceService.getTodaySummary(tenant, query);
  }

  @Get()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'List attendance records in active gym (gym_app_user + RLS)' })
  @ApiOkResponse({ type: PaginatedAttendanceViewDto })
  findAll(@CurrentTenant() tenant: AuthenticatedTenantContext, @Query() query: QueryAttendanceDto) {
    return this.attendanceService.findAll(tenant, query);
  }

  @Get(':recordId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'Get attendance record by ID in active gym' })
  @ApiOkResponse({ type: AttendanceRecordViewDto })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('recordId') recordId: string,
  ) {
    return this.attendanceService.findOne(tenant, recordId);
  }

  @Patch(':recordId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Update notes on an attendance record' })
  @ApiOkResponse({ type: AttendanceRecordViewDto })
  updateNotes(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('recordId') recordId: string,
    @Body() dto: UpdateAttendanceNotesDto,
  ) {
    return this.attendanceService.updateNotes(tenant, recordId, dto);
  }
}

