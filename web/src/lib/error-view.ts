import { ApiError } from './api-error.ts';
import { describeFailure } from './describe-failure.ts';

export interface ErrorView {
  readonly message: string;
  readonly issues: readonly string[];
}

// What the error banner shows for anything a handler caught: the message, plus the list of
// problems when the API sent one.
export function toErrorView(error: unknown): ErrorView {
  return {
    message: describeFailure(error),
    issues: error instanceof ApiError ? error.issues : [],
  };
}
