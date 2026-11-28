import { ApiProperty } from '@nestjs/swagger';
import { ConnectionStatus, GymStatus, InvoiceStatus, ProviderType } from '@gym-erp/database';

export class PlatformGymsByStatusDto {
  @ApiProperty()
  TRIAL!: number;

  @ApiProperty()
  ACTIVE!: number;

  @ApiProperty()
  SUSPENDED!: number;

  @ApiProperty()
  CANCELLED!: number;
}

export class PlatformSaasBillingOverviewDto {
  @ApiProperty()
  currency!: string;

  @ApiProperty()
  billedThisMonth!: string;

  @ApiProperty()
  collectedThisMonth!: string;

  @ApiProperty()
  outstanding!: string;

  @ApiProperty()
  overdueCount!: number;

  @ApiProperty()
  overdueAmount!: string;
}

export class PlatformAttentionGymDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  organizationName!: string;

  @ApiProperty({ enum: GymStatus })
  status!: GymStatus;
}

export class PlatformAttentionInvoiceDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  invoiceNumber!: string;

  @ApiProperty()
  organizationName!: string;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  balanceDue!: string;

  @ApiProperty({ enum: InvoiceStatus })
  status!: InvoiceStatus;

  @ApiProperty({ format: 'date-time' })
  dueDate!: string;
}

export class PlatformAttentionProviderDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  gymId!: string;

  @ApiProperty()
  gymName!: string;

  @ApiProperty({ enum: ProviderType })
  providerType!: ProviderType;

  @ApiProperty({ enum: ConnectionStatus })
  status!: ConnectionStatus;

  @ApiProperty({ type: String, nullable: true })
  lastErrorMessage!: string | null;
}

export class PlatformOverviewAttentionDto {
  @ApiProperty({ type: [PlatformAttentionGymDto] })
  suspendedGyms!: PlatformAttentionGymDto[];

  @ApiProperty({ type: [PlatformAttentionInvoiceDto] })
  overdueInvoices!: PlatformAttentionInvoiceDto[];

  @ApiProperty({ type: [PlatformAttentionProviderDto] })
  errorProviders!: PlatformAttentionProviderDto[];
}

export class PlatformOverviewDto {
  @ApiProperty()
  totalOrganizations!: number;

  @ApiProperty()
  activeOrganizations!: number;

  @ApiProperty()
  suspendedOrganizations!: number;

  @ApiProperty()
  totalGyms!: number;

  @ApiProperty({ type: PlatformGymsByStatusDto })
  gymsByStatus!: PlatformGymsByStatusDto;

  @ApiProperty()
  totalBranches!: number;

  @ApiProperty()
  totalMembers!: number;

  @ApiProperty()
  checkInsToday!: number;

  @ApiProperty({ type: PlatformSaasBillingOverviewDto })
  saasBilling!: PlatformSaasBillingOverviewDto;

  @ApiProperty({ type: PlatformOverviewAttentionDto })
  attention!: PlatformOverviewAttentionDto;
}

