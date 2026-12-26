import type { GateFinding } from '@better-effect/zf-model';
import { findingOf } from './gate-findings.ts';
import { failedTasksOf, uncolored } from './gate-parse.ts';
import type { Gate, Ran } from './gate-run.ts';
import { SHOWN_LINES, SHOWN_WIDTH, taskBodyOf, taskTextOf } from './gate-task-lines.ts';

const ERROR_LINES: readonly Readonly<RegExp>[] = Object.freeze([
  Object.freeze(/^(?<file>\S.*?)\((?<line>\d+),(?<column>\d+)\): error (?<message>TS\d+: .*)$/u),
  Object.freeze(/^(?<file>\S.*?):(?<line>\d+):(?<column>\d+) - error (?<message>TS\d+: .*)$/u),
  Object.freeze(/^(?<file>\S.*?):(?<line>\d+):(?<column>\d+): error (?<message>.*)$/u),
]);
const ESLINT_FILE: Readonly<RegExp> = Object.freeze(/^(?<file>\/\S.*\.[cm]?[jt]sx?)$/u);
const ESLINT_ERROR: Readonly<RegExp> = Object.freeze(
  /^\s+(?<line>\d+):(?<column>\d+)\s+error\s+(?<message>.*)$/u,
);

const TYPE_PROBLEM: Readonly<RegExp> = Object.freeze(/^\S.*?:\d+:\d+: TS\d+: /u);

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

function codeProblemsOf(log: string, root: string): readonly string[] {
  const problems = new Set<string>();
  let file = '';
  for (const text of log.split(/\r?\n/u)) {
    file = ESLINT_FILE.exec(text)?.groups?.['file'] ?? file;
    const problem = errorIn(text, file, root);
    if (problem !== undefined) problems.add(problem);
  }
  return [...problems];
}

function unreadTasksOf(log: string, root: string): readonly string[] {
  return failedTasksOf(log)
    .map((task) => task.name)
    .filter((task) => {
      const body = taskBodyOf(log, task);
      return body !== undefined && codeProblemsOf(body.join('\n'), root).length === 0;
    });
}

function shownOf(problems: readonly string[]): readonly string[] {
  const types = problems.filter((problem) => TYPE_PROBLEM.test(problem)).length;
  const others = problems.length - types;
  const typesShown = Math.min(types, Math.max(SHOWN_LINES / 2, SHOWN_LINES - others));
  const left = { types: typesShown, others: SHOWN_LINES - typesShown };
  return problems.filter((problem) => {
    const kind = TYPE_PROBLEM.test(problem) ? 'types' : 'others';
    left[kind] -= 1;
    return left[kind] >= 0;
  });
}

export function codeFindings(g: Gate, ran: Ran): readonly GateFinding[] {
  const log = uncolored(ran.stdout);
  const problems = codeProblemsOf(log, g.i.worktree);
  const more = problems.length - SHOWN_LINES;
  return [
    ...shownOf(problems).map((problem) => problem.slice(0, SHOWN_WIDTH)),
    ...(more > 0 ? [`and ${String(more)} more errors in the log`] : []),
    ...unreadTasksOf(log, g.i.worktree).map((task) => `failed task ${taskTextOf(log, task)}`),
  ].map((what) => findingOf(what, [ran.log]));
}
