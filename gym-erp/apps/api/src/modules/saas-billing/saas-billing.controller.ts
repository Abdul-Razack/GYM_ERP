import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { GymRole } from '@gym-erp/database';
import {
  AuthenticatedTenantContext,
  AuthenticatedUser,
} from '../../auth/auth-provider.interface';
import {
  CurrentTenant,
  CurrentUser,
  RequireSuperAdmin,
  Roles,
  SkipTenant,
} from '../../common/decorators/auth.decorators';
import {
  CreateSaasInvoiceDto,
  CreateSaasPaymentDto,
  PaginatedSaasInvoicesViewDto,
  QuerySaasInvoicesDto,
  SaasInvoiceViewDto,
  SaasPaymentWithInvoiceViewDto,
  UpdateSaasPaymentDto,
} from './dto/saas-billing.dto';
import { SaasBillingService } from './saas-billing.service';

@ApiTags('SaaS Billing')
@ApiSecurity('x-user-id')
@Controller('saas-billing')
export class SaasBillingController {
  constructor(private readonly saasBillingService: SaasBillingService) {}

  @Post('invoices')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'Create DRAFT SaaS platform invoice with GST or Non-GST breakdown (SUPER_ADMIN)' })
  @ApiCreatedResponse({ type: SaasInvoiceViewDto })
  createInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateSaasInvoiceDto,
  ) {
    return this.saasBillingService.createForSuperAdmin(user, dto);
  }

  @Get('admin/invoices')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'List all platform SaaS invoices across organizations/gyms (SUPER_ADMIN)' })
  @ApiOkResponse({ type: PaginatedSaasInvoicesViewDto })
  listAllForAdmin(@Query() query: QuerySaasInvoicesDto) {
    return this.saasBillingService.findAllForSuperAdmin(query);
  }

  @Get('admin/invoices/:invoiceId')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'Get SaaS invoice by ID (SUPER_ADMIN)' })
  @ApiOkResponse({ type: SaasInvoiceViewDto })
  getOneForAdmin(@Param('invoiceId') invoiceId: string) {
    return this.saasBillingService.findOneForSuperAdmin(invoiceId);
  }

  @Get('invoices')
  @ApiSecurity('x-gym-id')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'List SaaS invoices visible to active gym/org (gym_app_user + RLS)' })
  @ApiOkResponse({ type: PaginatedSaasInvoicesViewDto })
  listForTenant(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Query() query: QuerySaasInvoicesDto,
  ) {
    return this.saasBillingService.findAllForTenant(tenant, query);
  }

  @Get('invoices/:invoiceId')
  @ApiSecurity('x-gym-id')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Get SaaS invoice for active gym/org (gym_app_user + RLS)' })
  @ApiOkResponse({ type: SaasInvoiceViewDto })
  getOneForTenant(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('invoiceId') invoiceId: string,
  ) {
    return this.saasBillingService.findOneForTenant(tenant, invoiceId);
  }

  @Post('invoices/:invoiceId/issue')
  @RequireSuperAdmin()
  @SkipTenant()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Issue DRAFT SaaS invoice -> PENDING (SUPER_ADMIN)' })
  @ApiOkResponse({ type: SaasInvoiceViewDto })
  issue(@CurrentUser() user: AuthenticatedUser, @Param('invoiceId') invoiceId: string) {
    return this.saasBillingService.issueForSuperAdmin(user, invoiceId);
  }

  @Post('invoices/:invoiceId/mark-overdue')
  @RequireSuperAdmin()
  @SkipTenant()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark PENDING/PARTIALLY_PAID SaaS invoice OVERDUE (SUPER_ADMIN)' })
  @ApiOkResponse({ type: SaasInvoiceViewDto })
  markOverdue(@CurrentUser() user: AuthenticatedUser, @Param('invoiceId') invoiceId: string) {
    return this.saasBillingService.markOverdueForSuperAdmin(user, invoiceId);
  }

  @Post('invoices/:invoiceId/cancel')
  @RequireSuperAdmin()
  @SkipTenant()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel unpaid DRAFT/PENDING/OVERDUE SaaS invoice (SUPER_ADMIN)' })
  @ApiOkResponse({ type: SaasInvoiceViewDto })
  cancel(@CurrentUser() user: AuthenticatedUser, @Param('invoiceId') invoiceId: string) {
    return this.saasBillingService.cancelForSuperAdmin(user, invoiceId);
  }

  @Post('payments')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'Record payment transaction against issued SaaS invoice (SUPER_ADMIN)' })
  @ApiCreatedResponse({ type: SaasPaymentWithInvoiceViewDto })
  recordPayment(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateSaasPaymentDto) {
    return this.saasBillingService.recordPaymentForSuperAdmin(user, dto);
  }

  @Patch('payments/:paymentId')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'Update SaaS payment transaction status (SUPER_ADMIN)' })
  @ApiOkResponse({ type: SaasPaymentWithInvoiceViewDto })
  updatePayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('paymentId') paymentId: string,
    @Body() dto: UpdateSaasPaymentDto,
  ) {
    return this.saasBillingService.updatePaymentForSuperAdmin(user, paymentId, dto);
  }
}

