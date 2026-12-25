import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { API_REPORT_COMMAND, RED_REPOSITORY_COMMAND } from './gate-ci-names.ts';
import type { CiGateName } from './gate-ci-names.ts';
import { faultOf, nxFailedIn, verdictLess } from './gate-fault.ts';
import { failedTasksOf, uncolored } from './gate-parse.ts';
import { findingOf } from './gate-findings.ts';
import { executedOf } from './gate-executed.ts';
import { followUp } from './gate-run.ts';
import type { Gate, Ran } from './gate-run.ts';
import { LINT_PARTY, runsBeside, withNoTasksBefore } from './gate-lint-parts.ts';
import { taskBodyOf, taskTextOf } from './gate-task-lines.ts';
import type { Step } from './gate-types.ts';

export const API_REPORT_EXIT =
  'The director writes the report files again itself: run no generator and edit no report by hand. Fix the source that the finding names, for example a public export with no doc block, and send the change again. When the source is right, send `change` with no edited file, and the director writes the reports.';
const LINT_TASK = 'tools:changed-lint';
const FINDING: Readonly<RegExp> = Object.freeze(/^(\S+?):\d+:\d+ \S/u);
const LINT_SUMMARY: Readonly<RegExp> = Object.freeze(/^changed-lint: \d+ files, (\d+) findings$/u);
const SWEEP_FAILURE: Readonly<RegExp> = Object.freeze(
  /^changed-lint: Mechanical-sweep .+ in a hand-edit commit without the trailer$/u,
);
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
    const ran = await ctx.use(executedOf(g, 'api-report', API_REPORT_COMMAND));
    const found = failureOf('api-report', ran);
    if ('kind' in found) return found;
    const tasks = found.tasks.map((task) => taskTextOf(found.text, task));
    return {
      kind: 'follow-up',
      gate: 'api-report',
      findings: [
        findingOf(`the API report check failed: ${tasks.join('; ')}`, [ran.log], API_REPORT_EXIT),
      ],
      tasks: found.tasks,
    };
  });
}

function matcherOf(patterns: readonly string[]): (file: string) => boolean {
  const made = patterns.flatMap((source) => {
    const pattern = settleSync(() => new RegExp(source, 'u'));
    return pattern.kind === 'ok' ? [pattern.value] : [];
  });
  return (file) => made.some((pattern) => pattern.test(file));
}

interface LintReport {
  readonly findings: readonly { readonly file: string; readonly line: string }[];
  readonly sweeps: readonly string[];
  readonly counted: number | undefined;
}

function lintReportOf(text: string): LintReport {
  const lines = text.split(/\r?\n/u).map((line) => line.trim());
  const counts = lines.flatMap((line) => LINT_SUMMARY.exec(line)?.[1] ?? []);
  return {
    findings: lines.flatMap((line) => {
      const file = FINDING.exec(line)?.[1];
      return file === undefined ? [] : [{ file, line }];
    }),
    sweeps: lines.filter((line) => SWEEP_FAILURE.test(line)),
    counted: counts.length === 1 ? Number(counts[0]) : undefined,
  };
}

function shownOf(lines: readonly string[]): string {
  const more = lines.length > SHOWN ? ` | and ${String(lines.length - SHOWN)} more` : '';
  return `${lines.slice(0, SHOWN).join(' | ')}${more}`;
}

function lintTextOf(found: Failure, exact: boolean): string {
  if (!found.tasks.includes(LINT_TASK)) return '';
  const body = exact ? taskBodyOf(found.text, LINT_TASK) : undefined;
  return body === undefined ? found.text : body.join('\n');
}

interface RedJudge {
  readonly exact: boolean;
  readonly frozen: (file: string) => boolean;
}

function redStep(found: Failure, how: RedJudge): Step {
  const { exact, frozen } = how;
  const others = found.tasks.filter((task) => task !== LINT_TASK);
  const { findings, sweeps, counted } = lintReportOf(lintTextOf(found, exact));
  const own = findings.filter((finding) => frozen(finding.file)).map((finding) => finding.line);
  const parts = [
    ...others.map((task) => taskTextOf(found.text, task)),
    ...(own.length === 0 ? [] : [`${LINT_TASK} in files that GREEN may not edit: ${shownOf(own)}`]),
    ...(sweeps.length === 0 ? [] : [`${LINT_TASK} refused a sweep commit: ${shownOf(sweeps)}`]),
  ];
  if (parts.length > 0) {
    return followUp('red-repository', `a repository check failed: ${parts.join('; ')}`, [
      found.ran.log,
    ]);
  }
  if (findings.length === 0 || findings.length !== counted) {
    return verdictLess('red-repository', found.ran);
  }
  const left = 'changed-lint has findings outside the test files; GREEN repairs them';
  return { kind: 'ok', notes: [`red-repository: ${left}`] };
}

export function redRepository(g: Gate): Op<Step> {
  return op('gate-red-repository')(async (ctx) => {
    const here = { command: withNoTasksBefore(RED_REPOSITORY_COMMAND), party: LINT_PARTY };
    const how = (await ctx.use(runsBeside(g))) ? { here } : {};
    const ran = await ctx.use(executedOf(g, 'red-repository', RED_REPOSITORY_COMMAND, how));
    const found = failureOf('red-repository', ran);
    if ('kind' in found) return found;
    const { exactJudge = false, frozenPaths } = g.i.commands;
    return redStep(found, { exact: exactJudge, frozen: matcherOf(frozenPaths) });
  });
}
