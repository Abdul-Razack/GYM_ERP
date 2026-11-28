import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AssignmentStatus,
  Gender,
  GymRole,
  MemberStatus,
  Prisma,
  TenantTransactionClient,
  TrainerStatus,
} from '@gym-erp/database';
import {
  AuthenticatedTenantContext,
  AuthenticatedUser,
} from '../../auth/auth-provider.interface';
import { assertGymWideRole, PaginatedResult } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import {
  AddTrainerCertificationDto,
  AddTrainerSpecialtyDto,
  CreateSpecialtyDto,
  CreateTrainerAssignmentDto,
  CreateTrainerDto,
  QueryTrainerAssignmentsDto,
  QueryTrainersDto,
  UpdateTrainerAssignmentDto,
  UpdateTrainerCertificationDto,
  UpdateTrainerDto,
} from './dto/trainer.dto';

export interface SpecialtyView {
  id: string;
  name: string;
  createdAt: Date;
}

export interface TrainerCertificationView {
  id: string;
  trainerId: string;
  certificationName: string;
  issuingOrganization: string | null;
  issuedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface TrainerSpecialtyView {
  id: string;
  trainerId: string;
  specialtyId: string;
  specialty?: SpecialtyView;
}

export interface TrainerListItemView {
  id: string;
  gymId: string;
  userId: string | null;
  trainerCode: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  dateOfBirth: Date | null;
  gender: Gender | null;
  photoUrl: string | null;
  bio: string | null;
  status: TrainerStatus;
  hiredAt: Date;
  createdAt: Date;
  updatedAt: Date;
  activeAssignmentCount: number;
  specialties: string[];
  nextCertExpiry: Date | null;
}

export interface TrainerDetailView {
  id: string;
  gymId: string;
  userId: string | null;
  trainerCode: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  dateOfBirth: Date | null;
  gender: Gender | null;
  photoUrl: string | null;
  bio: string | null;
  status: TrainerStatus;
  hiredAt: Date;
  createdAt: Date;
  updatedAt: Date;
  activeAssignmentCount: number;
  certifications: TrainerCertificationView[];
  specialties: TrainerSpecialtyView[];
}

export interface TrainerAssignmentView {
  id: string;
  trainerId: string;
  trainerFirstName: string;
  trainerLastName: string;
  trainerCode: string;
  memberId: string;
  memberFirstName: string;
  memberLastName: string;
  memberCode: string;
  startDate: Date;
  endDate: Date | null;
  status: AssignmentStatus;
  notes: string | null;
  assignedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const TRAINER_INCLUDE = {
  certifications: { orderBy: { createdAt: 'desc' as const } },
  specialties: {
    include: { specialty: true },
    orderBy: { specialty: { name: 'asc' as const } },
  },
  _count: {
    select: {
      assignments: {
        where: { status: AssignmentStatus.ACTIVE },
      },
    },
  },
} satisfies Prisma.TrainerInclude;

const ASSIGNMENT_INCLUDE = {
  trainer: {
    select: {
      firstName: true,
      lastName: true,
      trainerCode: true,
      userId: true,
    },
  },
  member: {
    select: {
      firstName: true,
      lastName: true,
      memberCode: true,
    },
  },
} satisfies Prisma.TrainerAssignmentInclude;

type TrainerWithRelations = Prisma.TrainerGetPayload<{ include: typeof TRAINER_INCLUDE }>;
type AssignmentWithRelations = Prisma.TrainerAssignmentGetPayload<{
  include: typeof ASSIGNMENT_INCLUDE;
}>;

function normalizeOptionalText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeOptionalEmail(value: string | null | undefined): string | null | undefined {
  const trimmed = normalizeOptionalText(value);
  return typeof trimmed === 'string' ? trimmed.toLowerCase() : trimmed;
}

function resolveNextCertExpiry(certifications: readonly TrainerCertificationView[]): Date | null {
  const dated = certifications
    .map((cert) => cert.expiresAt)
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => a.getTime() - b.getTime());
  if (dated.length === 0) return null;

  const todayIst = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const todayStart = new Date(`${todayIst}T00:00:00.000+05:30`);
  const upcoming = dated.find((d) => d.getTime() >= todayStart.getTime());
  return upcoming ?? dated[dated.length - 1] ?? null;
}

function serializeTrainerListItem(record: TrainerWithRelations): TrainerListItemView {
  const { _count, certifications, specialties, ...trainer } = record;
  return {
    ...trainer,
    activeAssignmentCount: _count.assignments,
    specialties: specialties.map((item) => item.specialty.name),
    nextCertExpiry: resolveNextCertExpiry(certifications),
  };
}

function serializeTrainerDetail(record: TrainerWithRelations): TrainerDetailView {
  const { _count, certifications, specialties, ...trainer } = record;
  return {
    ...trainer,
    activeAssignmentCount: _count.assignments,
    certifications,
    specialties,
  };
}

function serializeAssignment(record: AssignmentWithRelations): TrainerAssignmentView {
  return {
    id: record.id,
    trainerId: record.trainerId,
    trainerFirstName: record.trainer.firstName,
    trainerLastName: record.trainer.lastName,
    trainerCode: record.trainer.trainerCode,
    memberId: record.memberId,
    memberFirstName: record.member.firstName,
    memberLastName: record.member.lastName,
    memberCode: record.member.memberCode,
    startDate: record.startDate,
    endDate: record.endDate,
    status: record.status,
    notes: record.notes,
    assignedAt: record.assignedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

@Injectable()
export class TrainersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  private async assertUniqueTrainerFields(
    tx: TenantTransactionClient,
    gymId: string,
    fields: {
      trainerCode?: string;
      email?: string | null;
      phone?: string | null;
    },
    excludeTrainerId?: string,
  ): Promise<void> {
    const excludeClause = excludeTrainerId ? { id: { not: excludeTrainerId } } : {};

    if (fields.trainerCode) {
      const existingCode = await tx.trainer.findFirst({
        where: { gymId, trainerCode: fields.trainerCode, ...excludeClause },
        select: { id: true },
      });
      if (existingCode) {
        throw new ConflictException({
          message: 'A trainer with this trainer code already exists.',
          field: 'trainerCode',
        });
      }
    }

    if (fields.email) {
      const existingEmail = await tx.trainer.findFirst({
        where: {
          gymId,
          email: { equals: fields.email, mode: 'insensitive' },
          ...excludeClause,
        },
        select: { id: true },
      });
      if (existingEmail) {
        throw new ConflictException({
          message: 'A trainer with this email already exists.',
          field: 'email',
        });
      }
    }

    if (fields.phone) {
      const existingPhone = await tx.trainer.findFirst({
        where: { gymId, phone: fields.phone, ...excludeClause },
        select: { id: true },
      });
      if (existingPhone) {
        throw new ConflictException({
          message: 'A trainer with this phone number already exists.',
          field: 'phone',
        });
      }
    }
  }

  async listSpecialties(): Promise<SpecialtyView[]> {
    return this.prisma.runtime.specialty.findMany({
      orderBy: { name: 'asc' },
    });
  }

  async createSpecialtyForSuperAdmin(
    actor: AuthenticatedUser,
    dto: CreateSpecialtyDto,
  ): Promise<SpecialtyView> {
    return this.prisma.admin.$transaction(async (tx) => {
      const created = await tx.specialty.create({
        data: { name: dto.name.trim() },
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: actor.organizationId,
        userId: actor.id,
        action: 'SPECIALTY_CREATED',
        resourceType: 'Specialty',
        resourceId: created.id,
        details: { name: created.name },
      });

      return created;
    });
  }

  async create(
    tenant: AuthenticatedTenantContext,
    dto: CreateTrainerDto,
  ): Promise<TrainerDetailView> {
    assertGymWideRole(tenant, 'Branch-scoped role cannot create gym-wide trainers.');
    const trainerCode = dto.trainerCode.trim();
    const email = normalizeOptionalEmail(dto.email) ?? null;
    const phone = normalizeOptionalText(dto.phone) ?? null;

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        await this.assertUniqueTrainerFields(tx, tenant.gymId, { trainerCode, email, phone });

        const created = await tx.trainer.create({
          data: {
            gymId: tenant.gymId,
            userId: normalizeOptionalText(dto.userId) ?? null,
            trainerCode,
            firstName: dto.firstName.trim(),
            lastName: dto.lastName.trim(),
            email,
            phone,
            dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null,
            gender: dto.gender ?? null,
            photoUrl: normalizeOptionalText(dto.photoUrl) ?? null,
            bio: normalizeOptionalText(dto.bio) ?? null,
            ...(dto.hiredAt ? { hiredAt: new Date(dto.hiredAt) } : {}),
          },
          include: TRAINER_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'TRAINER_CREATED',
          resourceType: 'Trainer',
          resourceId: created.id,
          details: { trainerCode: created.trainerCode },
        });

        return serializeTrainerDetail(created);
      },
    );
  }

  async findAll(
    tenant: AuthenticatedTenantContext,
    query: QueryTrainersDto,
  ): Promise<PaginatedResult<TrainerListItemView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const search = query.search?.trim();
        const where: Prisma.TrainerWhereInput = {
          gymId: tenant.gymId,
          ...(tenant.role === GymRole.TRAINER ? { userId: tenant.userId } : {}),
          ...(query.status ? { status: query.status } : {}),
          ...(query.specialtyId
            ? { specialties: { some: { specialtyId: query.specialtyId } } }
            : {}),
          ...(search
            ? {
                OR: [
                  { trainerCode: { contains: search, mode: 'insensitive' } },
                  { firstName: { contains: search, mode: 'insensitive' } },
                  { lastName: { contains: search, mode: 'insensitive' } },
                  { phone: { contains: search, mode: 'insensitive' } },
                ],
              }
            : {}),
        };

        const [items, total] = await Promise.all([
          tx.trainer.findMany({
            where,
            include: TRAINER_INCLUDE,
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          tx.trainer.count({ where }),
        ]);

        return { items: items.map(serializeTrainerListItem), total, limit, offset };
      },
    );
  }

  async findOne(
    tenant: AuthenticatedTenantContext,
    trainerId: string,
  ): Promise<TrainerDetailView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const trainer = await tx.trainer.findUniqueOrThrow({
          where: { id: trainerId },
          include: TRAINER_INCLUDE,
        });
        if (tenant.role === GymRole.TRAINER && trainer.userId !== tenant.userId) {
          throw new ForbiddenException('Trainers can only view their own profile.');
        }
        return serializeTrainerDetail(trainer);
      },
    );
  }

  async update(
    tenant: AuthenticatedTenantContext,
    trainerId: string,
    dto: UpdateTrainerDto,
  ): Promise<TrainerDetailView> {
    assertGymWideRole(tenant, 'Branch-scoped role cannot modify gym-wide trainers.');
    const email = normalizeOptionalEmail(dto.email);
    const phone = normalizeOptionalText(dto.phone);

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        await this.assertUniqueTrainerFields(
          tx,
          tenant.gymId,
          {
            ...(email !== undefined ? { email } : {}),
            ...(phone !== undefined ? { phone } : {}),
          },
          trainerId,
        );

        const updated = await tx.trainer.update({
          where: { id: trainerId },
          data: {
            ...(dto.userId !== undefined ? { userId: normalizeOptionalText(dto.userId) } : {}),
            ...(dto.firstName !== undefined ? { firstName: dto.firstName.trim() } : {}),
            ...(dto.lastName !== undefined ? { lastName: dto.lastName.trim() } : {}),
            ...(email !== undefined ? { email } : {}),
            ...(phone !== undefined ? { phone } : {}),
            ...(dto.dateOfBirth !== undefined
              ? { dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null }
              : {}),
            ...(dto.gender !== undefined ? { gender: dto.gender } : {}),
            ...(dto.photoUrl !== undefined ? { photoUrl: normalizeOptionalText(dto.photoUrl) } : {}),
            ...(dto.bio !== undefined ? { bio: normalizeOptionalText(dto.bio) } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
          },
          include: TRAINER_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'TRAINER_UPDATED',
          resourceType: 'Trainer',
          resourceId: updated.id,
          details: { updatedFields: Object.keys(dto) },
        });

        return serializeTrainerDetail(updated);
      },
    );
  }

  async remove(tenant: AuthenticatedTenantContext, trainerId: string) {
    assertGymWideRole(tenant, 'Branch-scoped role cannot delete gym-wide trainers.');
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const deleted = await tx.trainer.delete({ where: { id: trainerId } });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'TRAINER_DELETED',
          resourceType: 'Trainer',
          resourceId: deleted.id,
          details: { trainerCode: deleted.trainerCode },
        });

        return { deleted: true, id: deleted.id };
      },
    );
  }

  async addCertification(
    tenant: AuthenticatedTenantContext,
    trainerId: string,
    dto: AddTrainerCertificationDto,
  ): Promise<TrainerCertificationView> {
    assertGymWideRole(tenant, 'Branch-scoped role cannot modify gym-wide trainer certifications.');
    const issuedAt = dto.issuedAt ? new Date(dto.issuedAt) : null;
    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        await tx.trainer.findUniqueOrThrow({ where: { id: trainerId }, select: { id: true } });

        const created = await tx.trainerCertification.create({
          data: {
            trainerId,
            certificationName: dto.certificationName.trim(),
            issuingOrganization: normalizeOptionalText(dto.issuingOrganization) ?? null,
            issuedAt,
            expiresAt,
          },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'TRAINER_CERTIFICATION_ADDED',
          resourceType: 'TrainerCertification',
          resourceId: created.id,
          details: { trainerId, certificationName: created.certificationName },
        });

        return created;
      },
    );
  }

  async updateCertification(
    tenant: AuthenticatedTenantContext,
    trainerId: string,
    certId: string,
    dto: UpdateTrainerCertificationDto,
  ): Promise<TrainerCertificationView> {
    assertGymWideRole(tenant, 'Branch-scoped role cannot modify gym-wide trainer certifications.');
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.trainerCertification.findFirstOrThrow({
          where: { id: certId, trainerId },
        });

        const nextIssuedAt =
          dto.issuedAt !== undefined
            ? dto.issuedAt
              ? new Date(dto.issuedAt)
              : null
            : existing.issuedAt;
        const nextExpiresAt =
          dto.expiresAt !== undefined
            ? dto.expiresAt
              ? new Date(dto.expiresAt)
              : null
            : existing.expiresAt;

        const updated = await tx.trainerCertification.update({
          where: { id: certId },
          data: {
            ...(dto.certificationName !== undefined
              ? { certificationName: dto.certificationName.trim() }
              : {}),
            ...(dto.issuingOrganization !== undefined
              ? { issuingOrganization: normalizeOptionalText(dto.issuingOrganization) ?? null }
              : {}),
            ...(dto.issuedAt !== undefined ? { issuedAt: nextIssuedAt } : {}),
            ...(dto.expiresAt !== undefined ? { expiresAt: nextExpiresAt } : {}),
          },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'TRAINER_CERTIFICATION_UPDATED',
          resourceType: 'TrainerCertification',
          resourceId: updated.id,
          details: { trainerId, updatedFields: Object.keys(dto) },
        });

        return updated;
      },
    );
  }

  async removeCertification(
    tenant: AuthenticatedTenantContext,
    trainerId: string,
    certId: string,
  ) {
    assertGymWideRole(tenant, 'Branch-scoped role cannot modify gym-wide trainer certifications.');
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const cert = await tx.trainerCertification.findFirstOrThrow({
          where: { id: certId, trainerId },
          select: { id: true },
        });

        await tx.trainerCertification.delete({ where: { id: cert.id } });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'TRAINER_CERTIFICATION_REMOVED',
          resourceType: 'TrainerCertification',
          resourceId: cert.id,
          details: { trainerId },
        });

        return { deleted: true, id: cert.id };
      },
    );
  }

  async addSpecialty(
    tenant: AuthenticatedTenantContext,
    trainerId: string,
    dto: AddTrainerSpecialtyDto,
  ): Promise<TrainerSpecialtyView> {
    assertGymWideRole(tenant, 'Branch-scoped role cannot modify gym-wide trainer specialties.');
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        await tx.trainer.findUniqueOrThrow({ where: { id: trainerId }, select: { id: true } });

        const created = await tx.trainerSpecialty.create({
          data: {
            trainerId,
            specialtyId: dto.specialtyId,
          },
          include: { specialty: true },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'TRAINER_SPECIALTY_ADDED',
          resourceType: 'TrainerSpecialty',
          resourceId: created.id,
          details: { trainerId, specialtyId: dto.specialtyId },
        });

        return created;
      },
    );
  }

  async removeSpecialty(
    tenant: AuthenticatedTenantContext,
    trainerId: string,
    specialtyId: string,
  ) {
    assertGymWideRole(tenant, 'Branch-scoped role cannot modify gym-wide trainer specialties.');
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const link = await tx.trainerSpecialty.findFirstOrThrow({
          where: { trainerId, specialtyId },
          select: { id: true },
        });

        await tx.trainerSpecialty.delete({ where: { id: link.id } });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'TRAINER_SPECIALTY_REMOVED',
          resourceType: 'TrainerSpecialty',
          resourceId: link.id,
          details: { trainerId, specialtyId },
        });

        return { deleted: true, id: link.id };
      },
    );
  }

  async createAssignment(
    tenant: AuthenticatedTenantContext,
    dto: CreateTrainerAssignmentDto,
  ): Promise<TrainerAssignmentView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const [trainer, member] = await Promise.all([
          tx.trainer.findUnique({ where: { id: dto.trainerId }, select: { id: true, status: true } }),
          tx.member.findUnique({ where: { id: dto.memberId }, select: { id: true, status: true } }),
        ]);

        if (!trainer) {
          throw new NotFoundException('Trainer not found in active gym.');
        }
        if (trainer.status !== TrainerStatus.ACTIVE) {
          throw new UnprocessableEntityException('Cannot assign an inactive or suspended trainer.');
        }
        if (!member) {
          throw new NotFoundException('Member not found in active gym.');
        }
        if (member.status !== MemberStatus.ACTIVE) {
          throw new UnprocessableEntityException(
            'Cannot assign trainer to an inactive or suspended member.',
          );
        }

        const created = await tx.trainerAssignment.create({
          data: {
            trainerId: trainer.id,
            memberId: member.id,
            startDate: dto.startDate ? new Date(dto.startDate) : new Date(),
            endDate: dto.endDate ? new Date(dto.endDate) : null,
            notes: normalizeOptionalText(dto.notes) ?? null,
          },
          include: ASSIGNMENT_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'TRAINER_ASSIGNMENT_CREATED',
          resourceType: 'TrainerAssignment',
          resourceId: created.id,
          details: { trainerId: created.trainerId, memberId: created.memberId },
        });

        return serializeAssignment(created);
      },
    );
  }

  async findAllAssignments(
    tenant: AuthenticatedTenantContext,
    query: QueryTrainerAssignmentsDto,
  ): Promise<PaginatedResult<TrainerAssignmentView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const search = query.search?.trim();

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const where: Prisma.TrainerAssignmentWhereInput = {
          ...(tenant.role === GymRole.TRAINER
            ? { trainer: { gymId: tenant.gymId, userId: tenant.userId } }
            : {}),
          ...(query.trainerId ? { trainerId: query.trainerId } : {}),
          ...(query.memberId ? { memberId: query.memberId } : {}),
          ...(query.status ? { status: query.status } : {}),
          ...(search
            ? {
                member: {
                  OR: [
                    { firstName: { contains: search, mode: 'insensitive' } },
                    { lastName: { contains: search, mode: 'insensitive' } },
                    { memberCode: { contains: search, mode: 'insensitive' } },
                    { phone: { contains: search, mode: 'insensitive' } },
                  ],
                },
              }
            : {}),
        };

        const [items, total] = await Promise.all([
          tx.trainerAssignment.findMany({
            where,
            include: ASSIGNMENT_INCLUDE,
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          tx.trainerAssignment.count({ where }),
        ]);

        return { items: items.map(serializeAssignment), total, limit, offset };
      },
    );
  }

  async findMyAssignments(tenant: AuthenticatedTenantContext): Promise<TrainerAssignmentView[]> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const rows = await tx.trainerAssignment.findMany({
          where: {
            OR: [
              { trainer: { gymId: tenant.gymId, userId: tenant.userId } },
              { member: { gymId: tenant.gymId, userId: tenant.userId } },
            ],
          },
          include: ASSIGNMENT_INCLUDE,
          orderBy: { createdAt: 'desc' },
        });
        return rows.map(serializeAssignment);
      },
    );
  }

  async findOneAssignment(
    tenant: AuthenticatedTenantContext,
    assignmentId: string,
  ): Promise<TrainerAssignmentView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const row = await tx.trainerAssignment.findUniqueOrThrow({
          where: { id: assignmentId },
          include: ASSIGNMENT_INCLUDE,
        });
        if (tenant.role === GymRole.TRAINER && row.trainer.userId !== tenant.userId) {
          throw new ForbiddenException('Trainers can only view their own assignments.');
        }
        return serializeAssignment(row);
      },
    );
  }

  async updateAssignment(
    tenant: AuthenticatedTenantContext,
    assignmentId: string,
    dto: UpdateTrainerAssignmentDto,
  ): Promise<TrainerAssignmentView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.trainerAssignment.findUniqueOrThrow({
          where: { id: assignmentId },
          select: { id: true, startDate: true, endDate: true },
        });

        const nextEndDate =
          dto.endDate !== undefined ? (dto.endDate ? new Date(dto.endDate) : null) : existing.endDate;
        if (nextEndDate && nextEndDate < existing.startDate) {
          throw new UnprocessableEntityException('Assignment endDate cannot precede startDate.');
        }

        const updated = await tx.trainerAssignment.update({
          where: { id: assignmentId },
          data: {
            ...(dto.endDate !== undefined ? { endDate: nextEndDate } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
            ...(dto.notes !== undefined ? { notes: normalizeOptionalText(dto.notes) } : {}),
          },
          include: ASSIGNMENT_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'TRAINER_ASSIGNMENT_UPDATED',
          resourceType: 'TrainerAssignment',
          resourceId: updated.id,
          details: { updatedFields: Object.keys(dto) },
        });

        return serializeAssignment(updated);
      },
    );
  }

  async removeAssignment(tenant: AuthenticatedTenantContext, assignmentId: string) {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const deleted = await tx.trainerAssignment.delete({ where: { id: assignmentId } });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'TRAINER_ASSIGNMENT_DELETED',
          resourceType: 'TrainerAssignment',
          resourceId: deleted.id,
          details: { trainerId: deleted.trainerId, memberId: deleted.memberId },
        });

        return { deleted: true, id: deleted.id };
      },
    );
  }
}
