import type { ErrorResponseBody } from '../../../src/http/schemas/error.ts';

// unreachable: no answer at all. api-error: the API answered with a non-2xx status.
// bad-body: a 2xx answer that is not the contract.
export type ApiFailureReason = 'unreachable' | 'api-error' | 'bad-body';

interface ApiErrorDetails {
  readonly status?: number;
  readonly code?: ErrorResponseBody['code'];
  readonly issues?: readonly string[];
  readonly cause?: unknown;
}

export class ApiError extends Error {
  readonly reason: ApiFailureReason;
  // Set when the API answered, whatever the reason.
  readonly status: number | undefined;
  // Set only when the error body matched the API's error contract.
  readonly code: ErrorResponseBody['code'] | undefined;
  readonly issues: readonly string[];

  constructor(reason: ApiFailureReason, message: string, details: ApiErrorDetails = {}) {
    super(message, 'cause' in details ? { cause: details.cause } : undefined);
    this.name = 'ApiError';
    this.reason = reason;
    this.status = details.status;
    this.code = details.code;
    this.issues = details.issues ?? [];
  }
}
