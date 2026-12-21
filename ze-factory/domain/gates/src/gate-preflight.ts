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
  failedSpecs,
  groupLogFileOf,
  groupLogOf,
  parsePreflight,
  preflightVerdict,
  sameSpec,
  timedOutSpecs,
} from './gate-parse.ts';
import type { GroupLine } from './gate-parse.ts';
import type { Step } from './gate-types.ts';

export const LINT_NOT_ZERO = 'changed-lint did not report 0 findings';

function rerunTimedOut(g: Gate, ran: Ran, group: string): Op<boolean> {
  return op('gate-rerun-timed-out')(async (ctx) => {
    const files = timedOutSpecs(groupLogOf(ran.stdout, group));
    if (files.length === 0) return false;
    const rerun = await ctx.use(
      runOf(
        g,
        `rerun-${group}`,
        ['node', `${g.i.mainClone}/node_modules/@rstest/core/bin/rstest.js`, 'run', ...files],
        { heavy: true },
      ),
    );
    return rerun.code === 0;
  });
}

function repositoryLintFailed(g: Gate): Op<boolean> {
  return op('gate-repository-lint')(async (ctx) => {
    const file = path.join(g.i.worktree, PREFLIGHT_LOG_DIR, 'repository.log');
    const text = await ctx.use(attempt(g.d.readText(file)));
    return text.kind === 'ok' && text.value !== undefined && changedLintFailedIn(text.value);
  });
}

function groupFailure(g: Gate, ran: Ran, group: string): Op<Step> {
  return op('gate-group-failure')(async (ctx) => {
    const file = groupLogFileOf(ran.stdout, group);
    const logs = [ran.log, ...(file === undefined ? [] : [file])];
    const lint = group === 'repository' && (await ctx.use(repositoryLintFailed(g)));
    return followUp('preflight', lint ? LINT_NOT_ZERO : `the group ${group} failed`, logs);
  });
}

function settledGroups(g: Gate, ran: Ran): Op<readonly GroupLine[]> {
  return op('gate-settled-groups')(async (ctx) => {
    let groups = parsePreflight(ran.stdout);
    for (const line of groups.filter((entry) => !entry.ok)) {
      if (await ctx.use(rerunTimedOut(g, ran, line.name))) {
        groups = groups.map((entry) => (entry.name === line.name ? { ...entry, ok: true } : entry));
      }
    }
    return groups;
  });
}

function redFailuresOutside(g: Gate, ran: Ran): Op<readonly string[]> {
  return op('gate-red-failures-outside')(async (ctx) => {
    const file = path.join(g.i.worktree, PREFLIGHT_LOG_DIR, 'affected.log');
    const read = await ctx.use(attempt(g.d.readText(file)));
    const log =
      read.kind === 'ok' && read.value !== undefined
        ? read.value
        : groupLogOf(ran.stdout, 'affected');
    const failing = failedSpecs(log);
    if (failing.length === 0) return [];
    const changed = await ctx.use(attempt(g.d.git.diff(g.i.worktree, 'origin/main...HEAD', true)));
    if (changed.kind === 'failed') return failing;
    const files = changed.value.split(/\r?\n/u).filter((line) => line.trim() !== '');
    return failing.filter((spec) => !files.some((name) => sameSpec(spec, name)));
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
    if (verdict.kind !== 'red-check') return { kind: 'ok' };
    const outside = await ctx.use(redFailuresOutside(g, ran));
    return outside.length === 0
      ? { kind: 'ok' }
      : followUp(
          'preflight',
          `the group affected failed in specs that the RED commits did not change: ${outside.join(', ')}`,
          [ran.log],
        );
  });
}
