import type { FollowUp } from '@better-effect/zf-model';

export const LINE_MAX = 2_000;
export const TEST_REQUEST =
  'Read the work order and return text only in the run folder. Read and search files with your file tools, or with a shell command that only reads. Do not run builds, tests or a command that changes a file, and do not change repository files. The director executes and verifies changes.';

export const CODE_REQUEST =
  'Read the work order. Edit the files of the worktree with your file tools and write other files only in the run folder. Read and search files with your file tools, or with a shell command that only reads. Do not run builds, tests or a command that changes a file. Make no commit. The director commits your change and verifies it.';

export const ROUTE_NOTE =
  'This is a work order of the agent-director. The work of this order is approved: do not plan it as a new task and do not ask for an approval of it. The work order file is your route, also when the AGENTS.md of your folder names no route for a work order.';

export interface OrderLineInput {
  readonly agentId: string;
  readonly model: string;
  readonly runId: string;
  readonly workOrder: string;
  readonly editsTree?: boolean;
}
export type Line =
  | { readonly line: string; readonly proof: string }
  | { readonly unsafe: readonly string[] };

const UNSAFE_CHARACTERS: ReadonlySet<string> = Object.freeze(new Set(['`', "'", '"', '$', '\\']));
const CONTROL_LIMIT = 32;
const DELETE_CODE = 127;

function isControl(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return code < CONTROL_LIMIT || code === DELETE_CODE;
}

export function unsafeOf(text: string): readonly string[] {
  const found = new Set<string>();
  for (const character of text) {
    if (UNSAFE_CHARACTERS.has(character) || isControl(character)) found.add(character);
  }
  return text.length > LINE_MAX ? [...found, 'length'] : [...found];
}

function checked(line: string, proof: string): Line {
  const unsafe = unsafeOf(line);
  return unsafe.length > 0 ? { unsafe } : { line, proof };
}

export function orderLine(input: OrderLineInput): Line {
  const line = `You are worker ${input.agentId}, model ${input.model}. Work order ${input.runId}: read the file ${input.workOrder} and do exactly what it says. ${ROUTE_NOTE} ${input.editsTree === true ? CODE_REQUEST : TEST_REQUEST}`;
  return checked(line, input.runId);
}

function followText(input: FollowUp): string {
  switch (input.kind) {
    case 'inputs':
      return `Work order ${input.runId}, round ${String(input.round)}: the inputs that you asked for are ready. Read the file ${input.file} and go on.`;
    case 'gate':
      return `Work order ${input.runId}, round ${String(input.round)}: a gate failed. Read the file ${input.file}, repair it and write the result file again.`;
    case 'refused':
      return `Work order ${input.runId}, round ${String(input.round)}: your result was refused. Read the file ${input.file}, repair it and write the result file again.`;
    case 'nudge':
      return `Work order ${input.runId}, nudge ${String(input.nudge)}: you ended the turn and the result file is missing. Write ${input.resultFile} as the work order says, then end the turn.`;
    default:
      return input satisfies never;
  }
}

export function followUpLine(input: FollowUp): Line {
  const line = followText(input);
  return checked(line, line.slice(0, line.indexOf(':')));
}
