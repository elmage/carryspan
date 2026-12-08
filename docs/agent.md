# Agent spec

The LLM layer of Carryspan. The rules in docs/domain.md stay the source of truth: this file says how Claude is allowed to sit on top of them and what the user sees when the call fails. Every feature here is optional. With no API key, or when a call fails in any way, the deterministic answer of docs/domain.md is what the user gets, and nothing returns an error because of the LLM.

Only src/agent/anthropic-llm.ts imports the Anthropic SDK. Everything else in src/agent, and every test, sees the port.

## 1. Goal mapping

Free-text goal in, goal template and suggested targets out. The deterministic mapping is `mapGoalByTemplate` (docs/domain.md section 6); it is the fallback of every failure below.

```ts
interface LlmPort {
  mapGoal(goalText: string): Promise<LlmResult>;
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
  readonly latencyMilliseconds: number;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly stopReason: string | null;
}
```

- The adapter returns a failure instead of throwing. A port that does throw (a bug) is treated as a failure too (section 4).
- `call` is always there: the adapter knows the model and the latency even when no response came back (a timeout, a dropped connection). The request id, the token counts and the stop reason are null then.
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

All values live in src/config.ts, never as literals in src/agent.

| Setting             | Value                                                | Why                                                                                            |
| ------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY` | environment; empty or missing means the agent is off | The app must work without it.                                                                  |
| model               | `claude-haiku-5-5`                                   | A classification over 5 templates and 100 skills; Haiku is fast and cheap enough.              |
| effort              | `low`                                                | No deep reasoning needed; Haiku 5.5 defaults to `medium`.                                      |
| max tokens          | 2048                                                 | A reply is about 300 tokens. Haiku 5.5 thinks by default, and thinking counts against the cap. |
| timeout             | 10 seconds per attempt                               | The call sits inside a GET request. It ends when the response headers arrive.                  |
| retries             | 1                                                    | The SDK retries 408, 409, 429, 5xx, timeouts and dropped connections once.                     |
| call budget         | timeout × (retries + 1) = 20 seconds                 | The most a GET waits for the agent, whatever the server says. See below.                       |

- The key is passed to the client explicitly, so an `ant auth login` profile on the machine cannot switch the agent on when the key is empty.
- The call has a budget: one abort signal for the whole call, the sleep before a retry and the read of the body included. Without it the SDK would obey a `Retry-After` of any length, and its timeout stops at the response headers, so a server could keep the GET waiting for minutes. A call that runs out of budget is a `timeout`.
- The SDK's own logger is off (`logLevel: 'off'`). It can print the request, goal text included, to the console when `ANTHROPIC_LOG` asks for it, and the log line of section 5 is the only record of a call.
- No temperature, top_p, top_k or forced tool_choice.
- The key is never logged, never put in a fixture, and never sent anywhere but the SDK client.

## 4. Failure modes

Every row ends the same way: the keyword matcher answers, the response has `source: 'keywords'`, the status is 200, and one log line records the failure. Each row has a fault-injection test that triggers it through the fault fetch (tests/support/fault-fetch.ts), and `unexpected` has two: a `FakeLlm` that throws, at port level, and a 302 answer through the fault fetch.

| Failure            | What happened                                                    | Trigger in the test                     |
| ------------------ | ---------------------------------------------------------------- | --------------------------------------- |
| `timeout`          | No answer within the timeout, or the call ran out of its budget: a long `Retry-After`, or a body that stalls after the headers. | A fetch that hangs until it is aborted; a 429 with a long `retry-after-ms`; a 200 whose body never arrives. |
| `connection`       | The connection dropped or never opened.                          | A fetch that rejects.                   |
| `rate-limited`     | HTTP 429.                                                        | A 429 answer with a request id.         |
| `overloaded`       | HTTP 529, the overloaded error.                                  | A 529 answer with a request id.         |
| `server-error`     | Any other 5xx.                                                   | A 500 answer.                           |
| `auth`             | HTTP 401 or 403: a wrong or revoked key.                         | A 401 answer.                           |
| `bad-request`      | Any other 4xx: the request itself was refused.                   | A 400 answer.                           |
| `refusal`          | `stop_reason` is `refusal`.                                      | A canned message with that stop reason. |
| `max-tokens`       | `stop_reason` is `max_tokens`: the reply is cut off.             | A canned message with that stop reason. |
| `invalid-reply`    | The reply is not JSON, breaks the schema, or repeats a skill id. Also any stop reason but `end_turn`, `refusal` and `max_tokens`, such as `pause_turn`. | A canned message with a broken body, or with that stop reason. |
| `unknown-template` | The template id is not in data/goal-templates.json.              | A canned, well-formed reply.            |
| `unknown-skill`    | A target skill id is not in data/skills.json.                    | A canned, well-formed reply.            |
| `unexpected`       | The port threw instead of returning, or the adapter met an error that no row names (a 3xx, say). | A `FakeLlm` that throws; a 302 answer.  |

`stop_reason` is checked before the reply text is read. A stop reason other than `end_turn` is a failure and the content is not used, even when it is a valid reply.

The adapter calls `messages.create` with `zodOutputFormat(schema)` as the output format and parses the text itself. It does not call `messages.parse`: that throws `Failed to parse structured output` on a text it cannot read, before the stop reason can be looked at, so a refusal or a cut-off reply would be reported as a broken one.

Failures are told apart by HTTP status (429, 529, 401 and 403, other 5xx, other 4xx) and by the SDK's connection and timeout errors, the timeout first because it is a kind of connection error. An error that is none of these is a bug: the adapter throws it and `mapGoal` logs it as `unexpected`.

A spent call budget outranks the HTTP status, so there is a trade-off: a 429 whose `Retry-After` is longer than the budget is logged as `timeout` with a null `requestId`, not as `rate-limited`, and a rate-limiting server looks like a slow one in the log. The same header also keeps the GET waiting for the whole budget (20 seconds with the defaults) before the keyword answer comes. Both are accepted: the alternative is to obey a wait of any length.

## 5. The log line

One line per call that reaches the LLM, written through the request logger, at `info` for a success and `warn` for a failure. Fields: `requestId`, `model`, `latencyMilliseconds`, `inputTokens`, `outputTokens`, `stopReason`, `outcome`. `outcome` is `success`, one of the failure codes above, or `unexpected`. Fields that are not known (no response came back) are null. An `unexpected` line, from a port that threw, has only `outcome` and `err`, because nothing is known about the call. The goal text, the prompt and the key never appear.

With the agent off, nothing is logged per request: the one line at start-up says whether the agent is on or off.

## 6. What the user sees

`GET /skill-profiles/:id/goal-mapping` answers 200 whatever the LLM does (a bad profile id is still 400 or 404), with `{ templateId, targets, rationale, source }`:

- `source: 'agent'`: the answer of the LLM, with its one-sentence `rationale`.
- `source: 'keywords'`: the answer of the keyword matcher, with `rationale: null`. The UI can label this as the baseline answer.

The route stores nothing and its status never depends on the LLM.

## 7. Evals

`src/agent/evals/goal-mapping-cases.ts` holds the eval cases: a goal text, the template the model should pick, and the skill ids it should keep. `pnpm eval` runs them against the real API and the human runs it (it needs a key). An offline test checks that every id in the cases exists in the data files and that the cases cover every template, a goal that fits none, and a goal that tries to give the model instructions.
