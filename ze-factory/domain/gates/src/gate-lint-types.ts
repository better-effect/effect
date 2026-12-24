import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { GateFinding } from '@better-effect/zf-model';
import { findingOf } from './gate-findings.ts';
import { LINT_TYPES_COMMAND, uncolored } from './gate-parse.ts';
import type { Gate, Ran } from './gate-run.ts';
import { SHOWN_LINES, SHOWN_WIDTH } from './gate-task-lines.ts';
import type { Step } from './gate-types.ts';

const ERROR_LINES: readonly Readonly<RegExp>[] = Object.freeze([
  Object.freeze(/^(?<file>\S.*?)\((?<line>\d+),(?<column>\d+)\): error (?<message>TS\d+: .*)$/u),
  Object.freeze(/^(?<file>\S.*?):(?<line>\d+):(?<column>\d+) - error (?<message>TS\d+: .*)$/u),
  Object.freeze(/^(?<file>\S.*?):(?<line>\d+):(?<column>\d+): error (?<message>.*)$/u),
]);
const ESLINT_FILE: Readonly<RegExp> = Object.freeze(/^(?<file>\/\S.*\.[cm]?[jt]sx?)$/u);
const ESLINT_ERROR: Readonly<RegExp> = Object.freeze(
  /^\s+(?<line>\d+):(?<column>\d+)\s+error\s+(?<message>.*)$/u,
);

function problemOf(found: RegExpExecArray, file: string, root: string): string {
  const { line = '', column = '', message = '' } = found.groups ?? {};
  const shown = file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file;
  return `${shown}:${line}:${column}: ${message.trim().replaceAll(/\s+/gu, ' ')}`;
}

function errorIn(text: string, file: string, root: string): string | undefined {
  for (const pattern of ERROR_LINES) {
    const found = pattern.exec(text);
    if (found !== null) return problemOf(found, found.groups?.['file'] ?? '', root);
  }
  const listed = file === '' ? null : ESLINT_ERROR.exec(text);
  return listed === null ? undefined : problemOf(listed, file, root);
}

export function codeProblemsOf(log: string, root: string): readonly string[] {
  const problems = new Set<string>();
  let file = '';
  for (const text of uncolored(log).split(/\r?\n/u)) {
    file = ESLINT_FILE.exec(text)?.groups?.['file'] ?? file;
    const problem = errorIn(text, file, root);
    if (problem !== undefined) problems.add(problem);
  }
  return [...problems];
}

export function codeFindings(g: Gate, ran: Ran): readonly GateFinding[] {
  const problems = codeProblemsOf(ran.stdout, g.i.worktree);
  const more = problems.length - SHOWN_LINES;
  return [
    ...problems.slice(0, SHOWN_LINES).map((problem) => problem.slice(0, SHOWN_WIDTH)),
    ...(more > 0 ? [`and ${String(more)} more errors in the log`] : []),
  ].map((what) => findingOf(what, [ran.log]));
}

function unchanged(g: Gate): Op<boolean> {
  return op('gate-lint-types-unchanged')(async (ctx) => {
    const diff = await ctx.use(attempt(g.d.git.diff(g.i.worktree, 'origin/main...HEAD', true)));
    return diff.kind === 'ok' && diff.value.trim() === '';
  });
}

export function lintTypes(
  g: Gate,
  run: (command: readonly string[], describe: typeof codeFindings) => Op<Step>,
): Op<Step> {
  return op('gate-lint-types')(async (ctx) => {
    if (await ctx.use(unchanged(g))) return { kind: 'ok' };
    return ctx.use(run(LINT_TYPES_COMMAND, codeFindings));
  });
}
