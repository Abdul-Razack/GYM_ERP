import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConnectionStatus, ProviderType } from '@gym-erp/database';
import {
  AnnouncementTarget,
  CONTENT_ERROR_MESSAGES,
} from '@gym-erp/shared';
import { randomUUID } from 'node:crypto';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { ProviderCryptoService } from '../providers/provider-crypto.service';
import {
  AnnouncementDocument,
  CONTENT_STORE,
  ContentConnectionBrokenError,
  ContentDocType,
  ContentDocumentBase,
  ContentListResult,
  ContentStore,
  ContentUpstreamError,
  ExerciseDocument,
  SanityConnectionCredentials,
  WorkoutPlanDocument,
} from './content-store.interface';
import {
  AnnouncementViewDto,
  CreateAnnouncementDto,
  CreateExerciseDto,
  CreateWorkoutPlanDto,
  DeleteContentResponseDto,
  ExerciseViewDto,
  PaginatedAnnouncementsViewDto,
  PaginatedExercisesViewDto,
  PaginatedWorkoutPlansViewDto,
  QueryAnnouncementsDto,
  QueryExercisesDto,
  QueryWorkoutPlansDto,
  UpdateAnnouncementDto,
  UpdateExerciseDto,
  UpdateWorkoutPlanDto,
  WorkoutPlanDayInputDto,
  WorkoutPlanDetailViewDto,
  WorkoutPlanSummaryViewDto,
} from './dto/content.dto';

@Injectable()
export class ContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly crypto: ProviderCryptoService,
    @Inject(CONTENT_STORE) private readonly contentStore: ContentStore,
  ) {}

  /**
   * Resolves and decrypts the gym's SANITY provider connection via tenant RLS.
   * Nothing is cached across requests or gyms; no DB transaction stays open across HTTP calls.
   */
  private async resolveSanityCredentials(
    tenant: AuthenticatedTenantContext,
  ): Promise<SanityConnectionCredentials> {
    const conn = await this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) =>
        tx.providerConnection.findFirst({
          where: {
            gymId: tenant.gymId,
            providerType: ProviderType.SANITY,
          },
          orderBy: [{ branchId: 'asc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            status: true,
            projectRef: true,
            encryptedConfig: true,
          },
        }),
    );

    if (
      !conn ||
      conn.status === ConnectionStatus.DISCONNECTED ||
      conn.status === ConnectionStatus.ERROR ||
      !conn.projectRef ||
      !conn.projectRef.trim()
    ) {
      throw new UnprocessableEntityException(CONTENT_ERROR_MESSAGES.NOT_SETUP);
    }

    try {
      const aad = `${tenant.gymId}:${ProviderType.SANITY}`;
      const decrypted = this.crypto.decrypt(conn.encryptedConfig, aad);
      return {
        projectId: conn.projectRef.trim(),
        dataset: (decrypted.dataset || 'production').trim(),
        apiKey: decrypted.apiKey,
      };
    } catch {
      throw new UnprocessableEntityException(CONTENT_ERROR_MESSAGES.NOT_SETUP);
    }
  }

  private async runStoreCall<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (err) {
      if (err instanceof ContentConnectionBrokenError) {
        throw new UnprocessableEntityException(CONTENT_ERROR_MESSAGES.NOT_SETUP);
      }
      if (err instanceof ContentUpstreamError) {
        throw new BadGatewayException(CONTENT_ERROR_MESSAGES.UPSTREAM_UNAVAILABLE);
      }
      if (err instanceof UnprocessableEntityException || err instanceof BadGatewayException) {
        throw err;
      }
      throw new BadGatewayException(CONTENT_ERROR_MESSAGES.UPSTREAM_UNAVAILABLE);
    }
  }

  private async fetchAllDocs<T extends ContentDocumentBase>(
    creds: SanityConnectionCredentials,
    docType: ContentDocType,
    gymId: string,
  ): Promise<T[]> {
    const docs: T[] = [];
    let page = 1;
    const limit = 100;
    while (true) {
      const res = await this.runStoreCall(() =>
        this.contentStore.list<T>(creds, { docType, gymId, page, limit }),
      );
      docs.push(...res.items);
      if (docs.length >= res.total || res.items.length < limit) {
        break;
      }
      page += 1;
    }
    return docs;
  }

  private async recordAudit(
    tenant: AuthenticatedTenantContext,
    action: string,
    resourceType: string,
    resourceId: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    await this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action,
          resourceType,
          resourceId,
          details,
        });
      },
    );
  }

  private toExerciseView(doc: ExerciseDocument): ExerciseViewDto {
    return {
      apiId: doc.apiId,
      gymId: doc.gymId,
      name: doc.name,
      description: doc.description ?? null,
      muscleGroup: doc.muscleGroup,
      equipment: doc.equipment ?? null,
      difficulty: doc.difficulty,
      videoUrl: doc.videoUrl ?? null,
      instructions: doc.instructions ?? null,
      isActive: doc.isActive,
      createdBy: doc.createdBy,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  private toWorkoutPlanSummary(doc: WorkoutPlanDocument): WorkoutPlanSummaryViewDto {
    const dayCount = doc.days.length;
    const exerciseCount = doc.days.reduce((acc, day) => acc + day.items.length, 0);
    return {
      apiId: doc.apiId,
      gymId: doc.gymId,
      name: doc.name,
      description: doc.description ?? null,
      goal: doc.goal,
      difficulty: doc.difficulty,
      durationWeeks: doc.durationWeeks,
      dayCount,
      exerciseCount,
      isActive: doc.isActive,
      createdBy: doc.createdBy,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  private toWorkoutPlanDetail(
    doc: WorkoutPlanDocument,
    exerciseByApiId: Map<string, ExerciseDocument>,
  ): WorkoutPlanDetailViewDto {
    return {
      ...this.toWorkoutPlanSummary(doc),
      days: doc.days.map((day) => ({
        label: day.label,
        items: day.items.map((item) => {
          const ex = exerciseByApiId.get(item.exerciseApiId);
          return {
            exerciseApiId: item.exerciseApiId,
            exerciseName: ex ? ex.name : null,
            exerciseDeleted: !ex,
            exerciseIsActive: ex ? ex.isActive : false,
            sets: item.sets,
            reps: item.reps,
            restSeconds: item.restSeconds,
            notes: item.notes ?? null,
          };
        }),
      })),
    };
  }

  private async getBranchNameMap(tenant: AuthenticatedTenantContext): Promise<Map<string, string>> {
    const branches = await this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) =>
        tx.branch.findMany({
          where: { gymId: tenant.gymId },
          select: { id: true, name: true },
        }),
    );
    return new Map(branches.map((b) => [b.id, b.name]));
  }

  private toAnnouncementView(
    doc: AnnouncementDocument,
    branchNames: Map<string, string>,
  ): AnnouncementViewDto {
    return {
      apiId: doc.apiId,
      gymId: doc.gymId,
      title: doc.title,
      body: doc.body,
      type: doc.type,
      target: doc.target ?? AnnouncementTarget.ALL,
      branchScope: doc.branchScope,
      branchName:
        doc.branchScope === AnnouncementTarget.ALL
          ? null
          : (branchNames.get(doc.branchScope) ?? null),
      startsAt: doc.startsAt,
      endsAt: doc.endsAt,
      isPinned: doc.isPinned,
      isActive: doc.isActive,
      createdBy: doc.createdBy,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  // ==========================================
  // EXERCISES
  // ==========================================

  async listExercises(
    tenant: AuthenticatedTenantContext,
    query: QueryExercisesDto,
  ): Promise<PaginatedExercisesViewDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const result = await this.runStoreCall(() =>
      this.contentStore.list<ExerciseDocument>(creds, {
        docType: 'exercise',
        gymId: tenant.gymId,
        page,
        limit,
        search: query.search,
        muscleGroup: query.muscleGroup,
        difficulty: query.difficulty,
        isActive: query.isActive,
      }),
    );

    return {
      items: result.items.map((doc) => this.toExerciseView(doc)),
      total: result.total,
      page,
      limit,
    };
  }

  async getExercise(
    tenant: AuthenticatedTenantContext,
    exerciseId: string,
  ): Promise<ExerciseViewDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const doc = await this.runStoreCall(() =>
      this.contentStore.get<ExerciseDocument>(creds, 'exercise', tenant.gymId, exerciseId),
    );
    if (!doc) {
      throw new NotFoundException('Exercise not found.');
    }
    return this.toExerciseView(doc);
  }

  private assertUniqueExerciseName(
    existingDocs: ExerciseDocument[],
    candidateName: string,
    excludeApiId?: string,
  ): void {
    const normalized = candidateName.trim().toLowerCase();
    const conflict = existingDocs.find(
      (doc) => doc.apiId !== excludeApiId && doc.name.trim().toLowerCase() === normalized,
    );
    if (conflict) {
      throw new ConflictException('An exercise with this name already exists in this gym.');
    }
  }

  async createExercise(
    tenant: AuthenticatedTenantContext,
    dto: CreateExerciseDto,
  ): Promise<ExerciseViewDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const existing = await this.fetchAllDocs<ExerciseDocument>(creds, 'exercise', tenant.gymId);
    this.assertUniqueExerciseName(existing, dto.name);

    const now = new Date().toISOString();
    const doc: ExerciseDocument = {
      _type: 'exercise',
      apiId: `exercise.${randomUUID()}`,
      gymId: tenant.gymId,
      name: dto.name,
      description: dto.description ?? null,
      muscleGroup: dto.muscleGroup,
      equipment: dto.equipment ?? null,
      difficulty: dto.difficulty,
      videoUrl: dto.videoUrl ?? null,
      instructions: dto.instructions ?? null,
      isActive: dto.isActive ?? true,
      createdBy: tenant.userId,
      createdAt: now,
      updatedAt: now,
    };

    const created = await this.runStoreCall(() => this.contentStore.create(creds, doc));
    await this.recordAudit(tenant, 'EXERCISE_CREATED', 'Exercise', created.apiId, {
      name: created.name,
      muscleGroup: created.muscleGroup,
    });
    return this.toExerciseView(created);
  }

  async updateExercise(
    tenant: AuthenticatedTenantContext,
    exerciseId: string,
    dto: UpdateExerciseDto,
  ): Promise<ExerciseViewDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const current = await this.runStoreCall(() =>
      this.contentStore.get<ExerciseDocument>(creds, 'exercise', tenant.gymId, exerciseId),
    );
    if (!current) {
      throw new NotFoundException('Exercise not found.');
    }

    if (dto.name !== undefined && dto.name.trim().toLowerCase() !== current.name.trim().toLowerCase()) {
      const existing = await this.fetchAllDocs<ExerciseDocument>(creds, 'exercise', tenant.gymId);
      this.assertUniqueExerciseName(existing, dto.name, exerciseId);
    }

    const updatedAt = new Date().toISOString();
    const patch: Partial<ExerciseDocument> = {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.description !== undefined ? { description: dto.description } : {}),
      ...(dto.muscleGroup !== undefined ? { muscleGroup: dto.muscleGroup } : {}),
      ...(dto.equipment !== undefined ? { equipment: dto.equipment } : {}),
      ...(dto.difficulty !== undefined ? { difficulty: dto.difficulty } : {}),
      ...(dto.videoUrl !== undefined ? { videoUrl: dto.videoUrl } : {}),
      ...(dto.instructions !== undefined ? { instructions: dto.instructions } : {}),
      ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      updatedAt,
    };

    const updated = await this.runStoreCall(() =>
      this.contentStore.update<ExerciseDocument>(
        creds,
        'exercise',
        tenant.gymId,
        exerciseId,
        patch,
      ),
    );
    if (!updated) {
      throw new NotFoundException('Exercise not found.');
    }

    await this.recordAudit(tenant, 'EXERCISE_UPDATED', 'Exercise', updated.apiId, {
      name: updated.name,
      isActive: updated.isActive,
    });
    return this.toExerciseView(updated);
  }

  async deleteExercise(
    tenant: AuthenticatedTenantContext,
    exerciseId: string,
  ): Promise<DeleteContentResponseDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const current = await this.runStoreCall(() =>
      this.contentStore.get<ExerciseDocument>(creds, 'exercise', tenant.gymId, exerciseId),
    );
    if (!current) {
      throw new NotFoundException('Exercise not found.');
    }

    const plans = await this.fetchAllDocs<WorkoutPlanDocument>(creds, 'workoutPlan', tenant.gymId);
    const usedInPlan = plans.some((plan) =>
      plan.days.some((day) => day.items.some((item) => item.exerciseApiId === exerciseId)),
    );
    if (usedInPlan) {
      throw new ConflictException(CONTENT_ERROR_MESSAGES.EXERCISE_IN_USE);
    }

    const deleted = await this.runStoreCall(() =>
      this.contentStore.delete(creds, 'exercise', tenant.gymId, exerciseId),
    );
    if (!deleted) {
      throw new NotFoundException('Exercise not found.');
    }

    await this.recordAudit(tenant, 'EXERCISE_DELETED', 'Exercise', exerciseId, {
      name: current.name,
    });
    return { deleted: true, apiId: exerciseId };
  }

  // ==========================================
  // WORKOUT PLANS
  // ==========================================

  async listWorkoutPlans(
    tenant: AuthenticatedTenantContext,
    query: QueryWorkoutPlansDto,
  ): Promise<PaginatedWorkoutPlansViewDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const result = await this.runStoreCall(() =>
      this.contentStore.list<WorkoutPlanDocument>(creds, {
        docType: 'workoutPlan',
        gymId: tenant.gymId,
        page,
        limit,
        search: query.search,
        goal: query.goal,
        difficulty: query.difficulty,
        isActive: query.isActive,
      }),
    );

    return {
      items: result.items.map((doc) => this.toWorkoutPlanSummary(doc)),
      total: result.total,
      page,
      limit,
    };
  }

  async getWorkoutPlan(
    tenant: AuthenticatedTenantContext,
    planId: string,
  ): Promise<WorkoutPlanDetailViewDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const doc = await this.runStoreCall(() =>
      this.contentStore.get<WorkoutPlanDocument>(creds, 'workoutPlan', tenant.gymId, planId),
    );
    if (!doc) {
      throw new NotFoundException('Workout plan not found.');
    }

    const exercises = await this.fetchAllDocs<ExerciseDocument>(creds, 'exercise', tenant.gymId);
    const exerciseMap = new Map(exercises.map((ex) => [ex.apiId, ex]));
    return this.toWorkoutPlanDetail(doc, exerciseMap);
  }

  private assertUniquePlanName(
    existingDocs: WorkoutPlanDocument[],
    candidateName: string,
    excludeApiId?: string,
  ): void {
    const normalized = candidateName.trim().toLowerCase();
    const conflict = existingDocs.find(
      (doc) => doc.apiId !== excludeApiId && doc.name.trim().toLowerCase() === normalized,
    );
    if (conflict) {
      throw new ConflictException('A workout plan with this name already exists in this gym.');
    }
  }

  private normalizePlanDays(
    days: WorkoutPlanDayInputDto[],
    exerciseMap: Map<string, ExerciseDocument>,
    allowedMissingIds?: Set<string>,
  ) {
    if (days.length < 1 || days.length > 14) {
      throw new BadRequestException('A workout plan must have between 1 and 14 days.');
    }
    return days.map((day) => {
      if (day.items.length > 30) {
        throw new BadRequestException('A workout day can have at most 30 exercises.');
      }
      return {
        label: day.label.trim(),
        items: day.items.map((item) => {
          const id = item.exerciseApiId.trim();
          const exists = exerciseMap.has(id);
          if (!exists && !allowedMissingIds?.has(id)) {
            throw new BadRequestException(
              'One or more selected exercises were not found in this gym.',
            );
          }
          return {
            exerciseApiId: id,
            sets: item.sets,
            reps: item.reps,
            restSeconds: item.restSeconds,
            notes: item.notes ?? null,
          };
        }),
      };
    });
  }

  async createWorkoutPlan(
    tenant: AuthenticatedTenantContext,
    dto: CreateWorkoutPlanDto,
  ): Promise<WorkoutPlanDetailViewDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const [existingPlans, exercises] = await Promise.all([
      this.fetchAllDocs<WorkoutPlanDocument>(creds, 'workoutPlan', tenant.gymId),
      this.fetchAllDocs<ExerciseDocument>(creds, 'exercise', tenant.gymId),
    ]);
    this.assertUniquePlanName(existingPlans, dto.name);

    const exerciseMap = new Map(exercises.map((ex) => [ex.apiId, ex]));
    const normalizedDays = this.normalizePlanDays(dto.days, exerciseMap);

    const now = new Date().toISOString();
    const doc: WorkoutPlanDocument = {
      _type: 'workoutPlan',
      apiId: `workoutPlan.${randomUUID()}`,
      gymId: tenant.gymId,
      name: dto.name,
      description: dto.description ?? null,
      goal: dto.goal,
      difficulty: dto.difficulty,
      durationWeeks: dto.durationWeeks,
      days: normalizedDays,
      isActive: dto.isActive ?? true,
      createdBy: tenant.userId,
      createdAt: now,
      updatedAt: now,
    };

    const created = await this.runStoreCall(() => this.contentStore.create(creds, doc));
    await this.recordAudit(tenant, 'WORKOUT_PLAN_CREATED', 'WorkoutPlan', created.apiId, {
      name: created.name,
      dayCount: created.days.length,
    });
    return this.toWorkoutPlanDetail(created, exerciseMap);
  }

  async updateWorkoutPlan(
    tenant: AuthenticatedTenantContext,
    planId: string,
    dto: UpdateWorkoutPlanDto,
  ): Promise<WorkoutPlanDetailViewDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const [current, exercises] = await Promise.all([
      this.runStoreCall(() =>
        this.contentStore.get<WorkoutPlanDocument>(creds, 'workoutPlan', tenant.gymId, planId),
      ),
      this.fetchAllDocs<ExerciseDocument>(creds, 'exercise', tenant.gymId),
    ]);
    if (!current) {
      throw new NotFoundException('Workout plan not found.');
    }

    if (dto.name !== undefined && dto.name.trim().toLowerCase() !== current.name.trim().toLowerCase()) {
      const existingPlans = await this.fetchAllDocs<WorkoutPlanDocument>(
        creds,
        'workoutPlan',
        tenant.gymId,
      );
      this.assertUniquePlanName(existingPlans, dto.name, planId);
    }

    const exerciseMap = new Map(exercises.map((ex) => [ex.apiId, ex]));
    const alreadyReferencedIds = new Set(
      current.days.flatMap((d) => d.items.map((item) => item.exerciseApiId)),
    );

    const updatedAt = new Date().toISOString();
    const patch: Partial<WorkoutPlanDocument> = {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.description !== undefined ? { description: dto.description } : {}),
      ...(dto.goal !== undefined ? { goal: dto.goal } : {}),
      ...(dto.difficulty !== undefined ? { difficulty: dto.difficulty } : {}),
      ...(dto.durationWeeks !== undefined ? { durationWeeks: dto.durationWeeks } : {}),
      ...(dto.days !== undefined
        ? { days: this.normalizePlanDays(dto.days, exerciseMap, alreadyReferencedIds) }
        : {}),
      ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      updatedAt,
    };

    const updated = await this.runStoreCall(() =>
      this.contentStore.update<WorkoutPlanDocument>(
        creds,
        'workoutPlan',
        tenant.gymId,
        planId,
        patch,
      ),
    );
    if (!updated) {
      throw new NotFoundException('Workout plan not found.');
    }

    await this.recordAudit(tenant, 'WORKOUT_PLAN_UPDATED', 'WorkoutPlan', updated.apiId, {
      name: updated.name,
      dayCount: updated.days.length,
    });
    return this.toWorkoutPlanDetail(updated, exerciseMap);
  }

  async duplicateWorkoutPlan(
    tenant: AuthenticatedTenantContext,
    planId: string,
  ): Promise<WorkoutPlanDetailViewDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const [source, existingPlans, exercises] = await Promise.all([
      this.runStoreCall(() =>
        this.contentStore.get<WorkoutPlanDocument>(creds, 'workoutPlan', tenant.gymId, planId),
      ),
      this.fetchAllDocs<WorkoutPlanDocument>(creds, 'workoutPlan', tenant.gymId),
      this.fetchAllDocs<ExerciseDocument>(creds, 'exercise', tenant.gymId),
    ]);
    if (!source) {
      throw new NotFoundException('Workout plan not found.');
    }

    const existingNames = new Set(existingPlans.map((p) => p.name.trim().toLowerCase()));
    let copyName = `${source.name.trim()} (copy)`.slice(0, 120);
    if (existingNames.has(copyName.toLowerCase())) {
      let counter = 2;
      while (existingNames.has(`${source.name.trim()} (copy ${counter})`.slice(0, 120).toLowerCase())) {
        counter += 1;
      }
      copyName = `${source.name.trim()} (copy ${counter})`.slice(0, 120);
    }

    const now = new Date().toISOString();
    const copyDoc: WorkoutPlanDocument = {
      _type: 'workoutPlan',
      apiId: `workoutPlan.${randomUUID()}`,
      gymId: tenant.gymId,
      name: copyName,
      description: source.description ?? null,
      goal: source.goal,
      difficulty: source.difficulty,
      durationWeeks: source.durationWeeks,
      days: source.days.map((d) => ({
        label: d.label,
        items: d.items.map((item) => ({ ...item })),
      })),
      isActive: source.isActive,
      createdBy: tenant.userId,
      createdAt: now,
      updatedAt: now,
    };

    const created = await this.runStoreCall(() => this.contentStore.create(creds, copyDoc));
    await this.recordAudit(tenant, 'WORKOUT_PLAN_CREATED', 'WorkoutPlan', created.apiId, {
      name: created.name,
      duplicatedFrom: source.apiId,
    });
    const exerciseMap = new Map(exercises.map((ex) => [ex.apiId, ex]));
    return this.toWorkoutPlanDetail(created, exerciseMap);
  }

  async deleteWorkoutPlan(
    tenant: AuthenticatedTenantContext,
    planId: string,
  ): Promise<DeleteContentResponseDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const current = await this.runStoreCall(() =>
      this.contentStore.get<WorkoutPlanDocument>(creds, 'workoutPlan', tenant.gymId, planId),
    );
    if (!current) {
      throw new NotFoundException('Workout plan not found.');
    }

    const deleted = await this.runStoreCall(() =>
      this.contentStore.delete(creds, 'workoutPlan', tenant.gymId, planId),
    );
    if (!deleted) {
      throw new NotFoundException('Workout plan not found.');
    }

    await this.recordAudit(tenant, 'WORKOUT_PLAN_DELETED', 'WorkoutPlan', planId, {
      name: current.name,
    });
    return { deleted: true, apiId: planId };
  }

  // ==========================================
  // ANNOUNCEMENTS
  // ==========================================

  private async validateAnnouncementBranchScope(
    tenant: AuthenticatedTenantContext,
    requestedScope: string,
    existingScope?: string,
  ): Promise<string> {
    const cleanScope = requestedScope.trim();

    if (tenant.isBranchScoped) {
      if (existingScope && (existingScope === AnnouncementTarget.ALL || existingScope !== tenant.branchId)) {
        throw new ForbiddenException(
          'Only gym-wide roles can modify gym-wide announcements or announcements for other branches.',
        );
      }
      if (cleanScope !== tenant.branchId) {
        throw new ForbiddenException(
          'Branch-scoped managers can only create or manage announcements for their own branch.',
        );
      }
    }

    if (cleanScope !== AnnouncementTarget.ALL) {
      const branch = await this.prisma.runInTenant(
        { gymId: tenant.gymId, orgId: tenant.organizationId },
        async (tx) =>
          tx.branch.findUnique({
            where: { id: cleanScope },
            select: { id: true },
          }),
      );
      if (!branch) {
        throw new BadRequestException('Selected branch does not exist in this gym.');
      }
    }

    return cleanScope;
  }

  private normalizeDateWindow(startsAtIso: string, endsAtIso: string): { startsAt: string; endsAt: string } {
    const startMs = Date.parse(startsAtIso);
    const endMs = Date.parse(endsAtIso);
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
      throw new BadRequestException('Please enter valid start and end dates.');
    }
    if (endMs <= startMs) {
      throw new BadRequestException('End date must be after start date.');
    }
    return {
      startsAt: new Date(startMs).toISOString(),
      endsAt: new Date(endMs).toISOString(),
    };
  }

  async listAnnouncements(
    tenant: AuthenticatedTenantContext,
    query: QueryAnnouncementsDto,
  ): Promise<PaginatedAnnouncementsViewDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    let result: ContentListResult<AnnouncementDocument>;
    try {
      const creds = await this.resolveSanityCredentials(tenant);
      result = await this.runStoreCall(() =>
        this.contentStore.list<AnnouncementDocument>(creds, {
          docType: 'announcement',
          gymId: tenant.gymId,
          page,
          limit,
          search: query.search,
          type: query.type,
          branchScope: query.branchScope,
          isActive: query.isActive,
          currentOnly: query.current === true,
          callerBranchId: tenant.branchId,
          nowIso: new Date().toISOString(),
        }),
      );
    } catch (error) {
      // Dashboard home's ?current=true widget stays silently hidden when content tools
      // are not set up yet, avoiding unnecessary 422 console errors on normal dashboard loads.
      if (query.current === true && error instanceof UnprocessableEntityException) {
        return { items: [], total: 0, page, limit };
      }
      throw error;
    }

    const branchNames = await this.getBranchNameMap(tenant);
    return {
      items: result.items.map((doc) => this.toAnnouncementView(doc, branchNames)),
      total: result.total,
      page,
      limit,
    };
  }

  async getAnnouncement(
    tenant: AuthenticatedTenantContext,
    announcementId: string,
  ): Promise<AnnouncementViewDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const doc = await this.runStoreCall(() =>
      this.contentStore.get<AnnouncementDocument>(
        creds,
        'announcement',
        tenant.gymId,
        announcementId,
      ),
    );
    if (!doc) {
      throw new NotFoundException('Announcement not found.');
    }
    const branchNames = await this.getBranchNameMap(tenant);
    return this.toAnnouncementView(doc, branchNames);
  }

  async createAnnouncement(
    tenant: AuthenticatedTenantContext,
    dto: CreateAnnouncementDto,
  ): Promise<AnnouncementViewDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const branchScope = await this.validateAnnouncementBranchScope(tenant, dto.branchScope);
    const { startsAt, endsAt } = this.normalizeDateWindow(dto.startsAt, dto.endsAt);

    const now = new Date().toISOString();
    const doc: AnnouncementDocument = {
      _type: 'announcement',
      apiId: `announcement.${randomUUID()}`,
      gymId: tenant.gymId,
      title: dto.title,
      body: dto.body,
      type: dto.type,
      target: dto.target ?? AnnouncementTarget.ALL,
      branchScope,
      startsAt,
      endsAt,
      isPinned: dto.isPinned ?? false,
      isActive: dto.isActive ?? true,
      createdBy: tenant.userId,
      createdAt: now,
      updatedAt: now,
    };

    const created = await this.runStoreCall(() => this.contentStore.create(creds, doc));
    await this.recordAudit(tenant, 'ANNOUNCEMENT_CREATED', 'Announcement', created.apiId, {
      title: created.title,
      type: created.type,
      branchScope: created.branchScope,
    });
    const branchNames = await this.getBranchNameMap(tenant);
    return this.toAnnouncementView(created, branchNames);
  }

  async updateAnnouncement(
    tenant: AuthenticatedTenantContext,
    announcementId: string,
    dto: UpdateAnnouncementDto,
  ): Promise<AnnouncementViewDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const current = await this.runStoreCall(() =>
      this.contentStore.get<AnnouncementDocument>(
        creds,
        'announcement',
        tenant.gymId,
        announcementId,
      ),
    );
    if (!current) {
      throw new NotFoundException('Announcement not found.');
    }

    const targetBranchScope = dto.branchScope ?? current.branchScope;
    const branchScope = await this.validateAnnouncementBranchScope(
      tenant,
      targetBranchScope,
      current.branchScope,
    );

    const { startsAt, endsAt } = this.normalizeDateWindow(
      dto.startsAt ?? current.startsAt,
      dto.endsAt ?? current.endsAt,
    );

    const updatedAt = new Date().toISOString();
    const patch: Partial<AnnouncementDocument> = {
      ...(dto.title !== undefined ? { title: dto.title } : {}),
      ...(dto.body !== undefined ? { body: dto.body } : {}),
      ...(dto.type !== undefined ? { type: dto.type } : {}),
      ...(dto.target !== undefined ? { target: dto.target } : {}),
      branchScope,
      startsAt,
      endsAt,
      ...(dto.isPinned !== undefined ? { isPinned: dto.isPinned } : {}),
      ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      updatedAt,
    };

    const updated = await this.runStoreCall(() =>
      this.contentStore.update<AnnouncementDocument>(
        creds,
        'announcement',
        tenant.gymId,
        announcementId,
        patch,
      ),
    );
    if (!updated) {
      throw new NotFoundException('Announcement not found.');
    }

    await this.recordAudit(tenant, 'ANNOUNCEMENT_UPDATED', 'Announcement', updated.apiId, {
      title: updated.title,
      branchScope: updated.branchScope,
      isActive: updated.isActive,
    });
    const branchNames = await this.getBranchNameMap(tenant);
    return this.toAnnouncementView(updated, branchNames);
  }

  async deleteAnnouncement(
    tenant: AuthenticatedTenantContext,
    announcementId: string,
  ): Promise<DeleteContentResponseDto> {
    const creds = await this.resolveSanityCredentials(tenant);
    const current = await this.runStoreCall(() =>
      this.contentStore.get<AnnouncementDocument>(
        creds,
        'announcement',
        tenant.gymId,
        announcementId,
      ),
    );
    if (!current) {
      throw new NotFoundException('Announcement not found.');
    }

    if (
      tenant.isBranchScoped &&
      (current.branchScope === AnnouncementTarget.ALL || current.branchScope !== tenant.branchId)
    ) {
      throw new ForbiddenException(
        'Only gym-wide roles can delete gym-wide announcements or announcements for other branches.',
      );
    }

    const deleted = await this.runStoreCall(() =>
      this.contentStore.delete(creds, 'announcement', tenant.gymId, announcementId),
    );
    if (!deleted) {
      throw new NotFoundException('Announcement not found.');
    }

    await this.recordAudit(tenant, 'ANNOUNCEMENT_DELETED', 'Announcement', announcementId, {
      title: current.title,
      branchScope: current.branchScope,
    });
    return { deleted: true, apiId: announcementId };
  }
}

