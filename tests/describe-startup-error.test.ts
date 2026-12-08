import { describe, expect, it } from 'vitest';

import { ConfigError } from '../src/config.ts';
import { describeStartupError } from '../src/describe-startup-error.ts';
import { InvalidSkillGraphError } from '../src/domain/errors.ts';

const STACK_FRAME = /\n\s+at /;

describe('describeStartupError', () => {
  it('gives only the message of a configuration error, which the operator fixes in the environment', () => {
    const error = new ConfigError(['PORT: Too big']);

    expect(describeStartupError(error)).toBe('Invalid configuration: PORT: Too big');
  });

  it('gives only the message of a data-file error, even when it wraps a cause', () => {
    const error = new InvalidSkillGraphError(['cannot read skills.json'], {
      cause: new Error('ENOENT'),
    });

    expect(describeStartupError(error)).toBe('Invalid skill graph: cannot read skills.json');
  });

  it('gives the stack and the cause chain of any other error, which nobody can fix from its message', () => {
    const error = new Error('open failed', { cause: new Error('disk is full') });

    const description = describeStartupError(error);

    expect(description).toContain('open failed');
    expect(description).toContain('disk is full');
    expect(description).toMatch(STACK_FRAME);
  });

  it('gives the text of a thrown value that is not an error', () => {
    expect(describeStartupError('boom')).toBe('boom');
  });
});
