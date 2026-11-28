import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { GymRole } from '@gym-erp/database';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { CurrentTenant, Roles } from '../../common/decorators/auth.decorators';
import { MemberPaymentViewDto } from '../member-invoices/dto/member-invoice.dto';
import {
  CreateMemberPaymentDto,
  MemberPaymentWithInvoiceViewDto,
  PaginatedMemberPaymentsViewDto,
  QueryMemberPaymentsDto,
  RefundMemberPaymentDto,
  UpdateMemberPaymentDto,
} from './dto/member-payment.dto';
import { MemberPaymentsService } from './member-payments.service';

@ApiTags('Member Payments')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('member-payments')
export class MemberPaymentsController {
  constructor(private readonly memberPaymentsService: MemberPaymentsService) {}

  @Post()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({
    summary: 'Record member payment (PostgreSQL lock & trigger atomically reconcile invoice status)',
  })
  @ApiCreatedResponse({ type: MemberPaymentWithInvoiceViewDto })
  create(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Body() dto: CreateMemberPaymentDto,
  ) {
    return this.memberPaymentsService.create(tenant, dto);
  }

  @Get('me')
  @ApiOperation({ summary: 'List member payments belonging to caller linked member profile' })
  @ApiOkResponse({ type: [MemberPaymentViewDto] })
  findMine(@CurrentTenant() tenant: AuthenticatedTenantContext) {
    return this.memberPaymentsService.findMine(tenant);
  }

  @Get()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'List member payments in active gym (gym_app_user + RLS)' })
  @ApiOkResponse({ type: PaginatedMemberPaymentsViewDto })
  findAll(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Query() query: QueryMemberPaymentsDto,
  ) {
    return this.memberPaymentsService.findAll(tenant, query);
  }

  @Get(':paymentId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Get member payment by ID in active gym' })
  @ApiOkResponse({ type: MemberPaymentViewDto })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('paymentId') paymentId: string,
  ) {
    return this.memberPaymentsService.findOne(tenant, paymentId);
  }

  @Patch(':paymentId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Resolve PENDING member payment to SUCCESS or FAILED' })
  @ApiOkResponse({ type: MemberPaymentWithInvoiceViewDto })
  updateStatus(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('paymentId') paymentId: string,
    @Body() dto: UpdateMemberPaymentDto,
  ) {
    return this.memberPaymentsService.updateStatus(tenant, paymentId, dto);
  }

  @Post(':paymentId/refund')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Process partial or full refund (reconciles invoice PAID -> PARTIALLY_PAID/PENDING)' })
  @ApiOkResponse({ type: MemberPaymentWithInvoiceViewDto })
  refund(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('paymentId') paymentId: string,
    @Body() dto: RefundMemberPaymentDto,
  ) {
    return this.memberPaymentsService.refund(tenant, paymentId, dto);
  }
}

