import { WorkoutDifficulty } from '@gym-erp/shared';
import {
  ContentConnectionBrokenError,
  ContentUpstreamError,
  ExerciseDocument,
  SanityConnectionCredentials,
} from '../src/modules/content/content-store.interface';
import {
  buildSanityListGroq,
  SanityContentStore,
} from '../src/modules/content/sanity-content.store';

describe('SanityContentStore unit tests (mocked fetch)', () => {
  const store = new SanityContentStore();
  const validCreds: SanityConnectionCredentials = {
    projectId: 'proj-gym-01',
    dataset: 'production',
    apiKey: 'sk_sanity_secret_token_abcdefghijklmnopqrstuvwxyz',
  };

  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('builds parameterized GROQ list queries that always filter by _type and gymId', () => {
    const built = buildSanityListGroq({
      docType: 'exercise',
      gymId: 'gym-alpha-123',
      page: 2,
      limit: 10,
      search: 'press',
      muscleGroup: 'CHEST',
      difficulty: WorkoutDifficulty.INTERMEDIATE,
      isActive: true,
    });

    expect(built.query).toContain('_type == $docType && gymId == $gymId');
    expect(built.query).toContain('count(*[_type == $docType && gymId == $gymId');
    expect(built.query).toContain('[$offset...$end]');
    expect(built.params).toMatchObject({
      docType: 'exercise',
      gymId: 'gym-alpha-123',
      isActive: true,
      muscleGroup: 'CHEST',
      difficulty: WorkoutDifficulty.INTERMEDIATE,
      searchPattern: '*press*',
      offset: 10,
      end: 20,
    });
  });

  it('builds announcement currentOnly GROQ query with branch scope + date window + gymId', () => {
    const built = buildSanityListGroq({
      docType: 'announcement',
      gymId: 'gym-alpha-123',
      page: 1,
      limit: 3,
      currentOnly: true,
      callerBranchId: 'branch-1',
      nowIso: '2026-11-27T12:00:00.000Z',
    });

    expect(built.query).toContain('_type == $docType && gymId == $gymId');
    expect(built.query).toContain('isActive == true && startsAt <= $nowIso && endsAt >= $nowIso');
    expect(built.query).toContain('(branchScope == "ALL" || branchScope == $callerBranchId)');
    expect(built.params.callerBranchId).toBe('branch-1');
  });

  it('blocks SSRF / malformed projectId and dataset values', () => {
    expect(() =>
      store.buildSanityEndpointUrl(
        { ...validCreds, projectId: 'evil.com/path' },
        'query',
      ),
    ).toThrow(ContentConnectionBrokenError);

    expect(() =>
      store.buildSanityEndpointUrl(
        { ...validCreds, projectId: 'user@evil.com' },
        'mutate',
      ),
    ).toThrow(ContentConnectionBrokenError);

    expect(() =>
      store.buildSanityEndpointUrl(
        { ...validCreds, dataset: 'prod?foo=bar' },
        'query',
      ),
    ).toThrow(ContentConnectionBrokenError);
  });

  it('uses pinned Sanity HTTPS origin, redirect:manual, timeout signal, Bearer header, and gymId filtering', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const sampleDoc: ExerciseDocument = {
      _id: 'exercise.111',
      _rev: 'rev-1',
      _type: 'exercise',
      apiId: 'exercise.111',
      gymId: 'gym-alpha',
      name: 'Barbell Squat',
      description: null,
      muscleGroup: 'LEGS',
      equipment: 'Barbell',
      difficulty: WorkoutDifficulty.BEGINNER,
      videoUrl: null,
      instructions: null,
      isActive: true,
      createdBy: 'user-1',
      createdAt: '2026-11-27T10:00:00.000Z',
      updatedAt: '2026-11-27T10:00:00.000Z',
    };

    globalThis.fetch = (async (input: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, init });
      if (url.includes('/data/mutate/')) {
        return new Response(JSON.stringify({ results: [{ document: sampleDoc }] }), { status: 200 });
      }
      if (url.includes('apiId')) {
        return new Response(JSON.stringify({ result: sampleDoc }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          result: {
            items: [
              sampleDoc,
              { ...sampleDoc, apiId: 'exercise.leak', gymId: 'gym-other' },
            ],
            total: 1,
          },
        }),
        { status: 200 },
      );
    }) as typeof globalThis.fetch;

    const listRes = await store.list<ExerciseDocument>(validCreds, {
      docType: 'exercise',
      gymId: 'gym-alpha',
      page: 1,
      limit: 20,
    });
    expect(listRes.items).toHaveLength(1);
    expect(listRes.items[0].apiId).toBe('exercise.111');
    expect(listRes.groqQuery).toContain('gymId == $gymId');

    expect(calls[0].url).toMatch(/^https:\/\/proj-gym-01\.api\.sanity\.io\/v2021-06-07\/data\/query\/production\?/);
    expect(calls[0].init?.method).toBe('GET');
    expect(calls[0].init?.redirect).toBe('manual');
    expect(calls[0].init?.signal).toBeDefined();
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${validCreds.apiKey}`,
    );

    const created = await store.create(validCreds, sampleDoc);
    expect(created.apiId).toBe('exercise.111');
    expect(calls[1].url).toBe(
      'https://proj-gym-01.api.sanity.io/v2021-06-07/data/mutate/production?returnDocuments=true&visibility=sync',
    );
    expect(calls[1].init?.method).toBe('POST');

    const updated = await store.update<ExerciseDocument>(
      validCreds,
      'exercise',
      'gym-alpha',
      'exercise.111',
      { name: 'Front Squat' },
    );
    expect(updated?.apiId).toBe('exercise.111');

    const deleted = await store.delete(validCreds, 'exercise', 'gym-alpha', 'exercise.111');
    expect(deleted).toBe(true);
  });

  it('prevents cross-gym read, update, or delete when Sanity returns null for mismatched gymId', async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (input: Parameters<typeof globalThis.fetch>[0]) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push(url);
      return new Response(JSON.stringify({ result: null }), { status: 200 });
    }) as typeof globalThis.fetch;

    expect(await store.get(validCreds, 'exercise', 'gym-b', 'exercise.111')).toBeNull();
    expect(
      await store.update<ExerciseDocument>(validCreds, 'exercise', 'gym-b', 'exercise.111', {
        name: 'Hijack',
      }),
    ).toBeNull();
    expect(await store.delete(validCreds, 'exercise', 'gym-b', 'exercise.111')).toBe(false);
    expect(calls.every((u) => u.includes('/data/query/'))).toBe(true);
  });

  it('maps HTTP redirects, 5xx/network failures, and 401/403 without leaking token or projectId', async () => {
    globalThis.fetch = (async () =>
      new Response(null, { status: 302, headers: { location: 'https://evil.example/' } })) as typeof globalThis.fetch;
    await expect(
      store.list(validCreds, { docType: 'exercise', gymId: 'gym-a', page: 1, limit: 1 }),
    ).rejects.toThrow(ContentUpstreamError);

    globalThis.fetch = (async () => new Response('unauthorized', { status: 401 })) as typeof globalThis.fetch;
    await expect(
      store.list(validCreds, { docType: 'exercise', gymId: 'gym-a', page: 1, limit: 1 }),
    ).rejects.toThrow(ContentConnectionBrokenError);

    globalThis.fetch = (async () => {
      throw new Error(
        `connect error https://${validCreds.projectId}.api.sanity.io Bearer ${validCreds.apiKey} dataset ${validCreds.dataset}`,
      );
    }) as typeof globalThis.fetch;

    try {
      await store.list(validCreds, { docType: 'exercise', gymId: 'gym-a', page: 1, limit: 1 });
      fail('Expected ContentUpstreamError');
    } catch (err) {
      expect(err).toBeInstanceOf(ContentUpstreamError);
      const msg = (err as ContentUpstreamError).sanitizedReason;
      expect(msg).not.toContain(validCreds.apiKey);
      expect(msg).not.toContain(validCreds.projectId);
      expect(msg).not.toContain(validCreds.dataset);
    }
  });
});

