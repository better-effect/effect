import { CLEAN_ROOM_VERDICT, RED_SCOPE_VERDICT, uncolored } from './gate-parse.ts';
import type { GateName } from './gate-parse.ts';
import type { Ran } from './gate-run.ts';
import type { Step } from './gate-types.ts';

export const GATE_TOOL_FAULT = 'gate-tool-fault';

const WHY_LIMIT = 300;
const TAIL_LINES = 3;
const USAGE_LINE: Readonly<Record<'clean-room' | 'red-scope', Readonly<RegExp>>> = Object.freeze({
  'clean-room': Object.freeze(
    /^(?:unknown option: |missing option: |missing value for |missing roots: ).*$/mu,
  ),
  'red-scope': Object.freeze(/^usage: node .*$/mu),
});
const VERDICT_LINE: Readonly<Record<'clean-room' | 'red-scope', Readonly<RegExp>>> = Object.freeze({
  'clean-room': CLEAN_ROOM_VERDICT,
  'red-scope': RED_SCOPE_VERDICT,
});
const NX_TASK_LINE: Readonly<RegExp> = Object.freeze(/^(?:Failed tasks:|\s*✖\s+nx run )/mu);

export function toolFault(gate: GateName, why: string): Step {
  return { kind: 'failed', cause: `${GATE_TOOL_FAULT}: ${gate}: ${why.slice(0, WHY_LIMIT)}` };
}

export function missingToolFault(gate: GateName, path: string): Step {
  return toolFault(gate, `the main clone has no ${path}; install the main clone`);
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

function refusedStep(gate: GateName, ran: Ran): Step | undefined {
  if (gate !== 'clean-room' && gate !== 'red-scope') return undefined;
  if (ran.code === 0 || VERDICT_LINE[gate].test(ran.stdout)) return undefined;
  const line = USAGE_LINE[gate].exec(ran.stdout)?.[0];
  return line === undefined
    ? undefined
    : toolFault(gate, `refused the command line of the agent-director (${line.trim()})`);
}

export function verdictLess(gate: GateName, ran: Ran): Step {
  const tail = ran.stdout
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(-TAIL_LINES)
    .join(' | ');
  return (
    refusedStep(gate, ran) ??
    toolFault(
      gate,
      `exited with ${String(ran.code)} and printed no verdict line; last lines: ${tail}`,
    )
  );
}

export function nxFailedIn(text: string): boolean {
  return NX_TASK_LINE.test(uncolored(text));
}
