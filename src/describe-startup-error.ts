import { inspect } from 'node:util';

import { ConfigError } from './config.ts';
import { IssuesError } from './domain/errors.ts';

// An operator fixes a configuration error or a broken data file from its message alone, and a
// stack would only bury it. Any other failure is a bug or a broken machine, and there the stack
// and the cause chain are all there is to go on, so inspect prints them both.
export function describeStartupError(error: unknown): string {
  if (error instanceof ConfigError || error instanceof IssuesError) {
    return error.message;
  }
  if (error instanceof Error) {
    return inspect(error);
  }
  return String(error);
}
