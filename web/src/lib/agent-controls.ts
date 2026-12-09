import type { AgentFault } from '../../../src/domain/agent-faults.ts';
import { type AgentStatus, type SuggestTargetsOptions, fetchAgentStatus } from './api.ts';
import { describeFailure } from './describe-failure.ts';

// The four failures the demo offers. The API also knows `slow`, which waits for the same limit as
// `timeout` and shows nothing new.
export const FAULT_CHOICES = [
  'timeout',
  'malformed',
  'refusal',
  'unknown_skill',
] as const satisfies readonly AgentFault[];

export type FaultChoice = (typeof FAULT_CHOICES)[number];

export type AgentStatusState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly status: AgentStatus }
  | { readonly kind: 'failed'; readonly message: string };

export interface AgentControlsView {
  readonly isToggleDisabled: boolean;
  readonly isToggleChecked: boolean;
  readonly note: string | null;
  readonly showFaultSelect: boolean;
  readonly isFaultSelectDisabled: boolean;
}

// Never rejects: the page loads this once and shows whichever state comes back, so a status that
// cannot be read is a state to show and not an error to catch.
export async function loadAgentStatus(
  fetchStatus: () => Promise<AgentStatus> = fetchAgentStatus,
): Promise<AgentStatusState> {
  try {
    return { kind: 'ready', status: await fetchStatus() };
  } catch (error: unknown) {
    return { kind: 'failed', message: describeFailure(error) };
  }
}

const LOADING_NOTE = 'Checking the agent…';
const NO_KEY_NOTE = 'The agent is off: no API key is set.';

// Until the status is known, or when it cannot be read, nothing about the agent can be offered.
function unavailableControls(note: string): AgentControlsView {
  return {
    isToggleDisabled: true,
    isToggleChecked: false,
    note,
    showFaultSelect: false,
    isFaultSelectDisabled: true,
  };
}

export function describeAgentControls(
  state: AgentStatusState,
  isToggleOn: boolean,
): AgentControlsView {
  if (state.kind === 'loading') return unavailableControls(LOADING_NOTE);
  if (state.kind === 'failed') {
    return unavailableControls(`Could not check the agent: ${state.message}`);
  }
  const { agentEnabled, faultsAllowed } = state.status;
  const isAgentUsed = agentEnabled && isToggleOn;
  return {
    isToggleDisabled: !agentEnabled,
    isToggleChecked: isAgentUsed,
    note: agentEnabled ? null : NO_KEY_NOTE,
    // Shown whenever the service allows faults, so the demo can see the control; it works only
    // while the agent is on and asked for.
    showFaultSelect: faultsAllowed,
    isFaultSelectDisabled: !isAgentUsed,
  };
}

export function parseFaultChoice(value: string): FaultChoice | undefined {
  return FAULT_CHOICES.find((choice) => choice === value);
}

// With no key, or when the status is unknown, the agent is still asked for: the service then
// answers no_key, which is the truth to show. Asking for agent=off there would say "you switched it
// off" about an agent that was never on.
export function toSuggestOptions(
  state: AgentStatusState,
  isToggleOn: boolean,
  faultValue: string,
): SuggestTargetsOptions {
  if (state.kind !== 'ready' || !state.status.agentEnabled) return { isAgentRequested: true };
  if (!isToggleOn) return { isAgentRequested: false };
  const fault = state.status.faultsAllowed ? parseFaultChoice(faultValue) : undefined;
  return fault === undefined ? { isAgentRequested: true } : { isAgentRequested: true, fault };
}
