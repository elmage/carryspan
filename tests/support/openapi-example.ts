interface SpecOperation {
  readonly requestBody?: {
    readonly content?: Record<string, { readonly example?: unknown }>;
  };
}

export interface Spec {
  readonly paths?: Record<string, Record<string, SpecOperation> | undefined>;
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
