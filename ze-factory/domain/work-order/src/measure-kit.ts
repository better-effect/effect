import type { Command, WorkState } from '@better-effect/zf-model';

export const MEASURE_STATES: readonly WorkState[] = Object.freeze(['plan', 'plan-review']);
export const MEASURE_INDEX = 'measurements.md';
export const BASE_CHECK_FILE = 'plan-base-check.txt';
export const CHANGED_LINT_FILE = 'changed-lint.txt';
export const MEASURE_LIMIT_MS = 600_000;
export const MEASURE_BASE = 'origin/main';
export const ISSUE_FILE = 'issue.md';
export const LINT_ARGS: readonly string[] = Object.freeze([
  'nx',
  'run',
  'tools:changed-lint',
  '--output-style=static',
]);
export const LINT_LINE = 'NX_DAEMON=false pnpm nx run tools:changed-lint --output-style=static';
const HOW_HEADING: Readonly<RegExp> = Object.freeze(/^## .*\bHow\b/u);
const FILE_HEADING: Readonly<RegExp> = Object.freeze(
  /^### (?:\d+[.)]\s+)?`?([^\s`:]+)(?::\d+(?:-\d+)?)?`?(?:\s+\(([^()]*)\))?\s*$/u,
);
const NOT_ON_MAIN: Readonly<RegExp> = Object.freeze(/^(?:new|moved|deleted)(?: file)?(?:,|$)/u);
const SAFE_PATH: Readonly<RegExp> = Object.freeze(/^[\w@.-]+(?:\/[\w@.-]+)+$/u);
const LINTABLE: Readonly<RegExp> = Object.freeze(/\.(?:[cm]?[jt]sx?)$/u);
const MAX_FILES = 60;

export function baseCheckArgs(file: string): readonly string[] {
  return [
    'nx',
    'run',
    'tools-plan-base-check:run',
    '--output-style=static',
    `--args=--file ${file}`,
  ];
}

export interface SourceCheck {
  readonly command: Command;
  readonly mainClone: string;
  readonly cwd: string;
  readonly file: string;
}

export function sourceBaseCheckWords(check: SourceCheck): readonly string[] {
  return [
    ...check.command.map((word, at) =>
      check.command[at - 1] === '--cwd'
        ? check.cwd
        : word.replaceAll('{mainClone}', check.mainClone),
    ),
    check.file,
  ];
}

export function sourceBaseCheckLine(check: SourceCheck): string {
  return sourceBaseCheckWords(check).join(' ');
}

export const UNPREPARED_WHY = 'the scratch room is not installed and not built';
export const LINT_ASK =
  'To measure it, end with `needs-input` and the request `run-target` with the target `changed-lint`, the project `tools`, the base `origin/main` and a `patch` that holds the planned edits, or one new empty line at the end of each listed file. A count that nobody measured is no critical finding of a plan review: only a finding that the check prints is one.\n';

export function baseCheckLine(file: string): string {
  return `NX_DAEMON=false pnpm nx run tools-plan-base-check:run --output-style=static --args="--file ${file}"`;
}

function safe(path: string): boolean {
  return (
    SAFE_PATH.test(path) &&
    LINTABLE.test(path) &&
    !path.split('/').some((part) => part === '.' || part === '..')
  );
}

export interface PlanHeading {
  readonly path: string;
  readonly note: string;
}

export function howLinesOf(issueText: string): readonly string[] {
  let inHow = false;
  return issueText.split('\n').filter((line) => {
    if (line.startsWith('## ')) inHow = HOW_HEADING.test(line);
    return inHow;
  });
}

export function planHeadingsOf(issueText: string): readonly PlanHeading[] {
  return howLinesOf(issueText).flatMap((line) => {
    const heading = FILE_HEADING.exec(line);
    const path = heading?.[1];
    return path === undefined ? [] : [{ path, note: heading?.[2]?.trim() ?? '' }];
  });
}

export function planFilesOf(issueText: string): readonly string[] {
  const kept = planHeadingsOf(issueText)
    .filter(({ path, note }) => safe(path) && !NOT_ON_MAIN.test(note))
    .map(({ path }) => path);
  return [...new Set(kept)].slice(0, MAX_FILES);
}

export interface MeasureReport {
  readonly line: string;
  readonly cwd: string;
  readonly code: number | undefined;
  readonly note: string | undefined;
  readonly output: string;
}

export function reportText(report: MeasureReport): string {
  const code = report.code === undefined ? 'none' : String(report.code);
  const note = report.note === undefined ? [] : [report.note];
  return `${[`$ ${report.line}`, `cwd: ${report.cwd}`, `exit code: ${code}`, ...note, '', report.output].join('\n')}\n`;
}

export function notRunText(line: string, why: string): string {
  return `$ ${line}\nexit code: none\nnot run: ${why}\n`;
}
