import { describe, expect, it } from 'vitest';
import { createFaultFetch } from './fault-fetch.ts';

const MESSAGES_URL = 'https://api.example.test/v1/messages';

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  const parsed: unknown = JSON.parse(text);
  return parsed;
}

async function settleWith(promise: Promise<Response>): Promise<unknown> {
  return promise.then(
    (response) => response,
    (error: unknown) => error,
  );
}

describe('createFaultFetch', () => {
  describe('message', () => {
    it('answers 200 with an Anthropic message that carries the text', async () => {
      const faultFetch = createFaultFetch({ kind: 'message', text: '{"templateId":null}' });

      const response = await faultFetch.fetch(MESSAGES_URL, { method: 'POST' });

      expect(response.status).toBe(200);
      expect(response.headers.get('request-id')).toBe('req_fault_message');
      expect(await readJson(response)).toEqual({
        id: 'msg_fault',
        type: 'message',
        role: 'assistant',
        model: 'fault-model',
        content: [{ type: 'text', text: '{"templateId":null}' }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1_200, output_tokens: 80 },
      });
    });

    it('lets a test choose the stop reason and the request id', async () => {
      const faultFetch = createFaultFetch({
        kind: 'message',
        text: '',
        stopReason: 'refusal',
        requestId: 'req_chosen',
      });

      const response = await faultFetch.fetch(MESSAGES_URL, { method: 'POST' });

      expect(response.headers.get('request-id')).toBe('req_chosen');
      expect(await readJson(response)).toMatchObject({ stop_reason: 'refusal' });
    });

    it('passes text that is not JSON through untouched', async () => {
      const faultFetch = createFaultFetch({ kind: 'message', text: 'this is { not json' });

      const response = await faultFetch.fetch(MESSAGES_URL, { method: 'POST' });

      expect(await readJson(response)).toMatchObject({
        content: [{ type: 'text', text: 'this is { not json' }],
      });
    });
  });

  describe('http-error', () => {
    it('answers the status with an Anthropic error body and the request id', async () => {
      const faultFetch = createFaultFetch({
        kind: 'http-error',
        status: 529,
        requestId: 'req_529',
      });

      const response = await faultFetch.fetch(MESSAGES_URL, { method: 'POST' });

      expect(response.status).toBe(529);
      expect(response.headers.get('request-id')).toBe('req_529');
      expect(await readJson(response)).toEqual({
        type: 'error',
        error: { type: 'api_error', message: 'injected fault' },
      });
    });

    it('asks the SDK to retry after one millisecond so a retry costs the test nothing', async () => {
      const faultFetch = createFaultFetch({ kind: 'http-error', status: 500 });

      const response = await faultFetch.fetch(MESSAGES_URL, { method: 'POST' });

      expect(response.headers.get('retry-after-ms')).toBe('1');
    });

    it('lets a test choose how long the SDK is asked to wait before it retries', async () => {
      const faultFetch = createFaultFetch({
        kind: 'http-error',
        status: 429,
        retryAfterMilliseconds: 60_000,
      });

      const response = await faultFetch.fetch(MESSAGES_URL, { method: 'POST' });

      expect(response.headers.get('retry-after-ms')).toBe('60000');
    });
  });

  describe('stalled-body', () => {
    it('answers 200 at once, and fails the body only when the caller aborts', async () => {
      const faultFetch = createFaultFetch({ kind: 'stalled-body' });
      const controller = new AbortController();
      const response = await faultFetch.fetch(MESSAGES_URL, {
        method: 'POST',
        signal: controller.signal,
      });
      let isSettled = false;
      const outcome = response.text().then(
        () => 'read',
        (error: unknown) => error,
      );
      void outcome.finally(() => {
        isSettled = true;
      });

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(response.status).toBe(200);
      expect(isSettled).toBe(false);
      controller.abort();

      expect(await outcome).toMatchObject({ name: 'AbortError' });
    });
  });

  describe('hang', () => {
    it('stays pending until the caller aborts, then rejects with an AbortError', async () => {
      const faultFetch = createFaultFetch({ kind: 'hang' });
      const controller = new AbortController();
      let isSettled = false;
      const outcome = settleWith(
        faultFetch.fetch(MESSAGES_URL, { method: 'POST', signal: controller.signal }),
      ).finally(() => {
        isSettled = true;
      });

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(isSettled).toBe(false);
      controller.abort();

      expect(await outcome).toMatchObject({ name: 'AbortError' });
    });

    it('rejects at once when the signal is already aborted', async () => {
      const faultFetch = createFaultFetch({ kind: 'hang' });

      const outcome = await settleWith(
        faultFetch.fetch(MESSAGES_URL, { method: 'POST', signal: AbortSignal.abort() }),
      );

      expect(outcome).toMatchObject({ name: 'AbortError' });
    });
  });

  describe('network-error', () => {
    it('rejects with the TypeError a dropped connection gives', async () => {
      const faultFetch = createFaultFetch({ kind: 'network-error' });

      const outcome = await settleWith(faultFetch.fetch(MESSAGES_URL, { method: 'POST' }));

      expect(outcome).toBeInstanceOf(TypeError);
      expect(outcome).toMatchObject({ message: 'fetch failed' });
    });
  });

  describe('a list of faults', () => {
    it('answers the n-th request with the n-th fault', async () => {
      const faultFetch = createFaultFetch([
        { kind: 'http-error', status: 500 },
        { kind: 'message', text: '{}' },
      ]);

      const first = await faultFetch.fetch(MESSAGES_URL, { method: 'POST' });
      const second = await faultFetch.fetch(MESSAGES_URL, { method: 'POST' });

      expect([first.status, second.status]).toEqual([500, 200]);
    });

    it('repeats the last fault once the list runs out, and records every request', async () => {
      const faultFetch = createFaultFetch([
        { kind: 'message', text: '{}' },
        { kind: 'http-error', status: 503 },
      ]);

      const statuses: number[] = [];
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const response = await faultFetch.fetch(MESSAGES_URL, { method: 'POST' });
        statuses.push(response.status);
      }

      expect(statuses).toEqual([200, 503, 503, 503]);
      expect(faultFetch.requests).toHaveLength(4);
    });

    it('refuses an empty list, which would leave the first request without an answer', () => {
      expect(() => createFaultFetch([])).toThrow(RangeError);
    });
  });

  describe('requests', () => {
    it('records the url, the parsed body and the lower-cased headers of each call', async () => {
      const faultFetch = createFaultFetch({ kind: 'message', text: '{}' });

      await faultFetch.fetch(MESSAGES_URL, {
        method: 'POST',
        headers: { 'X-Api-Key': 'not-a-real-key', 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'fault-model', max_tokens: 5 }),
      });
      await faultFetch.fetch(MESSAGES_URL, {
        method: 'POST',
        body: JSON.stringify({ again: true }),
      });

      expect(faultFetch.requests).toEqual([
        {
          url: MESSAGES_URL,
          body: { model: 'fault-model', max_tokens: 5 },
          headers: { 'x-api-key': 'not-a-real-key', 'content-type': 'application/json' },
        },
        { url: MESSAGES_URL, body: { again: true }, headers: {} },
      ]);
    });
  });
});
