export type Fault =
  | {
      readonly kind: 'message';
      readonly text: string;
      readonly stopReason?: string;
      readonly requestId?: string;
      // Answers only after this long, so a test can make attempts take a known time.
      readonly delayMilliseconds?: number;
    }
  | {
      readonly kind: 'http-error';
      readonly status: number;
      readonly requestId?: string;
      readonly retryAfterMilliseconds?: number;
      readonly delayMilliseconds?: number;
    }
  // A server that sends the headers and then stalls the body: the timeout of the SDK ends with the
  // headers, so only an abort of the caller ends this one.
  | { readonly kind: 'stalled-body' }
  // A server that accepts the connection and never answers: only an abort ends the call.
  | { readonly kind: 'hang' }
  | { readonly kind: 'network-error' }
  // What undici rejects with when the connection cannot be opened in time. The SDK reads the text
  // of the error and calls it a timeout, before the timeout of the caller has fired.
  | { readonly kind: 'connect-timeout' }
  // A 200 whose body is not the JSON it announces, so the SDK's own parse of the envelope fails.
  // With another content type the SDK does not parse it: it hands the text over as it is, as it
  // would a page that a proxy put in the place of the API.
  | { readonly kind: 'garbled-body'; readonly text: string; readonly contentType?: string }
  // A 200 whose body fails while it is read, as a connection that drops after the headers.
  | { readonly kind: 'broken-body' };

export interface RecordedRequest {
  readonly url: string;
  readonly body: unknown;
  readonly headers: Readonly<Record<string, string>>;
}

export interface FaultFetch {
  readonly fetch: typeof globalThis.fetch;
  // Every call the client made, in order, recorded before the fault is applied.
  readonly requests: readonly RecordedRequest[];
}

const FAULT_MODEL = 'fault-model';
const DEFAULT_MESSAGE_REQUEST_ID = 'req_fault_message';
const DEFAULT_ERROR_REQUEST_ID = 'req_fault_error';
// What the canned message reports, so a test can assert the figures of the call.
export const FAULT_INPUT_TOKENS = 1_200;
export const FAULT_OUTPUT_TOKENS = 80;
// The SDK honors this header before it retries, so a retried fault costs the test one millisecond
// instead of the SDK's default backoff of half a second or more. A test of the other side, a
// server that asks for a long wait, sets retryAfterMilliseconds.
const DEFAULT_RETRY_AFTER_MILLISECONDS = 1;

// A plain `fetch` the Anthropic client takes through its `fetch` option. It lives in tests/support
// and builds its own responses because tests may not import the SDK (tests/lint/architecture.test.ts).
// A list answers the first request with its first fault, the second with its second, and so on; the
// last one repeats. That is how a test makes an attempt fail and the retry do something else.
export function createFaultFetch(faults: Fault | readonly Fault[]): FaultFetch {
  const sequence = 'kind' in faults ? [faults] : faults;
  const lastFault = sequence.at(-1);
  if (lastFault === undefined) {
    throw new RangeError('createFaultFetch needs at least one fault');
  }
  const requests: RecordedRequest[] = [];
  const faultFetch: typeof globalThis.fetch = (input, init) => {
    const fault = sequence[requests.length] ?? lastFault;
    requests.push(recordRequest(input, init));
    return respondAfterDelay(fault, init?.signal ?? null);
  };
  return { fetch: faultFetch, requests };
}

function recordRequest(
  input: Parameters<typeof globalThis.fetch>[0],
  init?: RequestInit,
): RecordedRequest {
  const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
  return {
    url: requestUrl(input),
    body,
    headers: Object.fromEntries(new Headers(init?.headers).entries()),
  };
}

function requestUrl(input: Parameters<typeof globalThis.fetch>[0]): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

function respondAfterDelay(fault: Fault, signal: AbortSignal | null): Promise<Response> {
  const delayMilliseconds = 'delayMilliseconds' in fault ? (fault.delayMilliseconds ?? 0) : 0;
  if (delayMilliseconds === 0) return respondWith(fault, signal);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      respondWith(fault, signal).then(resolve, reject);
    }, delayMilliseconds);
    onAbort(signal, () => {
      clearTimeout(timer);
      reject(abortError());
    });
  });
}

function respondWith(fault: Fault, signal: AbortSignal | null): Promise<Response> {
  switch (fault.kind) {
    case 'message':
      return Promise.resolve(messageResponse(fault));
    case 'http-error':
      return Promise.resolve(errorResponse(fault));
    case 'hang':
      return hangUntilAborted(signal);
    case 'stalled-body':
      return Promise.resolve(stalledBodyResponse(signal));
    case 'network-error':
      // What undici rejects with when the connection drops.
      return Promise.reject(new TypeError('fetch failed'));
    case 'connect-timeout':
      return Promise.reject(connectTimeoutError());
    case 'garbled-body':
      return Promise.resolve(garbledBodyResponse(fault.text, fault.contentType));
    case 'broken-body':
      return Promise.resolve(brokenBodyResponse());
  }
}

function messageResponse(fault: Extract<Fault, { kind: 'message' }>): Response {
  return jsonResponse(
    200,
    {
      id: 'msg_fault',
      type: 'message',
      role: 'assistant',
      model: FAULT_MODEL,
      content: [{ type: 'text', text: fault.text }],
      stop_reason: fault.stopReason ?? 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: FAULT_INPUT_TOKENS, output_tokens: FAULT_OUTPUT_TOKENS },
    },
    { 'request-id': fault.requestId ?? DEFAULT_MESSAGE_REQUEST_ID },
  );
}

function errorResponse(fault: Extract<Fault, { kind: 'http-error' }>): Response {
  return jsonResponse(
    fault.status,
    { type: 'error', error: { type: 'api_error', message: 'injected fault' } },
    {
      'request-id': fault.requestId ?? DEFAULT_ERROR_REQUEST_ID,
      'retry-after-ms': String(fault.retryAfterMilliseconds ?? DEFAULT_RETRY_AFTER_MILLISECONDS),
    },
  );
}

function stalledBodyResponse(signal: AbortSignal | null): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      onAbort(signal, () => {
        controller.error(abortError());
      });
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
}

// The text is sent as it is, under a JSON content type unless a test says otherwise, so the SDK's
// parse of it fails.
function garbledBodyResponse(text: string, contentType = 'application/json'): Response {
  return new Response(text, { status: 200, headers: { 'content-type': contentType } });
}

// What undici's body stream errors with when the connection ends before the body does.
function brokenBodyResponse(): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.error(new TypeError('terminated'));
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
}

// A TypeError whose cause names the connect timeout, as undici's fetch rejects with.
function connectTimeoutError(): TypeError {
  const cause = Object.assign(
    new Error('Connect Timeout Error (attempted address: api.example.test:443, timeout: 10000ms)'),
    { name: 'ConnectTimeoutError', code: 'UND_ERR_CONNECT_TIMEOUT' },
  );
  return new TypeError('fetch failed', { cause });
}

function jsonResponse(status: number, body: unknown, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function hangUntilAborted(signal: AbortSignal | null): Promise<Response> {
  return new Promise((_resolve, reject) => {
    onAbort(signal, () => {
      reject(abortError());
    });
  });
}

// Runs the callback when the signal aborts, or at once when it already has.
function onAbort(signal: AbortSignal | null, callback: () => void): void {
  if (signal === null) return;
  if (signal.aborted) {
    callback();
    return;
  }
  signal.addEventListener('abort', callback, { once: true });
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}
