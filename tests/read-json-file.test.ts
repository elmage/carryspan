import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readJsonFile } from '../src/read-json-file.ts';

// The error class of one data file: the reader must throw what the factory builds.
class FileProblemError extends Error {}

const createError = (issues: readonly string[]): Error => new FileProblemError(issues.join('; '));

describe('readJsonFile', () => {
  let directory: string;
  let path: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'carryspan-json-'));
    path = join(directory, 'data.json');
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('returns the parsed content of a JSON file', () => {
    writeFileSync(path, JSON.stringify({ version: 1, names: ['a', 'b'] }));

    expect(readJsonFile(path, createError)).toEqual({ version: 1, names: ['a', 'b'] });
  });

  it('throws the error of the factory, naming the path, when the file cannot be read', () => {
    const run = (): unknown => readJsonFile(path, createError);

    expect(run).toThrow(FileProblemError);
    expect(run).toThrow(`cannot read ${path}`);
  });

  it('throws the error of the factory, naming the path, when the file is not JSON', () => {
    writeFileSync(path, '{ not json');
    const run = (): unknown => readJsonFile(path, createError);

    expect(run).toThrow(FileProblemError);
    expect(run).toThrow(`${path} is not valid JSON`);
  });
});
