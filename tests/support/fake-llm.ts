import type {
  LlmCall,
  LlmFailure,
  LlmGoalMapping,
  LlmPort,
  LlmResult,
} from '../../src/agent/llm-port.ts';

export type FakeLlmBehavior =
  | { readonly mapping: LlmGoalMapping }
  | { readonly failure: LlmFailure }
  // A port that throws instead of returning a failure: a bug the caller must survive.
  | { readonly throws: Error };

export interface FakeLlm extends LlmPort {
  // Every goal text the fake received, in order.
  readonly goalTexts: readonly string[];
}

export const FAKE_SUCCESS_CALL: LlmCall = {
  requestId: 'req_fake_success',
  model: 'fake-model',
  attempts: 1,
  latencyMilliseconds: 42,
  inputTokens: 1_200,
  outputTokens: 80,
  stopReason: 'end_turn',
};

// What a call that got no usable response still knows: the model and how long it took.
export const FAKE_FAILED_CALL: LlmCall = {
  requestId: null,
  model: 'fake-model',
  attempts: 1,
  latencyMilliseconds: 7,
  inputTokens: null,
  outputTokens: null,
  stopReason: null,
};

// A model double for tests: it answers as configured and never touches the network or the SDK. The
// first call gets the first behavior, the second the second, and so on; the last one repeats. That
// is how a test makes the agent fail a few times and then answer.
export function createFakeLlm(
  ...behaviors: readonly [FakeLlmBehavior, ...FakeLlmBehavior[]]
): FakeLlm {
  const goalTexts: string[] = [];
  const lastBehavior = behaviors.at(-1) ?? behaviors[0];
  return {
    goalTexts,
    mapGoal(goalText: string): Promise<LlmResult> {
      // The calls so far are the index of this call's behavior, so read it before the push.
      const behavior = behaviors[goalTexts.length] ?? lastBehavior;
      goalTexts.push(goalText);
      if ('throws' in behavior) return Promise.reject(behavior.throws);
      if ('failure' in behavior) {
        return Promise.resolve({ ok: false, failure: behavior.failure, call: FAKE_FAILED_CALL });
      }
      return Promise.resolve({ ok: true, mapping: behavior.mapping, call: FAKE_SUCCESS_CALL });
    },
  };
}
