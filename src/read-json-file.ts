import { readFileSync } from 'node:fs';

import type { IssuesErrorFactory } from './domain/errors.ts';

// The file reading lives outside src/domain, which may not touch the file system. It is
// synchronous on purpose: it runs once, before the server listens, and a bad file must stop
// start-up. A read or parse failure goes through the error factory of the caller, so each data
// file fails with the error class of its own, and the message names the path to fix.
export function readJsonFile(path: string, createError: IssuesErrorFactory): unknown {
  return parseJson(path, readText(path, createError), createError);
}

function readText(path: string, createError: IssuesErrorFactory): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error: unknown) {
    throw createError([`cannot read ${path}: ${describeError(error)}`], { cause: error });
  }
}

function parseJson(path: string, text: string, createError: IssuesErrorFactory): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error: unknown) {
    throw createError([`${path} is not valid JSON: ${describeError(error)}`], { cause: error });
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
