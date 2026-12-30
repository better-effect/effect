import { agentIDOf, runIDOf } from '@better-effect/zf-model';
import type { WorkState } from '@better-effect/zf-model';

export const AHEAD_SLOT = 'ahead';
export const AHEAD_FILE = 'ahead-prepared';
export const AHEAD_ROWS: readonly number[] = Object.freeze([3, 4, 8, 9]);
export const AHEAD_STATES: readonly WorkState[] = Object.freeze(['red', 'green']);
export const MANIFEST_PATHS: readonly string[] = Object.freeze([
  'pnpm-lock.yaml',
  '*pnpm-workspace.yaml',
  '.npmrc',
  '.pnpmfile.cjs',
  '*package.json',
]);

export function isManifest(path: string): boolean {
  return MANIFEST_PATHS.some((form) =>
    form.startsWith('*') ? path.endsWith(form.slice(1)) : path === form,
  );
}

const AHEAD_MARK: Readonly<RegExp> = Object.freeze(/\/ahead@\d{8}T\d{6}Z$/u);
const NOTE_LINES = 5;

export interface AheadNote {
  readonly sha: string;
  readonly state: WorkState;
  readonly issue: number;
  readonly branch: string;
  readonly at: string;
}

export function aheadMarkOf(login: string, machine: string, now: number): string {
  return runIDOf(agentIDOf(login, machine, AHEAD_SLOT), now);
}

export function isAheadMark(mark: string | undefined): boolean {
  return mark !== undefined && AHEAD_MARK.test(mark);
}

export function aheadNoteText(note: AheadNote): string {
  return `${[note.sha, note.state, String(note.issue), note.branch, note.at].join('\n')}\n`;
}

function stateOf(text: string): WorkState | undefined {
  return AHEAD_STATES.find((state) => state === text);
}

function isWhole(lines: readonly string[]): boolean {
  const [sha = '', , , branch = '', at = ''] = lines;
  return lines.length >= NOTE_LINES && sha !== '' && branch !== '' && at !== '';
}

function issueOf(text: string): number | undefined {
  const issue = Number(text);
  return Number.isInteger(issue) && issue > 0 ? issue : undefined;
}

export function parseAheadNote(text: string | undefined): AheadNote | undefined {
  if (text === undefined) return undefined;
  const lines = text.split('\n').map((line) => line.trim());
  const [sha = '', word = '', number = '', branch = '', at = ''] = lines;
  const state = stateOf(word);
  const issue = issueOf(number);
  if (!isWhole(lines) || state === undefined || issue === undefined) return undefined;
  return { sha, state, issue, branch, at };
}
