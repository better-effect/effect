import { RUNNER_FAULT_WORDS } from '@better-effect/zf-model';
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
const PREFLIGHT_USAGE: Readonly<RegExp> = Object.freeze(/^preflight: usage: .*$/mu);
const NX_TASK_LINE: Readonly<RegExp> = Object.freeze(/^(?:Failed tasks:|\s*✖\s+nx run )/mu);

export function runnerFaultCause(cause: string): string {
  const at = RUNNER_FAULT_WORDS.map((word) => cause.indexOf(word)).find((index) => index >= 0);
  return at === undefined ? cause : `defect: ${cause.slice(at)}`;
}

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

function usageFault(gate: GateName, line: string | undefined): Step | undefined {
  return line === undefined
    ? undefined
    : toolFault(gate, `refused the command line of the agent-director (${line.trim()})`);
}

export function refusalOf(gate: GateName, ran: Ran): Step | undefined {
  if (ran.code === 0) return undefined;
  if (gate === 'preflight') return usageFault(gate, PREFLIGHT_USAGE.exec(ran.stdout)?.[0]);
  if (gate !== 'clean-room' && gate !== 'red-scope') return undefined;
  return VERDICT_LINE[gate].test(ran.stdout)
    ? undefined
    : usageFault(gate, USAGE_LINE[gate].exec(ran.stdout)?.[0]);
}

export function verdictLess(gate: GateName, ran: Ran): Step {
  const tail = ran.stdout
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(-TAIL_LINES)
    .join(' | ');
  return (
    refusalOf(gate, ran) ??
    toolFault(
      gate,
      `exited with ${String(ran.code)} and printed no verdict line; last lines: ${tail}`,
    )
  );
}

export function nxFailedIn(text: string): boolean {
  return NX_TASK_LINE.test(uncolored(text));
}

const NX_HEADLINE: Readonly<RegExp> = Object.freeze(/^\s*NX\s+\S/u);
const HEADLINE_LINES = 6;
const NX_OUT_OF_SYNC: Readonly<RegExp> = Object.freeze(
  /^\s*NX\s+The workspace is out of sync\s*$/mu,
);

export function nxOutOfSync(text: string): boolean {
  return NX_OUT_OF_SYNC.test(uncolored(text));
}

export function nxHeadlineOf(text: string): readonly string[] | undefined {
  const lines = uncolored(text)
    .split(/\r?\n/u)
    .map((line) => line.trim());
  const at = lines.findIndex((line) => NX_HEADLINE.test(line));
  if (at === -1) return undefined;
  return lines
    .slice(at, at + HEADLINE_LINES)
    .map((line) => line.replaceAll(/\s+/gu, ' '))
    .filter((line) => line !== '')
    .map((line, index) => (index === 0 ? line.replace(/^NX /u, 'NX   ') : line));
}
