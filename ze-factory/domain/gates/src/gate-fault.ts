import type { GateName } from './gate-parse.ts';
import type { Ran } from './gate-run.ts';
import type { Step } from './gate-types.ts';

export const GATE_TOOL_FAULT = 'gate-tool-fault';

const WHY_LIMIT = 300;

export function toolFault(gate: GateName, why: string): Step {
  return { kind: 'failed', cause: `${GATE_TOOL_FAULT}: ${gate}: ${why.slice(0, WHY_LIMIT)}` };
}

export function faultOf(gate: GateName, ran: Ran): Step | undefined {
  const { fault } = ran;
  if (fault === undefined) return undefined;
  switch (fault.reason) {
    case 'timeout':
      return toolFault(gate, `ran longer than its limit or hung (${fault.message})`);
    case 'not-installed':
      return toolFault(gate, `the tool is missing: ${fault.message}`);
    case 'failed':
      return toolFault(gate, fault.message);
    default:
      return fault.reason satisfies never;
  }
}
