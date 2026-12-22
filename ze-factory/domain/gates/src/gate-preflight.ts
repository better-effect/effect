import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import { failed, followUp, runOf } from './gate-run.ts';
import type { Gate, Ran } from './gate-run.ts';
import {
  PREFLIGHT_COMMAND,
  PREFLIGHT_LOG_DIR,
  changedLintFailedIn,
  changedLintRanIn,
  changedLintTaskOf,
  failedTasksOf,
  groupLogFileOf,
  groupLogOf,
  parsePreflight,
  preflightVerdict,
  sameSpec,
} from './gate-parse.ts';
import type { GroupLine } from './gate-parse.ts';
import { failureReportOf, settleableTimeouts } from './gate-spec-parse.ts';
import type { Step } from './gate-types.ts';

export const LINT_NOT_ZERO = 'changed-lint did not report 0 findings';

const NOT_LINTED = 'nothing was linted';
export const LINT_NOT_RUN = 'changed-lint did not run in the repository group';
export const LINT_COULD_NOT_RUN = 'changed-lint could not run';
const RERUN_GROUP = 'affected';

function affectedLogOf(g: Gate, ran: Ran): Op<string> {
  return op('gate-affected-log')(async (ctx) => {
    const file = path.join(g.i.worktree, PREFLIGHT_LOG_DIR, `${RERUN_GROUP}.log`);
    const read = await ctx.use(attempt(g.d.readText(file)));
    return read.kind === 'ok' && read.value !== undefined
      ? read.value
      : groupLogOf(ran.stdout, RERUN_GROUP);
  });
}

function rerunTimedOut(g: Gate, ran: Ran, group: string): Op<boolean> {
  return op('gate-rerun-timed-out')(async (ctx) => {
    const files = settleableTimeouts(await ctx.use(affectedLogOf(g, ran)));
    if (files.length === 0) return false;
    const rerun = await ctx.use(
      runOf(
        g,
        `rerun-${group}`,
        ['node', `${g.i.mainClone}/node_modules/@rstest/core/bin/rstest.js`, 'run', ...files],
        { heavy: true, gate: 'preflight' },
      ),
    );
    return rerun.code === 0;
  });
}

function readOf(g: Gate, file: string): Op<string | undefined> {
  return op('gate-read-log')(async (ctx) => {
    const text = await ctx.use(attempt(g.d.readText(file)));
    return text.kind === 'ok' ? text.value : undefined;
  });
}

function repositoryLogOf(g: Gate): Op<string | undefined> {
  return readOf(g, path.join(g.i.worktree, PREFLIGHT_LOG_DIR, 'repository.log'));
}

function othersWhy(others: number): string {
  return `changed-lint and ${String(others)} other ${others === 1 ? 'task' : 'tasks'} failed`;
}

function lintWhy(others: number, setup: boolean): string {
  if (others > 0) return othersWhy(others);
  return setup ? LINT_COULD_NOT_RUN : LINT_NOT_ZERO;
}

function repositoryFailure(g: Gate, ran: Ran): Op<Step> {
  return op('gate-repository-failure')(async (ctx) => {
    const file = groupLogFileOf(ran.stdout, 'repository');
    const logs = [ran.log, ...(file === undefined ? [] : [file])];
    const text = (await ctx.use(repositoryLogOf(g))) ?? '';
    const tasks = failedTasksOf(text);
    const lint = changedLintTaskOf(tasks);
    if (!changedLintFailedIn(text)) {
      return followUp('preflight', 'the group repository failed', logs);
    }
    const full = lint?.fullLog;
    const fullText = full === undefined ? '' : ((await ctx.use(readOf(g, full))) ?? '');
    const others = tasks.filter((task) => task !== lint).length;
    const setup = `${text}\n${fullText}`.includes(NOT_LINTED);
    const why = lintWhy(others, setup);
    return followUp('preflight', why, [...logs, ...(full === undefined ? [] : [full])]);
  });
}

function lintMissing(g: Gate): Op<boolean> {
  return op('gate-lint-missing')(async (ctx) => {
    const text = await ctx.use(repositoryLogOf(g));
    return text === undefined || !changedLintRanIn(text);
  });
}

function groupFailure(g: Gate, ran: Ran, group: string): Op<Step> {
  return op('gate-group-failure')(async (ctx) => {
    if (group === 'repository') return ctx.use(repositoryFailure(g, ran));
    const file = groupLogFileOf(ran.stdout, group);
    return followUp('preflight', `the group ${group} failed`, [
      ran.log,
      ...(file === undefined ? [] : [file]),
    ]);
  });
}

function settledGroups(g: Gate, ran: Ran): Op<readonly GroupLine[]> {
  return op('gate-settled-groups')(async (ctx) => {
    let groups = parsePreflight(ran.stdout);
    for (const line of groups.filter((entry) => !entry.ok && entry.name === RERUN_GROUP)) {
      if (await ctx.use(rerunTimedOut(g, ran, line.name))) {
        groups = groups.map((entry) => (entry.name === line.name ? { ...entry, ok: true } : entry));
      }
    }
    return groups;
  });
}

const UNREAD_WHY = 'the group affected failed and its log names no failing spec';

function outsideWhy(specs: readonly string[], tasks: readonly string[]): string | undefined {
  const parts = [
    ...(specs.length === 0
      ? []
      : [
          `the group affected failed in specs that the RED commits did not change: ${specs.join(', ')}`,
        ]),
    ...(tasks.length === 0
      ? []
      : [
          `the group affected failed in tasks whose log names no failing spec: ${tasks.join(', ')}`,
        ]),
  ];
  return parts.length === 0 ? undefined : parts.join('; ');
}

function redFailuresOutside(g: Gate, ran: Ran): Op<string | undefined> {
  return op('gate-red-failures-outside')(async (ctx) => {
    const report = failureReportOf(await ctx.use(affectedLogOf(g, ran)));
    if (report.specs.length === 0 && report.unnamedTasks.length === 0) return UNREAD_WHY;
    const changed = await ctx.use(attempt(g.d.git.diff(g.i.worktree, 'origin/main...HEAD', true)));
    const files =
      changed.kind === 'failed'
        ? undefined
        : changed.value.split(/\r?\n/u).filter((line) => line.trim() !== '');
    const outside =
      files === undefined
        ? report.specs
        : report.specs.filter((spec) => !files.some((name) => sameSpec(spec, name)));
    return outsideWhy(outside, report.unnamedTasks);
  });
}

export function preflight(g: Gate): Op<Step> {
  return op('gate-preflight')(async (ctx) => {
    const ran = await ctx.use(runOf(g, 'preflight', PREFLIGHT_COMMAND, { heavy: true }));
    if (parsePreflight(ran.stdout).length === 0)
      return failed('gate-output: preflight printed no group line');
    const groups = await ctx.use(settledGroups(g, ran));
    const verdict = preflightVerdict(g.i.state, groups, g.i.expectedRedFailures);
    if (verdict.kind === 'fail') return ctx.use(groupFailure(g, ran, verdict.group));
    if (await ctx.use(lintMissing(g))) return followUp('preflight', LINT_NOT_RUN, [ran.log]);
    if (verdict.kind !== 'red-check') return { kind: 'ok' };
    const why = await ctx.use(redFailuresOutside(g, ran));
    return why === undefined ? { kind: 'ok' } : followUp('preflight', why, [ran.log]);
  });
}
