import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { GymRole } from '@gym-erp/database';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { CurrentTenant, Roles } from '../../common/decorators/auth.decorators';
import { CreateDeviceDto, QueryDevicesDto, UpdateDeviceDto } from './dto/device.dto';
import { DevicesService } from './devices.service';

@ApiTags('Devices')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('devices')
export class DevicesController {
  constructor(private readonly devicesService: DevicesService) {}

  @Post()
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Register biometric/attendance device (returns webhookSecret once)' })
  create(@CurrentTenant() tenant: AuthenticatedTenantContext, @Body() dto: CreateDeviceDto) {
    return this.devicesService.create(tenant, dto);
  }

  @Get()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'List registered attendance devices without exposing secrets' })
  findAll(@CurrentTenant() tenant: AuthenticatedTenantContext, @Query() query: QueryDevicesDto) {
    return this.devicesService.findAll(tenant, query);
  }

  @Get(':deviceId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Get single attendance device without exposing secret' })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('deviceId') deviceId: string,
  ) {
    return this.devicesService.findOne(tenant, deviceId);
  }

  @Patch(':deviceId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Update device configuration or active status' })
  update(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('deviceId') deviceId: string,
    @Body() dto: UpdateDeviceDto,
  ) {
    return this.devicesService.update(tenant, deviceId, dto);
  }

  @Post(':deviceId/rotate-secret')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Rotate device webhookSecret (returns new secret once)' })
  rotateSecret(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('deviceId') deviceId: string,
  ) {
    return this.devicesService.rotateSecret(tenant, deviceId);
  }

  @Delete(':deviceId')
  @Roles(GymRole.OWNER)
  @ApiOperation({ summary: 'Delete device (attendance history keeps records with SET NULL)' })
  remove(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('deviceId') deviceId: string,
  ) {
    return this.devicesService.remove(tenant, deviceId);
  }
}

