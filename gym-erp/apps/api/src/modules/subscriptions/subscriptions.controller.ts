import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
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
  CreateSubscriptionDto,
  CreateSubscriptionFreezeDto,
  DeleteFreezeResponseDto,
  PaginatedSubscriptionsViewDto,
  QuerySubscriptionsDto,
  SubscriptionFreezeViewDto,
  SubscriptionViewDto,
  UpdateSubscriptionDto,
  UpdateSubscriptionFreezeDto,
} from './dto/subscription.dto';
import { SubscriptionsService } from './subscriptions.service';

@ApiTags('Subscriptions')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(private readonly subscriptionsService: SubscriptionsService) {}

  @Post()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Create a member subscription using memberId + planVersionId' })
  @ApiCreatedResponse({ type: SubscriptionViewDto })
  create(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Body() dto: CreateSubscriptionDto,
  ) {
    return this.subscriptionsService.create(tenant, dto);
  }

  @Get('me')
  @ApiOperation({ summary: 'List subscriptions belonging to the caller linked member profile' })
  @ApiOkResponse({ type: [SubscriptionViewDto] })
  findMine(@CurrentTenant() tenant: AuthenticatedTenantContext) {
    return this.subscriptionsService.findMine(tenant);
  }

  @Get()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'List member subscriptions in active gym (gym_app_user + RLS)' })
  @ApiOkResponse({ type: PaginatedSubscriptionsViewDto })
  findAll(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Query() query: QuerySubscriptionsDto,
  ) {
    return this.subscriptionsService.findAll(tenant, query);
  }

  @Get(':subscriptionId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'Get subscription details and freeze windows by ID' })
  @ApiOkResponse({ type: SubscriptionViewDto })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('subscriptionId') subscriptionId: string,
  ) {
    return this.subscriptionsService.findOne(tenant, subscriptionId);
  }

  @Patch(':subscriptionId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Update subscription status, dates, or branch' })
  @ApiOkResponse({ type: SubscriptionViewDto })
  update(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('subscriptionId') subscriptionId: string,
    @Body() dto: UpdateSubscriptionDto,
  ) {
    return this.subscriptionsService.update(tenant, subscriptionId, dto);
  }

  @Post(':subscriptionId/freezes')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Create non-overlapping freeze window within maxFreezeDays budget' })
  @ApiCreatedResponse({ type: SubscriptionFreezeViewDto })
  addFreeze(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('subscriptionId') subscriptionId: string,
    @Body() dto: CreateSubscriptionFreezeDto,
  ) {
    return this.subscriptionsService.addFreeze(tenant, subscriptionId, dto);
  }

  @Get(':subscriptionId/freezes')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'List freeze windows for a subscription' })
  @ApiOkResponse({ type: [SubscriptionFreezeViewDto] })
  listFreezes(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('subscriptionId') subscriptionId: string,
  ) {
    return this.subscriptionsService.listFreezes(tenant, subscriptionId);
  }

  @Patch(':subscriptionId/freezes/:freezeId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Update a freeze window and adjust subscription endDate' })
  @ApiOkResponse({ type: SubscriptionFreezeViewDto })
  updateFreeze(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('subscriptionId') subscriptionId: string,
    @Param('freezeId') freezeId: string,
    @Body() dto: UpdateSubscriptionFreezeDto,
  ) {
    return this.subscriptionsService.updateFreeze(tenant, subscriptionId, freezeId, dto);
  }

  @Delete(':subscriptionId/freezes/:freezeId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Delete a freeze window from a subscription' })
  @ApiOkResponse({ type: DeleteFreezeResponseDto })
  removeFreeze(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('subscriptionId') subscriptionId: string,
    @Param('freezeId') freezeId: string,
  ) {
    return this.subscriptionsService.removeFreeze(tenant, subscriptionId, freezeId);
  }
}

