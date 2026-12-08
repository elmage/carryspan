import { describe, expect, it } from 'vitest';

import { createEvalLlm } from '../../../src/agent/evals/create-eval-llm.ts';
import { loadGoalTemplates } from '../../../src/load-goal-templates.ts';
import { loadSkillGraph } from '../../../src/load-skill-graph.ts';
import { createFaultFetch } from '../../support/fault-fetch.ts';

// Not a real key: the fetch below never reaches the network.
const TEST_KEY = 'sk-test-not-a-real-key';

describe('createEvalLlm', () => {
  it.each([
    ['missing', {}],
    ['empty', { ANTHROPIC_API_KEY: '' }],
    ['blank', { ANTHROPIC_API_KEY: '   ' }],
  ])(
    'returns null when the key is %s, because the evals call the real API',
    (_description, environment) => {
      expect(createEvalLlm(environment)).toBeNull();
    },
  );

  it('returns the goal templates of data/goal-templates.json with the model when there is a key', () => {
    const evalLlm = createEvalLlm({ ANTHROPIC_API_KEY: TEST_KEY });

    expect(evalLlm?.templates).toEqual(loadGoalTemplates(loadSkillGraph()));
  });

  it('gives the model the fetch it is passed, so a test never reaches the network', async () => {
    const reply = JSON.stringify({
      templateId: 'devops-cloud',
      rationale: 'The goal names devops tools.',
      targets: [],
    });
    const faultFetch = createFaultFetch({ kind: 'message', text: reply });
    const evalLlm = createEvalLlm({ ANTHROPIC_API_KEY: TEST_KEY }, faultFetch.fetch);

    const result = await evalLlm?.llm.mapGoal('Kubernetes and Terraform on AWS');

    expect(result).toMatchObject({ ok: true, mapping: { templateId: 'devops-cloud' } });
    expect(faultFetch.requests).toHaveLength(1);
  });
});
