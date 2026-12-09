import { describe, expect, it } from 'vitest';

import {
  type AgentStatusState,
  FAULT_CHOICES,
  describeAgentControls,
  loadAgentStatus,
  parseFaultChoice,
  toSuggestOptions,
} from '../../../web/src/lib/agent-controls.ts';

const ready = (agentEnabled: boolean, faultsAllowed: boolean): AgentStatusState => ({
  kind: 'ready',
  status: { agentEnabled, faultsAllowed },
});

const LOADING: AgentStatusState = { kind: 'loading' };
const FAILED: AgentStatusState = { kind: 'failed', message: 'the API did not answer' };

describe('loadAgentStatus', () => {
  it('gives the status the API answered, as ready', async () => {
    const status = { agentEnabled: true, faultsAllowed: false };

    const state = await loadAgentStatus(() => Promise.resolve(status));

    expect(state).toEqual({ kind: 'ready', status });
  });

  it('gives the message of the failure, as failed, and never throws', async () => {
    const state = await loadAgentStatus(() => Promise.reject(new Error('the API did not answer')));

    expect(state).toEqual(FAILED);
  });
});

describe('FAULT_CHOICES', () => {
  it('offers the four failures of the demo, in this order', () => {
    expect([...FAULT_CHOICES]).toEqual(['timeout', 'malformed', 'refusal', 'unknown_skill']);
  });
});

describe('describeAgentControls', () => {
  it('disables the toggle with a short note while the status is being read', () => {
    expect(describeAgentControls(LOADING, true)).toEqual({
      isToggleDisabled: true,
      isToggleChecked: false,
      note: 'Checking the agent…',
      showFaultSelect: false,
      isFaultSelectDisabled: true,
    });
  });

  it('disables the toggle and says why when the status could not be read', () => {
    expect(describeAgentControls(FAILED, true)).toEqual({
      isToggleDisabled: true,
      isToggleChecked: false,
      note: 'Could not check the agent: the API did not answer',
      showFaultSelect: false,
      isFaultSelectDisabled: true,
    });
  });

  it('disables the toggle, shown off, with a short note when there is no key', () => {
    expect(describeAgentControls(ready(false, false), true)).toEqual({
      isToggleDisabled: true,
      isToggleChecked: false,
      note: 'The agent is off: no API key is set.',
      showFaultSelect: false,
      isFaultSelectDisabled: true,
    });
  });

  it.each([true, false])('leaves the toggle on, showing %s, when the agent is on', (isToggleOn) => {
    const view = describeAgentControls(ready(true, false), isToggleOn);

    expect(view.isToggleDisabled).toBe(false);
    expect(view.isToggleChecked).toBe(isToggleOn);
    expect(view.note).toBeNull();
  });

  it('shows no failure select unless the service says faults are allowed', () => {
    expect(describeAgentControls(ready(true, false), true).showFaultSelect).toBe(false);
    expect(describeAgentControls(ready(true, true), true).showFaultSelect).toBe(true);
  });

  it('shows the failure select, disabled, when faults are allowed but there is no key', () => {
    const view = describeAgentControls(ready(false, true), true);

    expect(view.showFaultSelect).toBe(true);
    expect(view.isFaultSelectDisabled).toBe(true);
  });

  it('disables the failure select while the toggle is off, and enables it when on', () => {
    expect(describeAgentControls(ready(true, true), false).isFaultSelectDisabled).toBe(true);
    expect(describeAgentControls(ready(true, true), true).isFaultSelectDisabled).toBe(false);
  });
});

describe('parseFaultChoice', () => {
  it.each(FAULT_CHOICES)('reads %s from the select', (choice) => {
    expect(parseFaultChoice(choice)).toBe(choice);
  });

  it.each(['', 'slow', 'nonsense'])('reads "%s" as no fault', (value) => {
    expect(parseFaultChoice(value)).toBeUndefined();
  });
});

describe('toSuggestOptions', () => {
  it('asks for the agent, with no fault, by default', () => {
    expect(toSuggestOptions(ready(true, true), true, '')).toStrictEqual({
      isAgentRequested: true,
    });
  });

  it('asks for the keyword matcher alone when the toggle is off, and drops a chosen fault', () => {
    expect(toSuggestOptions(ready(true, true), false, 'timeout')).toStrictEqual({
      isAgentRequested: false,
    });
  });

  it('sends the chosen fault when the agent is on and the service allows faults', () => {
    expect(toSuggestOptions(ready(true, true), true, 'refusal')).toStrictEqual({
      isAgentRequested: true,
      fault: 'refusal',
    });
  });

  it('sends no fault when the service does not allow faults', () => {
    expect(toSuggestOptions(ready(true, false), true, 'refusal')).toStrictEqual({
      isAgentRequested: true,
    });
  });

  it('still asks for the agent with no key, so the service answers no_key', () => {
    expect(toSuggestOptions(ready(false, false), false, '')).toStrictEqual({
      isAgentRequested: true,
    });
  });

  it.each([LOADING, FAILED])('still asks for the agent when the status is %o', (state) => {
    expect(toSuggestOptions(state, false, 'timeout')).toStrictEqual({ isAgentRequested: true });
  });
});
