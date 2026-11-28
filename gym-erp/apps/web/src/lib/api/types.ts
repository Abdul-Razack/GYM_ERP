import type { components, paths } from './schema';

export type ApiSchemas = components['schemas'];
export type ApiPaths = paths;
export type HttpMethod = 'get' | 'post' | 'patch' | 'put' | 'delete';

type SuccessStatus = 200 | 201;

type OperationFor<P extends keyof ApiPaths, M extends HttpMethod> =
  ApiPaths[P] extends Record<M, infer Op> ? Exclude<Op, never | undefined> : never;

export type ApiResponse<P extends keyof ApiPaths, M extends HttpMethod = 'get'> =
  OperationFor<P, M> extends { responses: infer R }
    ? {
        [S in keyof R & SuccessStatus]: R[S] extends {
          content: { 'application/json': infer Body };
        }
          ? Body
          : never;
      }[keyof R & SuccessStatus]
    : never;

export type ApiQuery<P extends keyof ApiPaths, M extends HttpMethod = 'get'> =
  OperationFor<P, M> extends { parameters: { query?: infer Q } }
    ? NonNullable<Q>
    : Record<string, string | number | boolean | undefined>;

export type ApiPathParams<P extends keyof ApiPaths, M extends HttpMethod = 'get'> =
  OperationFor<P, M> extends { parameters: { path: infer PathParams } }
    ? PathParams
    : undefined;

export type ApiRequestBody<P extends keyof ApiPaths, M extends HttpMethod = 'post'> =
  OperationFor<P, M> extends {
    requestBody: { content: { 'application/json': infer Body } };
  }
    ? Body
    : never;

export function buildApiPath(template: string, params?: Record<string, string>): string {
  if (!params) return template;
  let resolved = template;
  for (const [key, value] of Object.entries(params)) {
    resolved = resolved.replace(`{${key}}`, encodeURIComponent(value));
  }
  return resolved;
}

