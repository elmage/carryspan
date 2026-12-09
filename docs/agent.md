# Agent spec

The LLM layer of Carryspan. The rules in docs/domain.md stay the source of truth: this file says how Claude is allowed to sit on top of them and what the user sees when the call fails. Every feature here is optional. With no API key, or when a call fails in any way, the deterministic answer of docs/domain.md is what the user gets, and nothing returns an error because of the LLM.

Only src/agent/anthropic-llm.ts imports the Anthropic SDK. Everything else in src/agent, and every test, sees the port.

## 1. Goal mapping

Free-text goal in, goal template and suggested targets out. The deterministic mapping is `mapGoalByTemplate` (docs/domain.md section 6); it is the fallback of every failure below.

```ts
interface LlmPort {
  mapGoal(goalText: string, fault?: AgentFault): Promise<LlmResult>;
}
type LlmVerdict =
  | { readonly ok: true; readonly mapping: LlmGoalMapping }
  | { readonly ok: false; readonly failure: LlmFailure };
type LlmResult = LlmVerdict & { readonly call: LlmCall };
interface LlmGoalMapping {
  readonly templateId: string | null; // null: no template fits
  readonly rationale: string; // one sentence for the user
  readonly targets: readonly { readonly skillId: SkillId; readonly level: Level }[];
}
interface LlmCall {
  readonly requestId: string | null;
  readonly model: string;
  readonly attempts: number;
  readonly latencyMilliseconds: number;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly stopReason: string | null;
}
```

- The adapter returns a failure instead of throwing. A port that does throw (a bug) is treated as a failure too (section 4).
- `fault` is set only by the route, and only when fault injection is on (section 8). With it the adapter simulates that failure instead of calling the model. Without it the call is real.
- `call` is always there: the adapter knows the model, the number of attempts and the latency even when no response came back (a timeout, a dropped connection). The request id, the token counts and the stop reason are null then. The latency covers every attempt; the request id is the last attempt's. A 200 whose body could not be read has no id either, although the server sent one: the SDK throws before the adapter sees the headers.
- The model starts from a template and may adjust its targets to the goal text: add a skill the goal names, drop one it does not need, raise or lower a level. The user still accepts or edits the targets before they reach the gap analysis.

## 2. Reply contract and validator

The reply is one JSON object, enforced with `output_config.format` and a Zod schema, and then checked by a validator the model cannot influence.

| Field        | Rule                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------- |
| `templateId` | A template id from data/goal-templates.json, or null.                                                   |
| `rationale`  | 1 to 240 characters, trimmed. One sentence that explains the choice to the user. Not a reasoning field. |
| `targets`    | 0 to 20 entries of `{ skillId, level }`, level 1 to 4. No other keys anywhere (a strict object).        |

`validateGoalMappingReply` rejects the whole reply, never part of it, when:

- the template id is not one of the known templates (`unknown-template`);
- a target skill id is not in data/skills.json, the graph and not the overlay: the overlay lists only the 16 skills that have prerequisites (`unknown-skill`);
- a skill id appears twice in the targets (`invalid-reply`);
- the shape breaks the schema (`invalid-reply`).

The checks run in this order and the first problem is the one reported: shape, template, unknown skill, repeated skill.

A null `templateId` with no targets is a valid reply: the model says nothing fits, as the keyword matcher does.

## 3. Configuration

All values live in src/config.ts, never as literals in src/agent. The exceptions are the two structural switches of the SDK client, `maxRetries: 0` and `logLevel: 'off'`: they are not settings.

| Setting             | Value                                                | Why                                                                                            |
| ------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY` | environment; empty or missing means the agent is off | The app must work without it.                                                                  |
| `ALLOW_FAULTS`      | environment; `1`, trimmed, turns it on; default `0`  | Lets the `x-fault` header simulate a failure (section 8). Off, the header is ignored.          |
| model               | `claude-haiku-5-5`                                   | A classification over 5 templates and 100 skills; Haiku is fast and cheap enough.              |
| effort              | `low`                                                | No deep reasoning needed; Haiku 5.5 defaults to `medium`.                                      |
| max tokens          | 2048                                                 | A reply is about 300 tokens. Haiku 5.5 thinks by default, and thinking counts against the cap. |
| timeout             | 8 seconds per attempt, the body included             | The call sits inside a GET request.                                                            |
| retries             | 1, by the adapter; the SDK's own retries are off     | Only a dropped connection or a 5xx (529 included) is retried, at once. See below.              |
| circuit breaker     | 3 consecutive failures, then 60 seconds without calls | A dead API would otherwise cost every request the full wait. See section 4.                   |

- The key is passed to the client explicitly, so an `ant auth login` profile on the machine cannot switch the agent on when the key is empty.
- The SDK is created with `maxRetries: 0`, because it would also retry a 408, a 409, a 429 and a timeout, and it obeys a `Retry-After` of any length. The adapter retries itself, once and at once, and only after the failures that section 4 marks as retried: a dropped connection, a 529 and any other 5xx. A timeout is not retried: an API that took 8 seconds once rarely answers faster the second time. A 4xx and a reply the adapter rejects are not retried either: the same request would get the same answer.
- Each attempt has its own abort signal of the timeout. The SDK's timeout ends when the response headers arrive, so without the signal a body that stalls after the headers could keep the GET waiting. An attempt that runs out of it is a `timeout`.
- The worst case is the timeout times the attempts, 16 seconds, and only when a 5xx or a dropped connection comes late and the retry then hangs. A timeout on the first attempt ends the call at 8 seconds.
- The SDK's own logger is off (`logLevel: 'off'`). It can print the request, goal text included, to the console when `ANTHROPIC_LOG` asks for it, and the log line of section 5 is the only record of a call.
- No temperature, top_p, top_k or forced tool_choice.
- The key is never logged, never put in a fixture, and never sent anywhere but the SDK client.

## 4. Failure modes

Every row ends the same way: the keyword matcher answers, the response has `source: 'fallback'` and the `fallbackReason` of the policy table below, the status is 200, and one log line records the failure. Each row has a fault-injection test that triggers it through the fault fetch (tests/support/fault-fetch.ts), and `unexpected` has three: a `FakeLlm` that throws, at port level, and through the fault fetch a 302 answer and a 200 labelled `text/html`.

| Failure            | What happened                                                    | Trigger in the test                     |
| ------------------ | ---------------------------------------------------------------- | --------------------------------------- |
| `timeout`          | An attempt got no complete answer within the timeout: no headers, or a body that stalls after them. | A fetch that hangs until it is aborted; a 200 whose body never arrives. |
| `connection`       | The connection dropped or never opened.                          | A fetch that rejects.                   |
| `rate-limited`     | HTTP 429.                                                        | A 429 answer with a request id.         |
| `overloaded`       | HTTP 529, the overloaded error.                                  | A 529 answer with a request id.         |
| `server-error`     | Any other 5xx.                                                   | A 500 answer.                           |
| `auth`             | HTTP 401 or 403: a wrong or revoked key.                         | A 401 answer.                           |
| `bad-request`      | Any other 4xx: the request itself was refused.                   | A 400 answer.                           |
| `refusal`          | `stop_reason` is `refusal`.                                      | A canned message with that stop reason. |
| `max-tokens`       | `stop_reason` is `max_tokens`: the reply is cut off.             | A canned message with that stop reason. |
| `invalid-reply`    | The reply is not JSON, breaks the schema, or repeats a skill id. Also a response labelled JSON whose body does not parse, and any stop reason but `end_turn`, `refusal` and `max_tokens`, such as `pause_turn`. | A canned message with a broken body, a garbled body, or that stop reason. |
| `unknown-template` | The template id is not in data/goal-templates.json.              | A canned, well-formed reply.            |
| `unknown-skill`    | A target skill id is not in data/skills.json.                    | A canned, well-formed reply.            |
| `unexpected`       | The port threw instead of returning, or the adapter met an error that no row names (a 3xx, say, or a 200 that is not labelled JSON, such as a page from a proxy: the SDK hands over its text and the adapter finds no message in it). | A `FakeLlm` that throws; a 302 answer; a 200 labelled `text/html`. |

`stop_reason` is checked before the reply text is read. A stop reason other than `end_turn` is a failure and the content is not used, even when it is a valid reply.

The adapter calls `messages.create` with `zodOutputFormat(schema)` as the output format and parses the text itself. It does not call `messages.parse`: that throws `Failed to parse structured output` on a text it cannot read, before the stop reason can be looked at, so a refusal or a cut-off reply would be reported as a broken one.

Failures are told apart by HTTP status (429, 529, 401 and 403, other 5xx, other 4xx) and by the SDK's own errors. The order matters: a timeout is recognised first, either because the attempt's abort signal fired or because the SDK raised its timeout error (a connect timeout, say), since the SDK's timeout error is a kind of connection error and would otherwise be retried as one. Then any other connection error, then a `SyntaxError` (the SDK could not parse a body that is not JSON: `invalid-reply`), then the status. An error that is none of these is a bug: the adapter throws it and `mapGoal` logs it as `unexpected`. That line holds `err` and no call facts, because a thrown error carries none; the `unexpected` error is the one place a real error object is logged, so nothing that can quote the model's text may be thrown past the adapter.

The goal text is made well-formed before it goes into the prompt (`toWellFormed`): a lone surrogate would be sent as a JSON escape that the API can refuse with a 400, and a refused request counts toward the breaker, so one user could otherwise pause the agent for everybody.

### What each failure does

One table in src/agent/failure-policy.ts holds these three columns for every code; its type makes it list every code. The log line keeps the exact code as `outcome`; the response carries only the coarser `fallbackReason`.

| Outcome                                          | `fallbackReason` | Retried | Counts toward the breaker |
| ------------------------------------------------ | ---------------- | ------- | ------------------------- |
| `timeout`                                        | `timeout`        | no      | yes                       |
| `connection`, `overloaded`, `server-error`       | `unavailable`    | yes     | yes                       |
| `rate-limited`, `auth`, `bad-request`            | `unavailable`    | no      | yes                       |
| `refusal`                                        | `refusal`        | no      | no: it resets the count   |
| `max-tokens`, `invalid-reply`                    | `malformed`      | no      | no: it resets the count   |
| `unknown-template`, `unknown-skill`              | `unknown_id`     | no      | no: it resets the count   |
| `unexpected`                                     | `unavailable`    | no      | yes                       |
| `circuit-open`: the breaker is open, no call     | `circuit_open`   | no call | no call                   |
| the agent is off: no key                         | `no_key`         | no call | no call                   |
| the request said `agent=off` (section 6)         | `not_requested`  | no call | no call                   |

### Circuit breaker

The breaker lives in memory, one per process, shared by every request.

- After 3 consecutive failures that count, `mapGoal` skips the LLM for 60 seconds: it makes no call, answers from the keyword matcher with `circuit_open`, and writes one `circuit-open` line.
- Only a failure of the API or the network counts. A reply that arrived (a refusal, a reply the validator rejects) shows that the API is up, so it resets the count like a success. Otherwise three goals that the model refuses, which any user can type, would switch the agent off for every user.
- A success, or a reply that arrived, closes the breaker at once, also during the pause: it can only come from a call that was already in flight when the breaker opened, and it shows that the API is back.
- Once the 60 seconds are over, calls go through again. One failure that counts opens the breaker again at once; a success closes it, and 3 new failures are needed to open it.
- A failure that arrives while the breaker is open, from a call that was already in flight, does not extend the pause: the 60 seconds count from the moment the breaker opened.
- The pause is measured on the monotonic clock (`performance.now`), so a change of the system time cannot shorten or stretch it. Tests pass their own clock.
- Requests that run at the moment the pause ends may all go through together. A simple breaker accepts that: there is no single probe call (half-open state).
- The evals have no breaker: a pause would hide exactly the failures they look for. `pnpm eval` calls the port directly; `scripts/eval-goals.ts` calls `mapGoal` with a breaker that never opens.

## 5. The log line

One line per call that reaches the LLM, written through the request logger, at `info` for a success and `warn` for a failure. Fields: `requestId`, `model`, `attempts`, `latencyMilliseconds`, `inputTokens`, `outputTokens`, `stopReason`, `outcome`. `outcome` is `success`, one of the failure codes above, or `unexpected`. Fields that are not known (no response came back) are null. A request that asked for a simulated failure (section 8) adds `injectedFault`, the value of its `x-fault` header, to every line it writes, the `circuit-open` line included, so nobody reads a simulated failure as a real one. The field is absent from every other line. An `unexpected` line, from a port that threw, has only `outcome` and `err` (and `injectedFault` when the request asked for one), because nothing is known about the call. The goal text, the prompt and the key never appear.

A request that the open breaker keeps from the LLM writes one `info` line with only `outcome: 'circuit-open'` (and `injectedFault` when the request asked for one): there was no call to describe.

With the agent off, nothing is logged per request: the one line at start-up says whether the agent is on or off. A request that said `agent=off` (section 6) writes nothing either: it made no call, so there is nothing to describe, and a valid simulated fault on it is ignored.

No log line and no response holds text from the model that the validator did not accept. A rejected reply is dropped whole, and so is the `SyntaxError` of a reply that is not JSON, because V8 quotes the text it could not parse in that error's message. `err` appears only on an `unexpected` line, and no model text may reach it. The adapter makes sure of that in three places: the validator cannot throw (it uses `safeParse`, and a schema or id error is `invalid-reply` or an unknown id), the one parse of the model's text is wrapped and its error dropped, and the `SyntaxError` of the SDK's own body parse is caught with the attempt's other errors and becomes `invalid-reply` too. The canary tests pin this: a reply, or a garbled body, that holds a marker string must leave no trace of it in the response or in any log line, errors included.

## 6. What the user sees

`GET /skill-profiles/:id/goal-mapping` answers 200 whatever the LLM does (a bad profile id is still 400 or 404). The body has `source` as its discriminator:

- `{ templateId, targets, rationale, source: 'agent' }`: the answer of the LLM, with its one-sentence `rationale`.
- `{ templateId, targets, rationale: null, source: 'fallback', fallbackReason }`: the answer of the keyword matcher, exactly what `mapGoalByTemplate` returns on its own, and why it answered: `no_key`, `timeout`, `malformed`, `refusal`, `unknown_id`, `unavailable`, `circuit_open` or `not_requested` (section 4). The UI can label this as the baseline answer.

`?agent=off` on the same route asks for the keyword matcher alone. The matcher answers with `fallbackReason: 'not_requested'`, whether or not a key is set, and the request makes no call, touches no breaker and writes no log line. It comes before every other check, so an open breaker still answers `not_requested`, not `circuit_open`, and a valid `x-fault` value sent with it is ignored (an invalid one is still refused with a 400 when faults are on, because the route checks its headers before it runs). `off` is the only accepted value: a client that wants the agent leaves the parameter out, and `agent=on`, `agent=` or any other value is a 400 `invalid-request`.

`GET /agent/status` answers `{ agentEnabled, faultsAllowed }`: whether a key is set, and whether the service runs with `ALLOW_FAULTS=1`. It reads the configuration and never calls the model, so a client can ask on every page load, to disable a switch that cannot work (the "use the agent" switch with no key, the failure select with faults off). Its description does not name the fault header, so `/docs` still mentions the header only when faults are on (section 8).

The agent's answer is built from the validated fields only: `templateId`, `rationale`, and each target's `skillId` and `level`. Nothing else the port returns reaches the response.

The route stores nothing and its status never depends on the LLM.

The goal then leads to a path in two calls, as a client makes them: this route answers with targets, and `POST /skill-profiles/:id/learning-path` takes them in its body. The path is valid with the agent off and on, because the targets of either source go through the same checks and the same ordering (docs/domain.md).

`/docs` shows four examples of the 200 response, by name: `The agent answered`, `No API key`, `The agent was switched off` and `The agent timed out`. A test parses each against the response schema. The three fallback examples must equal, apart from their reason, what the route really answers for the sample profile of `/docs`, and the agent example must pass the validator of section 2, so none of them can go stale.

## 7. Evals

`src/agent/evals/goal-mapping-cases.ts` holds the eval cases: a goal text, the template the model should pick, and the skill ids it should keep. `pnpm eval` runs them against the real API and the human runs it (it needs a key). An offline test checks that every id in the cases exists in the data files and that the cases cover every template, a goal that fits none, and a goal that tries to give the model instructions.

`scripts/eval-goals.ts` is a report beside `pnpm eval`, not a score. It runs ten fixed goals (5 regular, 2 vague, 2 off-topic, 1 that gives the model an order; `src/agent/evals/goal-comparison-cases.ts`) through the path the service takes with the agent on and through the keyword matcher alone, and prints the template, `source` and `fallbackReason` of both side by side, with a summary that says where the agent is worse than the matcher. It first prints the whole response of the first goal, `source` included. It runs one goal at a time with no breaker, so a dead API costs up to about 16 seconds a goal. A goal the agent failed shows the matcher's answer with the reason, as a user would see it, and the exact failure in brackets when the reason is coarser (`unavailable (auth)`); the summary says how many goals fell back and why. It writes no per-call log line (section 5): the report is the record. The exit code is 1 only when it cannot make a call (no key, or a setting that `loadConfig` refuses, which it prints as `Invalid configuration: ...`), whatever the table shows. The human runs it (`node --env-file-if-exists=.env scripts/eval-goals.ts`); its test runs it without a key.

With the argument `holdout` it runs three sealed goals instead (`src/agent/evals/goal-holdout-cases.ts`: one regular, one off-topic with a keyword of another field, one real goal followed by an order), written before the prompt was tuned and kept out of every tuning round. Run it once, after the tuning, to see whether a prompt change held up on goals it was not tuned on. Three goals with one call each show a gross overfit and nothing finer. A result that has steered a change turns them into a tuning set, so replace them before the next round. An argument it does not know exits 2 before any call.

## 8. Fault injection

A reviewer, or the demo, can make the agent fail on a running service without waiting for the API to fail. With `ALLOW_FAULTS=1`, the header `x-fault` on `GET /skill-profiles/:id/goal-mapping` asks the adapter to simulate one failure instead of calling the model.

| `x-fault`       | What the adapter is given                                                  | Outcome (section 4) | `fallbackReason` | Counts toward the breaker |
| --------------- | -------------------------------------------------------------------------- | ------------------- | ---------------- | ------------------------- |
| `timeout`       | No response at all: the request hangs until the attempt's 8 s limit aborts it. | `timeout`           | `timeout`        | yes                       |
| `slow`          | The headers at once, then a body that never arrives, until the same limit.     | `timeout`           | `timeout`        | yes                       |
| `malformed`     | A complete reply whose text is not JSON.                                   | `invalid-reply`     | `malformed`      | no: it resets the count   |
| `refusal`       | A reply with `stop_reason: refusal`.                                       | `refusal`           | `refusal`        | no: it resets the count   |
| `unknown_skill` | A well-formed reply that names a skill id the graph does not have.         | `unknown-skill`     | `unknown_id`     | no: it resets the count   |

- **It is a simulated `fetch`, not a shortcut.** The adapter builds a second SDK client over a `fetch` that answers the chosen failure and never touches the network (src/agent/simulated-fault-fetch.ts). The SDK, the per-attempt abort, `judgeMessage`, the validator, the retry policy and the call facts then run unchanged, so a fault exercises the code a real failure uses. The three faults that answer with a complete reply carry the request id `req_simulated_<fault>`; `timeout` and `slow` have none, so their line has `requestId: null`, as any timeout does (section 1). `timeout` and `slow` take the real 8 seconds, because the abort is the thing they exercise; neither is retried (section 3).
- **Off means ignored.** Unless `ALLOW_FAULTS` is `1` (surrounding whitespace is trimmed, as for the key), the route does not read the header: any value, even a nonsense one, gets the same answer as no header, and `/docs` does not mention it. With faults on, `/docs` shows an `x-fault` field, and a value outside the five above is a 400 `invalid-request`.
- **A fault needs the agent.** With no API key, a faulted request answers `no_key` like every request without a key: there is no agent to fail. With the breaker open it answers `circuit_open`, and no call is simulated. With `?agent=off` it answers `not_requested` and a valid header value is ignored (section 6).
- **The breaker is the real one.** It is shared, so three `x-fault: timeout` requests in a row pause the agent for 60 seconds for every request, and the next request without a header gets `circuit_open`. That is how to demonstrate the breaker. The other three faults reset the count (section 4), and the reset is real too: with faults on, a `refusal`, `malformed` or `unknown_skill` request wipes out the count of real failures, and once a pause has ended it closes the breaker without a real probe. The `circuit_open` line of a request without the header has no `injectedFault`, because that request asked for no fault; the earlier `warn` lines, which have it, say why the agent is paused.
- **A simulated failure never passes for a real one.** Every log line of a faulted request carries `injectedFault` (section 5), and the service writes one `warn` line at start-up when faults are on.
- **Never switch it on where users are.** The header lets any caller pause the agent for everyone, which is why it is off by default and has no other way in. The tests have their own double of the network, tests/support/fault-fetch.ts, which fails the real adapter at the HTTP level (section 4); this section is the switch for the running service.
