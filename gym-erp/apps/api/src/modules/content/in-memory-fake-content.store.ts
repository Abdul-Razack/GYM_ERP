import { Injectable } from '@nestjs/common';
import {
  AnnouncementDocument,
  ContentConnectionBrokenError,
  ContentDocType,
  ContentDocumentBase,
  ContentListOptions,
  ContentListResult,
  ContentStore,
  ContentUpstreamError,
  ExerciseDocument,
  SanityConnectionCredentials,
  WorkoutPlanDocument,
} from './content-store.interface';
import { buildSanityListGroq } from './sanity-content.store';

/**
 * In-memory fake ContentStore for unit, integration, and Playwright tests.
 * Never enabled in production (guarded by validateFakeContentStoreStartup).
 */
@Injectable()
export class InMemoryFakeContentStore implements ContentStore {
  private readonly docsByDataset = new Map<string, Map<string, ContentDocumentBase>>();

  private getDatasetBucket(creds: SanityConnectionCredentials): Map<string, ContentDocumentBase> {
    const project = creds.projectId.trim();
    const dataset = (creds.dataset || 'production').trim();
    if (!project || creds.apiKey.includes('fail-auth') || project.includes('fail-auth')) {
      throw new ContentConnectionBrokenError('Content credentials are invalid.');
    }
    if (creds.apiKey.includes('fail-upstream') || project.includes('fail-upstream')) {
      throw new ContentUpstreamError('Simulated content service outage.');
    }
    const key = `${project}:${dataset}`;
    let bucket = this.docsByDataset.get(key);
    if (!bucket) {
      bucket = new Map<string, ContentDocumentBase>();
      this.docsByDataset.set(key, bucket);
    }
    return bucket;
  }

  clear(): void {
    this.docsByDataset.clear();
  }

  async list<T extends ContentDocumentBase>(
    creds: SanityConnectionCredentials,
    options: ContentListOptions,
  ): Promise<ContentListResult<T>> {
    const bucket = this.getDatasetBucket(creds);
    const built = buildSanityListGroq(options);
    const search = options.search?.trim().toLowerCase() ?? '';
    const nowIso = options.nowIso ?? new Date().toISOString();

    const filtered: ContentDocumentBase[] = [];
    for (const doc of bucket.values()) {
      if (doc._type !== options.docType || doc.gymId !== options.gymId) {
        continue;
      }

      if (doc._type === 'exercise') {
        const ex = doc as ExerciseDocument;
        if (options.isActive !== undefined && ex.isActive !== options.isActive) continue;
        if (options.muscleGroup && ex.muscleGroup !== options.muscleGroup) continue;
        if (options.difficulty && ex.difficulty !== options.difficulty) continue;
        if (search) {
          const hay = `${ex.name} ${ex.description ?? ''} ${ex.equipment ?? ''}`.toLowerCase();
          if (!hay.includes(search)) continue;
        }
      } else if (doc._type === 'workoutPlan') {
        const wp = doc as WorkoutPlanDocument;
        if (options.isActive !== undefined && wp.isActive !== options.isActive) continue;
        if (options.goal && wp.goal !== options.goal) continue;
        if (options.difficulty && wp.difficulty !== options.difficulty) continue;
        if (search) {
          const hay = `${wp.name} ${wp.description ?? ''}`.toLowerCase();
          if (!hay.includes(search)) continue;
        }
      } else if (doc._type === 'announcement') {
        const ann = doc as AnnouncementDocument;
        if (options.isActive !== undefined && ann.isActive !== options.isActive) continue;
        if (options.type && ann.type !== options.type) continue;
        if (options.branchScope && ann.branchScope !== options.branchScope) continue;
        if (options.currentOnly) {
          if (!ann.isActive) continue;
          if (ann.startsAt > nowIso || ann.endsAt < nowIso) continue;
          if (
            options.callerBranchId &&
            ann.branchScope !== 'ALL' &&
            ann.branchScope !== options.callerBranchId
          ) {
            continue;
          }
        }
        if (search) {
          const hay = `${ann.title} ${ann.body}`.toLowerCase();
          if (!hay.includes(search)) continue;
        }
      }

      filtered.push(doc);
    }

    filtered.sort((a, b) => {
      if (options.docType === 'announcement') {
        const pinA = (a as AnnouncementDocument).isPinned ? 1 : 0;
        const pinB = (b as AnnouncementDocument).isPinned ? 1 : 0;
        if (pinA !== pinB) return pinB - pinA;
      }
      return b.updatedAt.localeCompare(a.updatedAt);
    });

    const offset = Math.max(0, (options.page - 1) * options.limit);
    const items = filtered.slice(offset, offset + options.limit).map((item) => structuredClone(item) as T);
    return {
      items,
      total: filtered.length,
      groqQuery: built.query,
    };
  }

  async get<T extends ContentDocumentBase>(
    creds: SanityConnectionCredentials,
    docType: ContentDocType,
    gymId: string,
    apiId: string,
  ): Promise<T | null> {
    const bucket = this.getDatasetBucket(creds);
    const doc = bucket.get(apiId);
    if (!doc || doc._type !== docType || doc.gymId !== gymId) {
      return null;
    }
    return structuredClone(doc) as T;
  }

  async create<T extends ContentDocumentBase>(
    creds: SanityConnectionCredentials,
    document: T,
  ): Promise<T> {
    const bucket = this.getDatasetBucket(creds);
    const stored = structuredClone({
      ...document,
      _id: document.apiId,
      _rev: 'rev-1',
    });
    bucket.set(stored.apiId, stored);
    return structuredClone(stored);
  }

  async update<T extends ContentDocumentBase>(
    creds: SanityConnectionCredentials,
    docType: ContentDocType,
    gymId: string,
    apiId: string,
    patch: Partial<T>,
  ): Promise<T | null> {
    const bucket = this.getDatasetBucket(creds);
    const existing = bucket.get(apiId);
    if (!existing || existing._type !== docType || existing.gymId !== gymId) {
      return null;
    }
    const { _id: _omitId, _type: _omitType, apiId: _omitApiId, gymId: _omitGymId, ...safePatch } =
      patch;
    void _omitId;
    void _omitType;
    void _omitApiId;
    void _omitGymId;

    const updated = structuredClone({
      ...existing,
      ...safePatch,
      _rev: `rev-${Date.now()}`,
    }) as T;
    bucket.set(apiId, updated);
    return structuredClone(updated);
  }

  async delete(
    creds: SanityConnectionCredentials,
    docType: ContentDocType,
    gymId: string,
    apiId: string,
  ): Promise<boolean> {
    const bucket = this.getDatasetBucket(creds);
    const existing = bucket.get(apiId);
    if (!existing || existing._type !== docType || existing.gymId !== gymId) {
      return false;
    }
    bucket.delete(apiId);
    return true;
  }
}

