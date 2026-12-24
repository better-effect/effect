import type { Ran } from '@better-effect/zf-ports';

export const PREPARE_FAULT_FILE = 'prepare-failed.md';
export const PREPARE_FAULT_WHAT =
  'The prepare build of the worktree failed on files that your branch changes. Fix them first.';

const SHOWN_LINES = 20;
const LINE_WIDTH = 300;
const MIN_TAIL_PARTS = 2;
const FENCE = '```';
const ERROR_WORD: Readonly<RegExp> = Object.freeze(/\berror\b/iu);

function tailsOf(file: string): readonly string[] {
  const parts = file.split('/');
  const count = Math.max(parts.length - MIN_TAIL_PARTS + 1, 1);
  return Array.from({ length: count }, (_, at) => parts.slice(at).join('/'));
}

function namesFile(line: string, tails: readonly string[]): boolean {
  return tails.some((tail) => line.includes(tail));
}

export function branchFaultLines(output: string, changed: readonly string[]): readonly string[] {
  const tails = changed.filter((file) => file.trim() !== '').flatMap(tailsOf);
  if (tails.length === 0) return [];
  return output
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => ERROR_WORD.test(line) && namesFile(line, tails))
    .slice(0, SHOWN_LINES)
    .map((line) => line.slice(0, LINE_WIDTH));
}

export function branchFaultText(input: {
  readonly command: string;
  readonly lines: readonly string[];
  readonly log: string;
}): string {
  return [
    '# The prepare failed on your branch: fix it',
    '',
    `The agent-director prepared your worktree. The command \`${input.command}\` failed.`,
    'The lines below name files that your branch changes. The other prepare steps ran.',
    'Fix these files first and commit them. Then go on with the step of your order.',
    `The full log is \`${input.log}\`.`,
    '',
    FENCE,
    ...input.lines,
    FENCE,
    '',
  ].join('\n');
}

const NX_PROGRAM = 'nx';
const TIMEOUT_TEXT: Readonly<RegExp> = Object.freeze(/: no end after \d+ ms$/u);

export function timedOut(ran: Ran): boolean {
  return ran.kind === 'error' && TIMEOUT_TEXT.test(ran.text);
}

export function passedRan(ran: Ran): boolean {
  return ran.kind === 'ran' && ran.output.code === 0;
}

export function branchFaultOf(
  changed: readonly string[] | undefined,
  ran: Ran,
  args: readonly string[],
  log: string,
): string | undefined {
  if (changed === undefined || ran.kind !== 'ran' || args[0] !== NX_PROGRAM) return undefined;
  const lines = branchFaultLines(`${ran.output.stdout}\n${ran.output.stderr}`, changed);
  if (lines.length === 0) return undefined;
  return branchFaultText({ command: `pnpm ${args.join(' ')}`, lines, log });
}
