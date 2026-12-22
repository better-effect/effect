import path from 'node:path';
import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { attempt } from '@better-effect/zf-model';
import { runOf } from './gate-run.ts';
import type { Gate, Ran } from './gate-run.ts';
import { PREFLIGHT_LOG_DIR, failedTasksOf, groupLogOf } from './gate-parse.ts';
import { failureReportOf, targetOf } from './gate-spec-parse.ts';
import type { FailureReport, SpecFailure } from './gate-spec-parse.ts';

export const UNREAD_WHY = 'the group affected failed and its log names no failing spec';

const GROUP = 'affected';
const GRAPH_FILE = '.nx/workspace-data/project-graph.json';
const OWNED_TARGETS: readonly string[] = Object.freeze(['lint', 'typecheck', 'build']);
const E2E_CONFIG = 'rstest.e2e.config.ts';

function textOf(g: Gate, file: string): Op<string | undefined> {
  return op('gate-affected-read')(async (ctx) => {
    const read = await ctx.use(attempt(g.d.readText(file)));
    return read.kind === 'ok' ? read.value : undefined;
  });
}

function affectedLogOf(g: Gate, ran: Ran): Op<string> {
  return op('gate-affected-log')(async (ctx) => {
    const file = path.join(g.i.worktree, PREFLIGHT_LOG_DIR, `${GROUP}.log`);
    return (await ctx.use(textOf(g, file))) ?? groupLogOf(ran.stdout, GROUP);
  });
}

function projectRootsOf(g: Gate): Op<ReadonlyMap<string, string>> {
  return op('gate-project-roots')(async (ctx) => {
    const text = await ctx.use(textOf(g, path.join(g.i.worktree, GRAPH_FILE)));
    const parsed = settleSync((): unknown => JSON.parse(text ?? ''));
    const nodes =
      parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['nodes'] : undefined;
    const roots = new Map<string, string>();
    for (const [name, node] of Object.entries(isRecord(nodes) ? nodes : {})) {
      const data = isRecord(node) ? node['data'] : undefined;
      const root = isRecord(data) ? data['root'] : undefined;
      if (typeof root === 'string') roots.set(name, root);
    }
    return roots;
  });
}

function fullLogsOf(g: Gate, log: string): Op<ReadonlyMap<string, string>> {
  return op('gate-full-logs')(async (ctx) => {
    const found = new Map<string, string>();
    for (const task of failedTasksOf(log)) {
      if (task.fullLog === undefined) continue;
      const text = await ctx.use(textOf(g, task.fullLog));
      if (text !== undefined) found.set(task.name, text);
    }
    return found;
  });
}

function changedFilesOf(g: Gate): Op<ReadonlySet<string> | undefined> {
  return op('gate-changed-files')(async (ctx) => {
    const changed = await ctx.use(attempt(g.d.git.diff(g.i.worktree, 'origin/main...HEAD', true)));
    return changed.kind === 'failed'
      ? undefined
      : new Set(changed.value.split(/\r?\n/u).filter((line) => line.trim() !== ''));
  });
}

function rerunGroups(specs: readonly SpecFailure[]): ReadonlyMap<string, readonly SpecFailure[]> {
  const groups = new Map<string, SpecFailure[]>();
  for (const spec of specs) {
    const e2e = spec.task !== undefined && targetOf(spec.task).startsWith('e2e');
    const key = `${spec.folder ?? ''}|${e2e ? E2E_CONFIG : ''}`;
    groups.set(key, [...(groups.get(key) ?? []), spec]);
  }
  return groups;
}

function rerunStill(g: Gate, specs: readonly SpecFailure[]): Op<readonly SpecFailure[]> {
  return op('gate-rerun-timed-out')(async (ctx) => {
    const still: SpecFailure[] = [];
    let index = 0;
    for (const [key, group] of rerunGroups(specs)) {
      const [folder = '', config = ''] = key.split('|');
      index += 1;
      if (folder === '') {
        still.push(...group);
        continue;
      }
      const rstest = `${g.i.mainClone}/node_modules/@rstest/core/bin/rstest.js`;
      const command = [
        'node',
        rstest,
        'run',
        ...(config === '' ? [] : ['--config', config]),
        ...group.map((spec) => spec.path),
      ];
      const ran = await ctx.use(
        runOf(g, `rerun-${GROUP}-${String(index)}`, command, {
          heavy: true,
          gate: 'preflight',
          cwd: folder,
        }),
      );
      if (ran.code !== 0) still.push(...group);
    }
    return still;
  });
}

function owned(task: string, expectedRed: boolean): boolean {
  return expectedRed && OWNED_TARGETS.includes(targetOf(task));
}

function names(specs: readonly SpecFailure[]): string {
  return specs.map((spec) => spec.repoPath ?? spec.path).join(', ');
}

function whyOf(parts: {
  readonly report: FailureReport;
  readonly others: readonly string[];
  readonly outside: readonly SpecFailure[];
  readonly expectedRed: boolean;
}): string | undefined {
  const { report, others, outside, expectedRed } = parts;
  const specsWhy = expectedRed
    ? 'the group affected failed in specs that the RED commits did not change'
    : 'the group affected failed in specs';
  const lines = [
    ...(outside.length === 0 ? [] : [`${specsWhy}: ${names(outside)}`]),
    ...(report.unread.length === 0
      ? []
      : [
          `the group affected failed in tasks whose log names no failing spec: ${report.unread.join(', ')}`,
        ]),
    ...(others.length === 0
      ? []
      : [`the group affected failed in tasks that are no test: ${others.join(', ')}`]),
  ];
  return lines.length === 0 ? undefined : lines.join('; ');
}

export function affectedProblem(g: Gate, ran: Ran): Op<string | undefined> {
  return op('gate-affected-problem')(async (ctx) => {
    const log = await ctx.use(affectedLogOf(g, ran));
    const place = {
      root: g.i.worktree,
      projectRoots: await ctx.use(projectRootsOf(g)),
      fullLogs: await ctx.use(fullLogsOf(g, log)),
    };
    const report = failureReportOf(log, place);
    const expectedRed = g.i.state === 'red' && g.i.expectedRedFailures;
    const others = report.otherTasks.filter((task) => !owned(task, expectedRed));
    const changed = expectedRed ? await ctx.use(changedFilesOf(g)) : undefined;
    const outside = report.specs.filter(
      (spec) => !(spec.repoPath !== undefined && changed?.has(spec.repoPath) === true),
    );
    const real = outside.filter((spec) => !spec.onlyTimeouts);
    const settled = whyOf({ report, others, outside: real, expectedRed });
    if (settled !== undefined) return settled;
    if (report.specs.length === 0 && others.length === 0) return UNREAD_WHY;
    const timeouts = outside.filter((spec) => spec.onlyTimeouts);
    const still = timeouts.length === 0 ? [] : await ctx.use(rerunStill(g, timeouts));
    return whyOf({ report: { ...report, unread: [] }, others: [], outside: still, expectedRed });
  });
}
