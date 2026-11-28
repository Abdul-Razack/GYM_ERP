import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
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
import {
  CancelMemberInvoiceDto,
  CreateMemberInvoiceDto,
  MemberInvoiceSummaryViewDto,
  MemberInvoiceViewDto,
  PaginatedMemberInvoicesViewDto,
  QueryMemberInvoicesDto,
  QueryMemberInvoiceSummaryDto,
  UpdateMemberInvoiceDto,
} from './dto/member-invoice.dto';
import { MemberInvoicesService } from './member-invoices.service';

@ApiTags('Member Invoices')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('member-invoices')
export class MemberInvoicesController {
  constructor(private readonly memberInvoicesService: MemberInvoicesService) {}

  @Post()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Create a GST or Non-GST member invoice with atomic sequential number' })
  @ApiCreatedResponse({ type: MemberInvoiceViewDto })
  create(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Body() dto: CreateMemberInvoiceDto,
  ) {
    return this.memberInvoicesService.create(tenant, dto);
  }

  @Get('me')
  @ApiOperation({ summary: 'List member invoices belonging to caller linked member profile' })
  @ApiOkResponse({ type: [MemberInvoiceViewDto] })
  findMine(@CurrentTenant() tenant: AuthenticatedTenantContext) {
    return this.memberInvoicesService.findMine(tenant);
  }

  @Get('summary')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Get monthly billing & outstanding summary for active gym (optional branch)' })
  @ApiOkResponse({ type: MemberInvoiceSummaryViewDto })
  getSummary(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Query() query: QueryMemberInvoiceSummaryDto,
  ) {
    return this.memberInvoicesService.getSummary(tenant, query);
  }

  @Get()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'List member invoices in active gym (gym_app_user + RLS)' })
  @ApiOkResponse({ type: PaginatedMemberInvoicesViewDto })
  findAll(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Query() query: QueryMemberInvoicesDto,
  ) {
    return this.memberInvoicesService.findAll(tenant, query);
  }

  @Get(':invoiceId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Get member invoice and payment history by ID' })
  @ApiOkResponse({ type: MemberInvoiceViewDto })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('invoiceId') invoiceId: string,
  ) {
    return this.memberInvoicesService.findOne(tenant, invoiceId);
  }

  @Patch(':invoiceId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Update editable amounts/GST mode/notes on non-PAID/CANCELLED invoice' })
  @ApiOkResponse({ type: MemberInvoiceViewDto })
  update(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('invoiceId') invoiceId: string,
    @Body() dto: UpdateMemberInvoiceDto,
  ) {
    return this.memberInvoicesService.update(tenant, invoiceId, dto);
  }

  @Post(':invoiceId/mark-overdue')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Transition PENDING invoice to OVERDUE via SECURITY DEFINER RPC' })
  @ApiOkResponse({ type: MemberInvoiceViewDto })
  markOverdue(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('invoiceId') invoiceId: string,
  ) {
    return this.memberInvoicesService.markOverdue(tenant, invoiceId);
  }

  @Post(':invoiceId/cancel')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel PENDING or OVERDUE invoice via fn_cancel_member_invoice (OWNER/MANAGER only)',
  })
  @ApiOkResponse({ type: MemberInvoiceViewDto })
  cancel(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('invoiceId') invoiceId: string,
    @Body() dto: CancelMemberInvoiceDto,
  ) {
    return this.memberInvoicesService.cancel(tenant, invoiceId, dto);
  }
}

