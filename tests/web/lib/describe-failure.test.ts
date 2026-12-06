import { describe, expect, it } from 'vitest';

import { describeFailure } from '../../../web/src/lib/describe-failure.ts';

describe('describeFailure', () => {
  it('returns the message of an Error', () => {
    expect(describeFailure(new Error('could not reach the API at /health'))).toBe(
      'could not reach the API at /health',
    );
  });

  it('falls back to a generic text for a value that is not an Error', () => {
    expect(describeFailure('boom')).toBe('unknown error');
    expect(describeFailure(undefined)).toBe('unknown error');
  });
});
