import { taskTextOf } from './gate-task-lines.ts';
import path from 'node:path';
import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { attempt } from '@better-effect/zf-model';
import type { Gate, Ran } from './gate-run.ts';
import { PREFLIGHT_LOG_DIR, failedTasksOf, groupLogOf } from './gate-parse.ts';
import { rerunVerdict } from './gate-rstest-report.ts';
import { notRunProblem } from './gate-not-run.ts';
import { E2E_CONFIG, rstestRun } from './gate-rstest-run.ts';
import { failureReportOf, targetOf } from './gate-spec-parse.ts';
import { redRead, stubFromTouched } from './gate-red-cases.ts';
import type { FailureReport, SpecFailure } from './gate-spec-parse.ts';

export const UNREAD_WHY = 'the group affected failed and its log names no failing spec';

const GROUP = 'affected';
const RERUN_LIMIT = 20;
export const GRAPH_FILE = '.nx/workspace-data/project-graph.json';
const OWNED_TARGETS: readonly string[] = Object.freeze(['lint', 'typecheck', 'build']);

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

function graphNodesOf(
  text: string,
): readonly (readonly [string, Readonly<Record<string, unknown>>])[] {
  const parsed = settleSync((): unknown => JSON.parse(text));
  const nodes = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['nodes'] : undefined;
  return Object.entries(isRecord(nodes) ? nodes : {}).flatMap(([name, node]) => {
    const data = isRecord(node) ? node['data'] : undefined;
    return isRecord(data) ? [[name, data] as const] : [];
  });
}

export function rootsOfGraph(
  text: string | undefined,
  target?: string,
): ReadonlyMap<string, string> {
  const roots = new Map<string, string>();
  for (const [name, { root, targets }] of graphNodesOf(text ?? '')) {
    const has = target === undefined || (isRecord(targets) && Object.hasOwn(targets, target));
    if (typeof root === 'string' && has) roots.set(name, root);
  }
  return roots;
}

export function projectRootsOf(g: Gate): Op<ReadonlyMap<string, string>> {
  return op('gate-project-roots')(async (ctx) => {
    const text = await ctx.use(textOf(g, path.join(g.i.worktree, GRAPH_FILE)));
    return rootsOfGraph(text);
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

export function changedFilesOf(g: Gate): Op<ReadonlySet<string> | undefined> {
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

interface Rerun {
  readonly still: readonly SpecFailure[];
  readonly fault: string | undefined;
}

type GroupRerun =
  | { readonly kind: 'done'; readonly failed: readonly SpecFailure[] }
  | { readonly kind: 'fault'; readonly fault: string };

interface RerunPlace {
  readonly rstest: string;
  readonly index: number;
  readonly key: string;
}

function placeOf(input: RerunPlace): {
  readonly folder: string;
  readonly config: string | undefined;
} {
  const [folder = '', config = ''] = input.key.split('|');
  return { folder, config: config === '' ? undefined : config };
}

function togetherFirst(
  g: Gate,
  input: RerunPlace,
  group: readonly SpecFailure[],
): Op<readonly SpecFailure[]> {
  return op('gate-rerun-together')(async (ctx) => {
    if (group.length < 2) return group;
    const { folder, config } = placeOf(input);
    const paths = group.map((spec) => spec.path);
    const ran = await ctx.use(
      rstestRun(g, {
        name: `rerun-${GROUP}-${String(input.index)}-all`,
        rstest: input.rstest,
        cwd: folder,
        paths,
        config,
      }),
    );
    if (ran.kind === 'fault') return group;
    const verdict = rerunVerdict(ran.read, paths);
    if (verdict === 'passed') return [];
    const named = new Set(ran.read.failures.map((failure) => failure.path));
    const failing = group.filter((spec) => named.has(spec.path));
    const complete = (ran.read.counts?.testFiles ?? 0) >= paths.length;
    return verdict === 'failed' && complete && failing.length > 0 ? failing : group;
  });
}

function rerunGroup(g: Gate, input: RerunPlace, group: readonly SpecFailure[]): Op<GroupRerun> {
  return op('gate-rerun-group')(async (ctx) => {
    const { folder, config } = placeOf(input);
    const alone = await ctx.use(togetherFirst(g, input, group));
    const failed: SpecFailure[] = [];
    for (const [at, spec] of alone.entries()) {
      const ran = await ctx.use(
        rstestRun(g, {
          name: `rerun-${GROUP}-${String(input.index)}-${String(at + 1)}`,
          rstest: input.rstest,
          cwd: folder,
          paths: [spec.path],
          config,
        }),
      );
      if (ran.kind === 'fault') return { kind: 'fault', fault: ran.why };
      const one = rerunVerdict(ran.read, [spec.path]);
      if (one === 'unread') {
        return {
          kind: 'fault',
          fault: `the rerun of ${spec.path} printed no report that names it`,
        };
      }
      if (one === 'failed') failed.push(spec);
    }
    return { kind: 'done', failed };
  });
}

function rerunStill(g: Gate, specs: readonly SpecFailure[], graphRead: boolean): Op<Rerun> {
  return op('gate-rerun-timed-out')(async (ctx) => {
    const still: SpecFailure[] = [];
    const rstest = `${g.i.mainClone}/node_modules/@rstest/core/bin/rstest.js`;
    if (!(await ctx.use(g.d.exists(rstest)))) {
      return { still, fault: `the main clone has no ${rstest}; install the main clone` };
    }
    let index = 0;
    for (const [key, group] of rerunGroups(specs)) {
      index += 1;
      if (key.startsWith('|')) {
        if (!graphRead) return { still, fault: 'the project graph of the worktree cannot be read' };
        still.push(...group);
        continue;
      }
      const result = await ctx.use(rerunGroup(g, { rstest, index, key }, group));
      if (result.kind === 'fault') return { still, fault: result.fault };
      still.push(...result.failed);
    }
    return { still, fault: undefined };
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
  readonly loads: readonly string[];
  readonly expectedRed: boolean;
}): string | undefined {
  const { report, others, outside, loads, expectedRed } = parts;
  const specsWhy = expectedRed
    ? 'the group affected failed in specs that the RED commits did not change'
    : 'the group affected failed in specs';
  const lines = [
    ...loads,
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

export type AffectedProblem =
  | {
      readonly kind: 'none';
      readonly red: readonly SpecFailure[];
      readonly notes: readonly string[];
    }
  | { readonly kind: 'problem'; readonly why: string; readonly outsideOnly: boolean }
  | { readonly kind: 'fault'; readonly why: string };

function noneOf(red: readonly SpecFailure[], notes: readonly string[]): AffectedProblem {
  return { kind: 'none', red, notes };
}

interface Judgement {
  readonly outside: readonly SpecFailure[];
  readonly loads: readonly string[];
  readonly red: readonly SpecFailure[];
  readonly notes: readonly string[];
  readonly fault: string | undefined;
}

function judgementOf(g: Gate, report: FailureReport, expectedRed: boolean): Op<Judgement> {
  return op('gate-red-judgement')(async (ctx) => {
    const changed = expectedRed ? await ctx.use(changedFilesOf(g)) : undefined;
    const isChanged = (spec: SpecFailure): boolean =>
      spec.repoPath !== undefined && changed?.has(spec.repoPath) === true;
    const inside = report.specs.filter(isChanged);
    const away = report.specs.filter((spec) => !isChanged(spec));
    const place = { root: g.i.worktree, touched: changed ?? new Set<string>() };
    const accepted = away.filter((spec) => !spec.onlyTimeouts && stubFromTouched(spec, place));
    const plain = inside.filter((spec) => !spec.onlyTimeouts && spec.cases.length === 0);
    if (plain.length > 0) {
      const fault = `the log of the group affected holds no rstest md report for ${names(plain)}; the gate environment must print it`;
      return { outside: [], loads: [], red: [], notes: [], fault };
    }
    const read = await ctx.use(redRead(g, inside, place));
    const notes = [
      ...(read.oldCases.length === 0
        ? []
        : [`existing cases that fail on a stub at RED: ${read.oldCases.join(', ')}`]),
      ...(read.oldValues.length === 0
        ? []
        : [
            `existing cases that fail at RED on a value, accepted because expectedRedFailures is true: ${read.oldValues.join(', ')}`,
          ]),
      ...(read.loadStubs.length === 0
        ? []
        : [
            `RED specs that hit a stub of the change while they load: ${read.loadStubs.join(', ')}`,
          ]),
      ...(accepted.length === 0
        ? []
        : [
            `failing specs accepted at RED, their stub error comes from a file of the change: ${names(accepted)}`,
          ]),
    ];
    return {
      outside: away.filter((spec) => !accepted.includes(spec)),
      loads: [...read.loadErrors, ...read.oldFaults],
      red: [...read.red, ...accepted],
      notes,
      fault: read.fault,
    };
  });
}

const NOT_RUN_MARK = ' (not run)';

export function stoppedEarly(report: FailureReport, expectedRed: boolean): FailureReport {
  const named = report.specs.length > 0 || report.otherTasks.length > 0;
  const onlyNotRun = report.unread.every((name) => name.endsWith(NOT_RUN_MARK));
  return named && onlyNotRun && !expectedRed ? { ...report, unread: [] } : report;
}

function unreadFault(report: FailureReport): string | undefined {
  return report.unread.length === 0
    ? undefined
    : `the group affected failed in tasks whose log names no failing spec: ${report.unread.join(', ')}`;
}

function rerunOutside(g: Gate, outside: readonly SpecFailure[], graphRead: boolean): Op<Rerun> {
  return op('gate-rerun-outside')(async (ctx) => {
    if (outside.length === 0 || outside.length > RERUN_LIMIT) {
      return { still: outside, fault: undefined };
    }
    return ctx.use(rerunStill(g, outside, graphRead));
  });
}

export const RED_FLAG_HINT =
  'Set `expectedRedFailures` to true in the result when these failures are your RED cases.';

function inDiff(g: Gate, specs: readonly SpecFailure[]): Op<number> {
  return op('gate-specs-in-diff')(async (ctx) => {
    if (specs.length === 0) return 0;
    const changed = await ctx.use(changedFilesOf(g));
    if (changed === undefined) return 0;
    return specs.filter((spec) => spec.repoPath !== undefined && changed.has(spec.repoPath)).length;
  });
}

function problemOf(
  g: Gate,
  found: { readonly why: string; readonly still: readonly SpecFailure[]; readonly clean: boolean },
): Op<AffectedProblem> {
  return op('gate-affected-problem-of')(async (ctx) => {
    const own = await ctx.use(inDiff(g, found.still));
    const hint = g.i.state === 'red' && !g.i.expectedRedFailures && own > 0;
    return {
      kind: 'problem',
      why: hint ? `${found.why}. ${RED_FLAG_HINT}` : found.why,
      outsideOnly: found.clean && own === 0,
    };
  });
}

export function affectedProblem(g: Gate, ran: Ran): Op<AffectedProblem> {
  return op('gate-affected-problem')(async (ctx) => {
    const log = await ctx.use(affectedLogOf(g, ran));
    const place = {
      root: g.i.worktree,
      projectRoots: await ctx.use(projectRootsOf(g)),
      fullLogs: await ctx.use(fullLogsOf(g, log)),
    };
    const expectedRed = g.i.state === 'red' && g.i.expectedRedFailures;
    const report = stoppedEarly(failureReportOf(log, place), expectedRed);
    const unread = unreadFault(report);
    if (unread !== undefined) return { kind: 'fault', why: unread };
    const others = report.otherTasks.filter((task) => !owned(task, expectedRed));
    const judged = await ctx.use(judgementOf(g, report, expectedRed));
    if (judged.fault !== undefined) return { kind: 'fault', why: judged.fault };
    const { loads, red, notes } = judged;
    if (report.specs.length === 0 && others.length === 0 && report.otherTasks.length === 0) {
      return { kind: 'fault', why: UNREAD_WHY };
    }
    const rerun = await ctx.use(rerunOutside(g, judged.outside, place.projectRoots.size > 0));
    if (rerun.fault !== undefined) return { kind: 'fault', why: rerun.fault };
    const why = whyOf({
      report: { ...report, unread: [] },
      others: others.map((task) => taskTextOf(log, task)),
      outside: rerun.still,
      loads,
      expectedRed,
    });
    if (why === undefined) {
      const left = await ctx.use(notRunProblem(g, report, expectedRed));
      return left ?? noneOf(red, notes);
    }
    return ctx.use(
      problemOf(g, { why, still: rerun.still, clean: others.length + loads.length === 0 }),
    );
  });
}
