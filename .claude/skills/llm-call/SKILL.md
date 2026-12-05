---
name: llm-call
description: Checklist for adding or changing any Claude API call. Use whenever code under src/agent calls the Anthropic SDK.
---

The change is not done until it has:

- A Zod schema passed with zodOutputFormat in output_config.format. No tool_choice any/tool and no temperature, top_p or top_k: Sonnet 5.5 and Opus 5.5 return 400.
- No schema field that asks for reasoning. Ask for a one-sentence explanation instead.
- A stop_reason check before parsed_output is used. refusal and max_tokens go to the fallback.
- A deterministic validator for the parsed output, and a fallback through the FallbackAgent.
- A fault-injection test for each failure mode in docs/agent.md that this call can hit.
- One log line through the shared logger: request ID, model, latency, tokens, stop reason, outcome.
- Model, effort, max_tokens and timeout read from config.ts, not literals.
