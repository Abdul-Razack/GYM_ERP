import { Injectable } from '@nestjs/common';
import { sanitizeVendorError } from '../providers/vendor-verifier.service';
import {
  ContentConnectionBrokenError,
  ContentDocType,
  ContentDocumentBase,
  ContentListOptions,
  ContentListResult,
  ContentStore,
  ContentUpstreamError,
  SanityConnectionCredentials,
} from './content-store.interface';

const SANITY_API_VERSION = 'v2021-06-07';
const REQUEST_TIMEOUT_MS = 8000;
const PROJECT_ID_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])$/i;
const DATASET_REGEX = /^[a-z0-9_-]{1,64}$/;

export interface BuiltGroqQuery {
  query: string;
  params: Record<string, string | number | boolean>;
}

export function sanitizeContentError(
  rawMessage: string,
  creds?: Partial<SanityConnectionCredentials>,
): string {
  let cleaned = sanitizeVendorError(rawMessage, creds?.apiKey);
  if (creds?.projectId) {
    cleaned = cleaned.split(creds.projectId).join('[REDACTED_PROJECT]');
    cleaned = cleaned.split(creds.projectId.toLowerCase()).join('[REDACTED_PROJECT]');
  }
  if (creds?.dataset) {
    cleaned = cleaned.split(creds.dataset).join('[REDACTED_DATASET]');
  }
  return cleaned.slice(0, 240);
}

export function buildSanityListGroq(options: ContentListOptions): BuiltGroqQuery {
  const conditions: string[] = ['_type == $docType', 'gymId == $gymId'];
  const params: Record<string, string | number | boolean> = {
    docType: options.docType,
    gymId: options.gymId,
  };

  if (options.isActive !== undefined) {
    conditions.push('isActive == $isActive');
    params.isActive = options.isActive;
  }
  if (options.muscleGroup) {
    conditions.push('muscleGroup == $muscleGroup');
    params.muscleGroup = options.muscleGroup;
  }
  if (options.difficulty) {
    conditions.push('difficulty == $difficulty');
    params.difficulty = options.difficulty;
  }
  if (options.goal) {
    conditions.push('goal == $goal');
    params.goal = options.goal;
  }
  if (options.type) {
    conditions.push('type == $type');
    params.type = options.type;
  }
  if (options.branchScope) {
    conditions.push('branchScope == $branchScope');
    params.branchScope = options.branchScope;
  }

  if (options.currentOnly) {
    conditions.push('isActive == true');
    conditions.push('startsAt <= $nowIso');
    conditions.push('endsAt >= $nowIso');
    params.nowIso = options.nowIso ?? new Date().toISOString();
    if (options.callerBranchId) {
      conditions.push('(branchScope == "ALL" || branchScope == $callerBranchId)');
      params.callerBranchId = options.callerBranchId;
    }
  }

  if (options.search?.trim()) {
    const cleanSearch = options.search.replace(/[*\\"]/g, ' ').trim();
    if (cleanSearch) {
      params.searchPattern = `*${cleanSearch}*`;
      if (options.docType === 'announcement') {
        conditions.push('(title match $searchPattern || body match $searchPattern)');
      } else {
        conditions.push(
          '(name match $searchPattern || coalesce(description, "") match $searchPattern)',
        );
      }
    }
  }

  const offset = Math.max(0, (options.page - 1) * options.limit);
  const end = offset + options.limit;
  params.offset = offset;
  params.end = end;

  const filterExpr = conditions.join(' && ');
  const orderExpr =
    options.docType === 'announcement'
      ? 'order(isPinned desc, updatedAt desc)'
      : 'order(updatedAt desc)';

  return {
    query: `{ "items": *[${filterExpr}] | ${orderExpr} [$offset...$end], "total": count(*[${filterExpr}]) }`,
    params,
  };
}

export function buildSanityGetGroq(): string {
  return '*[_type == $docType && gymId == $gymId && apiId == $apiId][0]';
}

@Injectable()
export class SanityContentStore implements ContentStore {
  buildSanityEndpointUrl(
    creds: SanityConnectionCredentials,
    endpoint: 'query' | 'mutate',
    searchParams?: Record<string, string>,
  ): URL {
    const cleanProject = creds.projectId.trim();
    const cleanDataset = (creds.dataset || 'production').trim();

    if (!PROJECT_ID_REGEX.test(cleanProject)) {
      throw new ContentConnectionBrokenError('Invalid content project identifier.');
    }
    if (!DATASET_REGEX.test(cleanDataset)) {
      throw new ContentConnectionBrokenError('Invalid content dataset name.');
    }

    const expectedOrigin = `https://${cleanProject.toLowerCase()}.api.sanity.io`;
    const urlStr = `${expectedOrigin}/${SANITY_API_VERSION}/data/${endpoint}/${encodeURIComponent(cleanDataset)}`;
    const parsed = new URL(urlStr);

    if (
      parsed.protocol !== 'https:' ||
      parsed.origin !== expectedOrigin ||
      !parsed.hostname.endsWith('.api.sanity.io') ||
      parsed.username ||
      parsed.password
    ) {
      throw new ContentUpstreamError('Refusing outbound request outside pinned content origin.');
    }

    if (searchParams) {
      for (const [key, val] of Object.entries(searchParams)) {
        parsed.searchParams.set(key, val);
      }
    }
    return parsed;
  }

  private async executeSanityRequest<TResponse>(
    creds: SanityConnectionCredentials,
    url: URL,
    init: { method: 'GET' | 'POST'; body?: string },
  ): Promise<TResponse> {
    if (!creds.apiKey || creds.apiKey.trim().length === 0) {
      throw new ContentConnectionBrokenError('Content credentials are missing.');
    }

    let response: Response;
    try {
      response = await fetch(url.toString(), {
        method: init.method,
        headers: {
          Authorization: `Bearer ${creds.apiKey}`,
          Accept: 'application/json',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(init.body ? { body: init.body } : {}),
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new ContentUpstreamError(
        sanitizeContentError(`Content service network error: ${msg}`, creds),
      );
    }

    if (response.status >= 300 && response.status < 400) {
      throw new ContentUpstreamError(
        `Content service attempted unexpected redirect (${response.status}); blocked.`,
      );
    }

    if (response.status === 401 || response.status === 403 || response.status === 404) {
      throw new ContentConnectionBrokenError(
        `Content service rejected credentials or workspace (${response.status}).`,
      );
    }

    if (!response.ok) {
      throw new ContentUpstreamError(`Content service returned HTTP ${response.status}.`);
    }

    try {
      return (await response.json()) as TResponse;
    } catch {
      throw new ContentUpstreamError('Content service returned an invalid response.');
    }
  }

  async list<T extends ContentDocumentBase>(
    creds: SanityConnectionCredentials,
    options: ContentListOptions,
  ): Promise<ContentListResult<T>> {
    const built = buildSanityListGroq(options);
    const searchParams: Record<string, string> = { query: built.query };
    for (const [k, v] of Object.entries(built.params)) {
      searchParams[`$${k}`] = JSON.stringify(v);
    }

    const url = this.buildSanityEndpointUrl(creds, 'query', searchParams);
    const json = await this.executeSanityRequest<{
      result?: { items?: T[]; total?: number } | null;
    }>(creds, url, { method: 'GET' });

    const items = (json.result?.items ?? []).filter((doc) => doc.gymId === options.gymId);
    const total = typeof json.result?.total === 'number' ? json.result.total : items.length;
    return { items, total, groqQuery: built.query };
  }

  async get<T extends ContentDocumentBase>(
    creds: SanityConnectionCredentials,
    docType: ContentDocType,
    gymId: string,
    apiId: string,
  ): Promise<T | null> {
    const query = buildSanityGetGroq();
    const url = this.buildSanityEndpointUrl(creds, 'query', {
      query,
      $docType: JSON.stringify(docType),
      $gymId: JSON.stringify(gymId),
      $apiId: JSON.stringify(apiId),
    });

    const json = await this.executeSanityRequest<{ result?: T | null }>(creds, url, {
      method: 'GET',
    });
    const doc = json.result ?? null;
    if (!doc || doc.gymId !== gymId || doc._type !== docType) {
      return null;
    }
    return doc;
  }

  async create<T extends ContentDocumentBase>(
    creds: SanityConnectionCredentials,
    document: T,
  ): Promise<T> {
    const url = this.buildSanityEndpointUrl(creds, 'mutate', {
      returnDocuments: 'true',
      visibility: 'sync',
    });

    const payload = {
      mutations: [
        {
          create: {
            ...document,
            _id: document.apiId,
          },
        },
      ],
    };

    const json = await this.executeSanityRequest<{
      results?: Array<{ document?: T }>;
    }>(creds, url, {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    const created = json.results?.[0]?.document ?? { ...document, _id: document.apiId };
    if (created.gymId !== document.gymId) {
      throw new ContentUpstreamError('Content tenant mismatch detected on create.');
    }
    return created;
  }

  async update<T extends ContentDocumentBase>(
    creds: SanityConnectionCredentials,
    docType: ContentDocType,
    gymId: string,
    apiId: string,
    patch: Partial<T>,
  ): Promise<T | null> {
    const existing = await this.get<T>(creds, docType, gymId, apiId);
    if (!existing) {
      return null;
    }

    const url = this.buildSanityEndpointUrl(creds, 'mutate', {
      returnDocuments: 'true',
      visibility: 'sync',
    });

    const { _id: _omitId, _type: _omitType, apiId: _omitApiId, gymId: _omitGymId, ...safePatch } =
      patch;
    void _omitId;
    void _omitType;
    void _omitApiId;
    void _omitGymId;

    const payload = {
      mutations: [
        {
          patch: {
            id: existing._id ?? existing.apiId,
            ...(existing._rev ? { ifRevisionID: existing._rev } : {}),
            set: safePatch,
          },
        },
      ],
    };

    const json = await this.executeSanityRequest<{
      results?: Array<{ document?: T }>;
    }>(creds, url, {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    const updated = json.results?.[0]?.document ?? ({ ...existing, ...safePatch } as T);
    if (updated.gymId !== gymId) {
      throw new ContentUpstreamError('Content tenant mismatch detected on update.');
    }
    return updated;
  }

  async delete(
    creds: SanityConnectionCredentials,
    docType: ContentDocType,
    gymId: string,
    apiId: string,
  ): Promise<boolean> {
    const existing = await this.get(creds, docType, gymId, apiId);
    if (!existing) {
      return false;
    }

    const url = this.buildSanityEndpointUrl(creds, 'mutate', {
      visibility: 'sync',
    });

    const payload = {
      mutations: [
        {
          delete: {
            id: existing._id ?? existing.apiId,
            ...(existing._rev ? { ifRevisionID: existing._rev } : {}),
          },
        },
      ],
    };

    await this.executeSanityRequest<unknown>(creds, url, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return true;
  }
}

