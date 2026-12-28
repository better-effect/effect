import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { failureOf } from './gate-ci.ts';
import type { Failure } from './gate-ci.ts';
import { CI_GATE_COMMANDS } from './gate-ci-names.ts';
import type { RepositoryGateName } from './gate-ci-names.ts';
import { executedOf } from './gate-executed.ts';
import { findingOf, findingsFollowUp } from './gate-findings.ts';
import { readReport } from './gate-rstest-report.ts';
import type { Gate } from './gate-run.ts';
import { SHOWN_LINES, SHOWN_WIDTH, taskTextOf } from './gate-task-lines.ts';
import type { Step } from './gate-types.ts';

const COVERAGE_TASK = 'tools:behaviour-coverage';
const UNCOVERED: Readonly<RegExp> = Object.freeze(
  /^\S+: spec row \S+ has no test titled \[\S+\]$/u,
);

export const GREEN_REPOSITORY_EXIT =
  'CI runs the same check, so repair it now. When the finding is in no file of your change and origin/main gives it too, end with `blocked` and a cause that starts with `environment:`.';
export const RED_COVERAGE_EXIT =
  'Add a test with the id of each row that the approved plan covers. A row that the plan does not name is a plan gap: GREEN may add no test. Report the gap and name each row.';

const EXITS: Readonly<Record<RepositoryGateName, string>> = Object.freeze({
  'red-coverage': RED_COVERAGE_EXIT,
  'green-repository': GREEN_REPOSITORY_EXIT,
  'repo-checks': GREEN_REPOSITORY_EXIT,
});

function shownOf(lines: readonly string[]): string {
  const shown = lines.slice(0, SHOWN_LINES).map((line) => line.slice(0, SHOWN_WIDTH));
  const more = lines.length - shown.length;
  return [...shown, ...(more > 0 ? [`and ${String(more)} more in the log`] : [])].join(' | ');
}

function specLinesOf(lines: readonly string[]): readonly string[] {
  return readReport(lines).failures.map(({ path, title, messages }) =>
    [path, title ?? 'the file', messages[0] ?? 'no message'].join(': '),
  );
}

function namedOf(found: Failure, task: string): string {
  const lines = found.text.split(/\r?\n/u).map((line) => line.trimEnd());
  const named = task === COVERAGE_TASK ? lines.filter((line) => UNCOVERED.test(line)) : [];
  const listed = task === 'tools-repo-checks:test' ? specLinesOf(lines) : named;
  return listed.length === 0 ? taskTextOf(found.text, task) : `${task} (${shownOf(listed)})`;
}

export function repositoryGate(g: Gate, name: RepositoryGateName): Op<Step> {
  return op('gate-repository')(async (ctx) => {
    const ran = await ctx.use(executedOf(g, name, CI_GATE_COMMANDS[name]));
    const found = failureOf(name, ran);
    if ('kind' in found) return found;
    const findings = found.tasks.map((task) =>
      findingOf(`failed task ${namedOf(found, task)}`, [ran.log], EXITS[name]),
    );
    return findingsFollowUp(name, findings);
  });
}
