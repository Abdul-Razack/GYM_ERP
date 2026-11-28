import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BranchStatus,
  GymRole,
  GymStatus,
  OrganizationStatus,
  PlatformRole,
  UserStatus,
} from '@gym-erp/database';
import { type AuthenticatedUser } from '../../auth/auth-provider.interface';
import {
  GoogleTokenVerifierService,
  type VerifiedGoogleIdentity,
} from '../../auth/google-token-verifier.service';
import { isLocalDatabaseUrl } from '../../common/config/startup-safety';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import {
  type DevRegisterOnboardingDto,
  type OnboardingBaseDto,
  type OnboardingStatusResponseDto,
  type RegisterOnboardingDto,
  type RegisterOnboardingResponseDto,
} from './dto/onboarding.dto';

export function slugifyOnboardingName(raw: string, fallback: string): string {
  const base = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 68);
  return base || fallback;
}

export function isDevOnboardingAllowed(
  configService: Pick<ConfigService, 'get'>,
  prisma: Pick<PrismaService, 'authMode' | 'devAuthEnabled'>,
): boolean {
  const isProd =
    (configService.get<string>('NODE_ENV') ?? '').toLowerCase() === 'production' ||
    (process.env.NODE_ENV ?? '').toLowerCase() === 'production';
  const dbUrl = configService.get<string>('DATABASE_URL');
  return Boolean(
    !isProd &&
      prisma.authMode === 'dev' &&
      prisma.devAuthEnabled &&
      isLocalDatabaseUrl(dbUrl),
  );
}

function assertValidTimezone(timezone: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return timezone;
  } catch {
    throw new BadRequestException('Invalid timezone.');
  }
}

@Injectable()
export class OnboardingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly googleVerifier: GoogleTokenVerifierService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  assertDevModeEnabled(): void {
    if (!isDevOnboardingAllowed(this.configService, this.prisma)) {
      throw new NotFoundException('Not found.');
    }
  }

  async registerWithGoogleToken(
    dto: RegisterOnboardingDto,
  ): Promise<RegisterOnboardingResponseDto> {
    const identity = await this.googleVerifier.verifyIdToken(dto.id_token);
    return this.registerVerifiedIdentity(identity, dto);
  }

  async registerForDev(dto: DevRegisterOnboardingDto): Promise<RegisterOnboardingResponseDto> {
    this.assertDevModeEnabled();
    const identity: VerifiedGoogleIdentity = {
      email: dto.email.trim().toLowerCase(),
      name: dto.ownerName?.trim() || null,
      avatarUrl: null,
    };
    return this.registerVerifiedIdentity(identity, dto);
  }

  async registerVerifiedIdentity(
    identity: VerifiedGoogleIdentity,
    dto: OnboardingBaseDto,
  ): Promise<RegisterOnboardingResponseDto> {
    const email = identity.email.trim().toLowerCase();
    const resolvedOwnerName = (dto.ownerName?.trim() || identity.name?.trim() || '').trim();
    if (!resolvedOwnerName) {
      throw new BadRequestException('Owner name is required.');
    }

    const gymName = dto.gymName.trim();
    const phone = dto.phone.trim();
    const address = dto.address.trim();
    const city = dto.city.trim();
    const timezone = assertValidTimezone((dto.timezone ?? 'Asia/Kolkata').trim() || 'Asia/Kolkata');
    const currency = (dto.currency ?? 'INR').trim().toUpperCase() || 'INR';
    const firstBranchName = (dto.firstBranchName ?? 'Main branch').trim() || 'Main branch';

    const existingLookup = await this.prisma.lookupUserByEmail(email);
    if (existingLookup) {
      throw new ConflictException('This email already has an account. Please sign in instead.');
    }

    const fullGymAddress =
      city && !address.toLowerCase().includes(city.toLowerCase()) ? `${address}, ${city}` : address;
    const branchAddress = dto.firstBranchAddress?.trim() || fullGymAddress;
    const utcYear = new Date().getUTCFullYear();

    return this.prisma.admin.$transaction(async (tx) => {
      const [existingUser, existingOrg] = await Promise.all([
        tx.user.findUnique({ where: { email }, select: { id: true } }),
        tx.organization.findUnique({ where: { email }, select: { id: true } }),
      ]);
      if (existingUser || existingOrg) {
        throw new ConflictException('This email already has an account. Please sign in instead.');
      }

      const baseSlug = slugifyOnboardingName(gymName, 'gym');
      let uniqueOrgSlug = baseSlug;
      let suffix = 2;
      while (await tx.organization.findUnique({ where: { slug: uniqueOrgSlug }, select: { id: true } })) {
        uniqueOrgSlug = `${baseSlug}-${suffix}`;
        suffix += 1;
      }

      const branchSlug = slugifyOnboardingName(firstBranchName, 'main-branch');

      const organization = await tx.organization.create({
        data: {
          name: gymName,
          slug: uniqueOrgSlug,
          email,
          phone,
          address: fullGymAddress,
          status: OrganizationStatus.ACTIVE,
        },
      });

      const user = await tx.user.create({
        data: {
          organizationId: organization.id,
          email,
          name: resolvedOwnerName,
          avatarUrl: identity.avatarUrl ?? null,
          platformRole: PlatformRole.USER,
          status: UserStatus.ACTIVE,
        },
      });

      const gym = await tx.gym.create({
        data: {
          organizationId: organization.id,
          name: gymName,
          slug: uniqueOrgSlug,
          currency,
          timezone,
          status: GymStatus.TRIAL,
          phone,
          email,
          address: fullGymAddress,
        },
      });

      const branch = await tx.branch.create({
        data: {
          gymId: gym.id,
          name: firstBranchName,
          slug: branchSlug,
          address: branchAddress,
          phone,
          status: BranchStatus.ACTIVE,
        },
      });

      await tx.userGymAccess.create({
        data: {
          userId: user.id,
          gymId: gym.id,
          branchId: null,
          role: GymRole.OWNER,
        },
      });

      await tx.memberInvoiceSequence.create({
        data: {
          gymId: gym.id,
          currentYear: utcYear,
          lastNumber: 0,
        },
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: organization.id,
        gymId: gym.id,
        userId: user.id,
        action: 'GYM_CREATED',
        resourceType: 'Gym',
        resourceId: gym.id,
        details: {
          selfOnboarded: true,
          slug: gym.slug,
          status: GymStatus.TRIAL,
          firstBranchId: branch.id,
        },
      });

      return { userId: user.id };
    });
  }

  async getStatus(
    user: AuthenticatedUser,
    requestedGymId?: string,
  ): Promise<OnboardingStatusResponseDto> {
    const accessible = await this.prisma.getUserAccessibleGyms(user.id);
    const ownerGyms = accessible.filter((g) => g.role === GymRole.OWNER);
    const targetGym = requestedGymId?.trim()
      ? ownerGyms.find((g) => g.gymId === requestedGymId.trim())
      : ownerGyms[0];

    if (!targetGym) {
      return {
        hasOwnerGym: false,
        gymId: null,
        checklist: {
          hasMember: false,
          hasPlan: false,
          hasStaff: false,
          hasCheckIn: false,
        },
      };
    }

    return this.prisma.runInTenant(
      { gymId: targetGym.gymId, orgId: targetGym.organizationId },
      async (tx) => {
        const [members, plans, staff, checkIns] = await Promise.all([
          tx.member.count({ where: { gymId: targetGym.gymId } }),
          tx.membershipPlan.count({ where: { gymId: targetGym.gymId } }),
          tx.userGymAccess.count({
            where: {
              gymId: targetGym.gymId,
              userId: { not: user.id },
              role: { not: GymRole.MEMBER },
            },
          }),
          tx.attendanceRecord.count({ where: { gymId: targetGym.gymId } }),
        ]);

        return {
          hasOwnerGym: true,
          gymId: targetGym.gymId,
          checklist: {
            hasMember: members > 0,
            hasPlan: plans > 0,
            hasStaff: staff > 0,
            hasCheckIn: checkIns > 0,
          },
        };
      },
    );
  }
}
