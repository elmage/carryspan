import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../web/src/lib/api-error.ts';
import { toErrorView } from '../../../web/src/lib/error-view.ts';

describe('toErrorView', () => {
  it('keeps the message and the issues of an API error', () => {
    const error = new ApiError('api-error', 'Invalid request', {
      status: 400,
      code: 'invalid-request',
      issues: ['dailyMinutes: Too small', 'goal.text: Too short'],
    });

    expect(toErrorView(error)).toEqual({
      message: 'Invalid request',
      issues: ['dailyMinutes: Too small', 'goal.text: Too short'],
    });
  });

  it('gives an error without issues an empty list', () => {
    const error = new ApiError('unreachable', 'could not reach the API at /skill-profiles');

    expect(toErrorView(error)).toEqual({
      message: 'could not reach the API at /skill-profiles',
      issues: [],
    });
  });

  it('shows the message of a plain Error', () => {
    expect(toErrorView(new Error('boom'))).toEqual({ message: 'boom', issues: [] });
  });

  it('falls back to a generic text for a value that is not an Error', () => {
    expect(toErrorView('boom')).toEqual({ message: 'unknown error', issues: [] });
  });
});
