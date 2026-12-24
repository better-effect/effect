import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { API_REPORT_COMMAND, RED_REPOSITORY_COMMAND } from './gate-ci-names.ts';
import type { CiGateName } from './gate-ci-names.ts';
import { faultOf, nxFailedIn, verdictLess } from './gate-fault.ts';
import { failedTasksOf, uncolored } from './gate-parse.ts';
import { followUp, runOf } from './gate-run.ts';
import type { Gate, Ran } from './gate-run.ts';
import { taskTextOf } from './gate-task-lines.ts';
import type { Step } from './gate-types.ts';

const LINT_TASK = 'tools:changed-lint';
const FINDING: Readonly<RegExp> = Object.freeze(/^(\S+?):\d+:\d+ \S/u);
const SHOWN = 10;

interface Failure {
  readonly ran: Ran;
  readonly text: string;
  readonly tasks: readonly string[];
}

function failureOf(gate: CiGateName, ran: Ran): Failure | Step {
  const fault = faultOf(gate, ran);
  if (fault !== undefined) return fault;
  if (ran.code === 0) return { kind: 'ok' };
  if (!nxFailedIn(ran.stdout)) return verdictLess(gate, ran);
  const tasks = failedTasksOf(ran.stdout).map((task) => task.name);
  return { ran, text: uncolored(ran.stdout), tasks };
}

export function apiReport(g: Gate): Op<Step> {
  return op('gate-api-report')(async (ctx) => {
    const ran = await ctx.use(runOf(g, 'api-report', API_REPORT_COMMAND, { heavy: true }));
    const found = failureOf('api-report', ran);
    if ('kind' in found) return found;
    const tasks = found.tasks.map((task) => taskTextOf(found.text, task));
    return followUp('api-report', `the API report check failed: ${tasks.join('; ')}`, [ran.log]);
  });
}

function matcherOf(patterns: readonly string[]): (file: string) => boolean {
  const made = patterns.flatMap((source) => {
    const pattern = settleSync(() => new RegExp(source, 'u'));
    return pattern.kind === 'ok' ? [pattern.value] : [];
  });
  return (file) => made.some((pattern) => pattern.test(file));
}

function lintFindingsOf(text: string): readonly { readonly file: string; readonly line: string }[] {
  return text.split(/\r?\n/u).flatMap((raw) => {
    const line = raw.trim();
    const file = FINDING.exec(line)?.[1];
    return file === undefined ? [] : [{ file, line }];
  });
}

function shownOf(lines: readonly string[]): string {
  const more = lines.length > SHOWN ? ` | and ${String(lines.length - SHOWN)} more` : '';
  return `${lines.slice(0, SHOWN).join(' | ')}${more}`;
}

function redStep(found: Failure, frozen: (file: string) => boolean): Step {
  const others = found.tasks.filter((task) => task !== LINT_TASK);
  const findings = found.tasks.includes(LINT_TASK) ? lintFindingsOf(found.text) : [];
  const own = findings.filter((finding) => frozen(finding.file)).map((finding) => finding.line);
  if (others.length === 0 && own.length === 0) {
    const left = 'changed-lint has findings outside the test files; GREEN repairs them';
    return { kind: 'ok', notes: [`red-repository: ${left}`] };
  }
  const parts = [
    ...others.map((task) => taskTextOf(found.text, task)),
    ...(own.length === 0 ? [] : [`${LINT_TASK} in files that GREEN may not edit: ${shownOf(own)}`]),
  ];
  return followUp('red-repository', `a repository check failed: ${parts.join('; ')}`, [
    found.ran.log,
  ]);
}

export function redRepository(g: Gate): Op<Step> {
  return op('gate-red-repository')(async (ctx) => {
    const ran = await ctx.use(runOf(g, 'red-repository', RED_REPOSITORY_COMMAND, { heavy: true }));
    const found = failureOf('red-repository', ran);
    return 'kind' in found ? found : redStep(found, matcherOf(g.i.commands.frozenPaths));
  });
}
