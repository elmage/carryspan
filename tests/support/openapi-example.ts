interface SpecMedia {
  readonly example?: unknown;
  // Several examples become a map from the name of an example to its value.
  readonly examples?: Record<string, { readonly value?: unknown }>;
}

interface SpecParameter {
  readonly name?: string;
  readonly in?: string;
  readonly required?: boolean;
  readonly schema?: { readonly enum?: readonly string[] };
}

interface SpecOperation {
  readonly requestBody?: { readonly content?: Record<string, SpecMedia> };
  readonly parameters?: readonly SpecParameter[];
  readonly responses?: Record<string, { readonly content?: Record<string, SpecMedia> } | undefined>;
}

export interface Spec {
  readonly paths?: Record<string, Record<string, SpecOperation> | undefined>;
}

// The goal-mapping route as the OpenAPI document names it, with the id as a path parameter.
export const GOAL_MAPPING_PATH = '/skill-profiles/{id}/goal-mapping';

// The example responses that /docs shows for a GET route: its one example, or the values of its
// several. Empty when there is none, so the test that expects one fails on its assertion.
export function responseExamples(spec: Spec, path: string, status: string): unknown[] {
  const media = spec.paths?.[path]?.get?.responses?.[status]?.content?.['application/json'];
  if (media?.example !== undefined) return [media.example];
  return Object.values(media?.examples ?? {}).map(({ value }) => value);
}

// The example request body that /docs shows for a POST route. Fails with a clear message when
// the spec has none, instead of casting an unknown value.
export function exampleBody(spec: Spec, path: string): object {
  const example = spec.paths?.[path]?.post?.requestBody?.content?.['application/json']?.example;
  if (typeof example !== 'object' || example === null) {
    throw new Error(`the OpenAPI document has no example request body for POST ${path}`);
  }
  return example;
}
