// packages/shared/src/types.ts
// TypeScript DTOs & Interfaces matching the GymERP V2.3 Fully Normalized 3NF/BCNF Architecture

import {
  PlatformRole,
  GymRole,
  UserStatus,
  OrganizationStatus,
  GymStatus,
  BranchStatus,
  MemberStatus,
  TrainerStatus,
  SubscriptionStatus,
  AssignmentStatus,
  InvoiceStatus,
  MemberInvoiceStatus,
  PaymentStatus,
  MemberPaymentStatus,
  AttendanceMethod,
  ProviderType,
  ConnectionStatus,
  Gender,
  Currency,
} from './enums.js';

// ==========================================
// TENANT HIERARCHY
// ==========================================

export interface OrganizationDto {
  id: string;
  name: string;
  slug: string;
  email: string;
  phone?: string | null;
  address?: string | null;
  logoUrl?: string | null;
  status: OrganizationStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface GymDto {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description?: string | null;
  logoUrl?: string | null;
  currency: Currency | string;
  timezone: string;
  status: GymStatus;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface BranchDto {
  id: string;
  gymId: string;
  name: string;
  slug?: string | null;
  address?: string | null;
  phone?: string | null;
  status: BranchStatus;
  createdAt: Date;
  updatedAt: Date;
}

// ==========================================
// AUTH & ACCESS CONTROL
// ==========================================

export interface UserDto {
  id: string;
  organizationId?: string | null;
  email: string;
  name: string;
  avatarUrl?: string | null;
  platformRole: PlatformRole;
  status: UserStatus;
  disabledAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserGymAccessDto {
  id: string;
  userId: string;
  gymId: string;
  branchId?: string | null;
  role: GymRole;
  createdAt: Date;
  updatedAt: Date;
}

// ==========================================
// MEMBER & SUBSCRIPTION DOMAIN (3NF/BCNF)
// ==========================================

export interface MemberDto {
  id: string;
  gymId: string;
  branchId?: string | null;
  userId?: string | null;
  memberCode: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  dateOfBirth?: Date | null;
  gender?: Gender | null;
  address?: string | null;
  photoUrl?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  status: MemberStatus;
  joinedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface MembershipPlanDto {
  id: string;
  gymId: string;
  code: string;
  name: string;
  description?: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface MembershipPlanVersionDto {
  id: string;
  planId: string;
  version: number;
  name: string;
  durationDays: number;
  price: string | number; // Decimal in DB
  currency: Currency | string;
  maxFreezeDays: number;
  effectiveFrom: Date;
  effectiveTo?: Date | null;
  isActive: boolean;
  createdAt: Date;
}

export interface MemberSubscriptionDto {
  id: string;
  memberId: string;
  planVersionId: string;
  branchId?: string | null;
  startDate: Date;
  endDate: Date;
  status: SubscriptionStatus;
  notes?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SubscriptionFreezeDto {
  id: string;
  subscriptionId: string;
  startDate: Date;
  endDate: Date;
  reason?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// ==========================================
// TRAINER DOMAIN (3NF/BCNF)
// ==========================================

export interface TrainerDto {
  id: string;
  gymId: string;
  userId?: string | null;
  trainerCode: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  dateOfBirth?: Date | null;
  gender?: Gender | null;
  photoUrl?: string | null;
  bio?: string | null;
  status: TrainerStatus;
  hiredAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface TrainerCertificationDto {
  id: string;
  trainerId: string;
  certificationName: string;
  issuingOrganization?: string | null;
  issuedAt?: Date | null;
  expiresAt?: Date | null;
  createdAt: Date;
}

export interface SpecialtyDto {
  id: string;
  name: string;
  createdAt: Date;
}

export interface TrainerSpecialtyDto {
  id: string;
  trainerId: string;
  specialtyId: string;
}

export interface TrainerAssignmentDto {
  id: string;
  trainerId: string;
  memberId: string;
  startDate: Date;
  endDate?: Date | null;
  status: AssignmentStatus;
  notes?: string | null;
  assignedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

// ==========================================
// ATTENDANCE & HARDWARE (HAL)
// ==========================================

export interface AttendanceRecordDto {
  id: string;
  gymId: string;
  branchId: string;
  memberId: string;
  deviceId?: string | null;
  method: AttendanceMethod;
  checkInTime: Date;
  checkOutTime?: Date | null;
  durationMinutes?: number | null; // PostgreSQL STORED generated column
  notes?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AttendanceDeviceDto {
  id: string;
  branchId: string;
  name: string;
  deviceType: string;
  identifier: string;
  apiEndpoint?: string | null;
  webhookPath?: string | null;
  webhookSecret: string;
  isActive: boolean;
  lastSeenAt?: Date | null;
  metadata?: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

// ==========================================
// INFRASTRUCTURE CONNECTIONS
// ==========================================

export interface ProviderConnectionDto {
  id: string;
  gymId: string;
  branchId?: string | null;
  providerType: ProviderType;
  status: ConnectionStatus;
  encryptedConfig: string;
  projectRef?: string | null;
  lastTestedAt?: Date | null;
  lastErrorAt?: Date | null;
  lastErrorMessage?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// ==========================================
// SAAS PLATFORM BILLING (Gym → SaaS Owner)
// ==========================================

export interface InvoiceDto {
  id: string;
  organizationId: string;
  gymId?: string | null;
  invoiceNumber: string;
  billingPeriodStart: Date;
  billingPeriodEnd: Date;
  baseSubscription: string | number;
  neonUsageCost: string | number;
  sanityUsageCost: string | number;
  maintenanceCost: string | number;
  markupRate: string | number;
  totalAmount: string | number;
  currency: Currency | string;
  status: InvoiceStatus;
  dueDate: Date;
  issuedAt?: Date | null;
  paidAt?: Date | null;
  notes?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentTransactionDto {
  id: string;
  invoiceId: string;
  amount: string | number;
  currency: Currency | string;
  gateway: string;
  gatewayRef?: string | null;
  status: PaymentStatus;
  failureReason?: string | null;
  paidAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

// ==========================================
// GYM-MEMBER BILLING (Member → Gym)
// ==========================================

export interface MemberInvoiceDto {
  id: string;
  gymId: string;
  memberId: string;
  subscriptionId?: string | null;
  invoiceNumber: string;
  subtotal: string | number;
  taxAmount: string | number;
  discountAmount: string | number;
  totalAmount: string | number;
  currency: Currency | string;
  dueDate: Date;
  status: MemberInvoiceStatus;
  issuedAt: Date;
  paidAt?: Date | null;
  notes?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MemberPaymentDto {
  id: string;
  memberInvoiceId: string;
  amount: string | number;
  refundedAmount: string | number;
  gateway: string;
  gatewayRef?: string | null;
  status: MemberPaymentStatus;
  failureReason?: string | null;
  paidAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MemberInvoiceSequenceDto {
  gymId: string;
  currentYear: number;
  lastNumber: number;
  updatedAt: Date;
}

// ==========================================
// AUDIT
// ==========================================

export interface AuditLogDto {
  id: string;
  organizationId?: string | null;
  gymId?: string | null;
  userId?: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  details?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: Date;
}
