import type { GateName } from './gate-parse.ts';
import type { Step } from './gate-types.ts';

export const GATE_TOOL_FAULT = 'gate-tool-fault';

const WHY_LIMIT = 300;

export function toolFault(gate: GateName, why: string): Step {
  return { kind: 'failed', cause: `${GATE_TOOL_FAULT}: ${gate}: ${why.slice(0, WHY_LIMIT)}` };
}
