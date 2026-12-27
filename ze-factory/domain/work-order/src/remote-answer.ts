import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { WorkOrder } from '@better-effect/zf-model';
import { readReport } from '@better-effect/zf-gates';
import type { RemoteAnswer, RemoteTree, RemoteUnit, RemoteUnitRun } from '@better-effect/zf-ports';
import type { Planned } from './answer-plan.ts';
import { lastLines } from './inputs.ts';
import { MEASURE_BASE } from './measure-kit.ts';
import { PATCH_APPLIED, namedPatch } from './plan-proof.ts';
import { SYNC_STEP, requestStepsOf } from './prepare-steps.ts';
import { askedOf, input } from './request-kinds.ts';
import type { Gathered, RequestContext } from './request-kinds.ts';
import { isRunRequest } from './run-requests.ts';
import type { RunRequest } from './run-requests.ts';
import { namesOfRound, runRequestProblemsOf, targetLogName } from './run-rules.ts';
import { resolvedAt } from './run-tree.ts';
import { scratchTargetOf } from './scratch-request.ts';
import { noteOf } from './spec-run.ts';
import type { SpecRun } from './spec-run.ts';
import { TARGET_OUTPUT_LINES } from './target-run.ts';
import { reportOf } from './test-report.ts';

export const TARGETS_PER_RUN = 2;
const TARGET_WEIGHT = 5;

interface RemotePart {
  readonly item: Planned;
  readonly request: RunRequest;
  readonly tree: RemoteTree;
  readonly named: string;
  readonly website: boolean;
}

export interface RemoteGroup {
  readonly parts: readonly RemotePart[];
  readonly index: number;
}

type Place = Pick<RemotePart, 'tree' | 'named'>;

function basePlace(order: WorkOrder, base: string | undefined): Place {
  const named = base ?? (order.pull === null ? MEASURE_BASE : 'issue-branch');
  if (named === MEASURE_BASE) return { tree: { ours: MEASURE_BASE }, named };
  const ours = `origin/${scratchTargetOf(order).branch}`;
  return named === 'issue-branch'
    ? { tree: { ours }, named }
    : { tree: { ours, theirs: MEASURE_BASE }, named };
}

function placeOf(
  context: RequestContext,
  order: WorkOrder,
  request: RunRequest,
): Op<Place | undefined> {
  return op('remote-place')(async (ctx) => {
    const at = request.kind === 'run-tests' ? request.at : undefined;
    if (at !== undefined) {
      const sha = await ctx.use(resolvedAt(context, scratchTargetOf(order).branch, at));
      return sha === undefined ? undefined : { tree: { ours: sha }, named: sha };
    }
    const { base, patch } = request;
    const own = base === undefined && patch === undefined && order.worktree !== null;
    return own ? undefined : basePlace(order, base);
  });
}

function partOf(
  context: RequestContext,
  order: WorkOrder,
  item: Planned,
): Op<RemotePart | undefined> {
  return op('remote-part')(async (ctx) => {
    const { request } = item;
    if (!isRunRequest(request)) return undefined;
    if (runRequestProblemsOf([request], context.runTargets).length > 0) return undefined;
    const read = await ctx.use(namedPatch(context.files, order.runDir, request.patch));
    if (read.kind === 'missing') return undefined;
    const place = await ctx.use(placeOf(context, order, request));
    if (place === undefined) return undefined;
    const { patch } = read;
    const steps = requestStepsOf(context.orderSpeed, request);
    return {
      item,
      request,
      tree: patch === undefined ? place.tree : { ...place.tree, patch },
      named: place.named,
      website: steps?.includes(SYNC_STEP) !== false,
    };
  });
}

function runsOfTree(parts: readonly RemotePart[]): readonly (readonly RemotePart[])[] {
  const specs = parts.filter(({ request }) => request.kind === 'run-tests');
  const targets = parts.filter(({ request }) => request.kind === 'run-target');
  const runs: RemotePart[][] = [];
  for (let at = 0; at < targets.length; at += TARGETS_PER_RUN) {
    runs.push(targets.slice(at, at + TARGETS_PER_RUN));
  }
  const [first = [], ...rest] = runs;
  return [[...specs, ...first], ...rest];
}

function unitsOf(request: RunRequest): readonly RemoteUnit[] {
  return request.kind === 'run-tests'
    ? request.specs.map((path) => ({ kind: 'spec', path }))
    : [{ kind: 'target', project: request.project, target: request.target }];
}

function weightOf(parts: readonly RemotePart[]): number {
  return parts
    .flatMap(({ request }) => unitsOf(request))
    .reduce((sum, unit) => sum + (unit.kind === 'target' ? TARGET_WEIGHT : 1), 0);
}

export function remoteGroupsOf(
  context: RequestContext,
  order: WorkOrder,
  items: readonly Planned[],
): Op<readonly RemoteGroup[]> {
  return op('remote-groups')(async (ctx) => {
    const free = context.requestExecutor?.free() ?? 0;
    if (free <= 0) return [];
    const parts: RemotePart[] = [];
    for (const item of items) {
      const part = await ctx.use(partOf(context, order, item));
      if (part !== undefined) parts.push(part);
    }
    const trees = Map.groupBy(parts, ({ tree }) =>
      JSON.stringify([tree.ours, tree.theirs, tree.patch]),
    );
    return [...trees.values()]
      .flatMap(runsOfTree)
      .toSorted((one, two) => weightOf(two) - weightOf(one))
      .slice(0, free)
      .map((group, at) => ({ parts: group, index: at + 1 }));
  });
}

type RanAnswer = Extract<RemoteAnswer, { kind: 'ran' }>;

function whereOf(part: RemotePart, answer: RanAnswer): string {
  const merged = answer.theirs === undefined ? '' : ` merged with \`${answer.theirs}\``;
  const patch = part.tree.patch === undefined ? '' : `, ${PATCH_APPLIED}`;
  return `a Linux machine of GitHub (run ${String(answer.runId)}) at \`${part.named}\`, at \`${answer.ours}\`${merged}${patch}`;
}

function specRunOf(spec: string, where: string, unit: RemoteUnitRun): SpecRun {
  const { code, cwd, line, output } = unit;
  const base = { spec, where, cwd, line, output };
  if (code === undefined) return { ...base, code, note: unit.note, read: undefined };
  const read = readReport(output.split(/\r?\n/u));
  return { ...base, code, note: noteOf(read), read };
}

function gatheredOf(
  part: RemotePart,
  answer: RanAnswer,
  units: readonly RemoteUnitRun[],
): Gathered {
  const { slot, asked } = part.item;
  const where = whereOf(part, answer);
  const { request } = part;
  if (request.kind === 'run-tests') {
    const runs = units.map((unit, at) => specRunOf(request.specs[at] ?? '', where, unit));
    const lines = [`You asked for: ${asked}. Each spec ran once, on its own.`];
    return { files: reportOf(namesOfRound(slot.round, slot.ordinal), lines, runs), failed: [] };
  }
  const name = targetLogName(slot.round, slot.ordinal, request.project, request.target);
  const [unit] = units;
  const text = [
    `$ ${unit?.line ?? ''}`,
    'cwd: the root of the repository',
    `ran on: ${where}`,
    `exit code: ${unit?.code === undefined ? 'none' : String(unit.code)}`,
    unit?.note ?? '',
    lastLines(unit?.output ?? '', TARGET_OUTPUT_LINES),
  ];
  const what = `The run of \`${askedOf(request)}\`: its command line, its exit code and the end of its output.`;
  return { files: [input(name, what, `${text.join('\n')}\n`)], failed: [] };
}

export function remoteGathered(
  context: RequestContext,
  order: WorkOrder,
  group: RemoteGroup,
): Op<ReadonlyMap<Planned, Gathered>> {
  return op('remote-gathered')(async (ctx) => {
    const { requestExecutor } = context;
    const [first] = group.parts;
    if (requestExecutor === undefined || first === undefined) return new Map<Planned, Gathered>();
    const answer = await ctx.use(
      requestExecutor.run({
        agentId: order.agentId,
        issue: order.issue.number,
        index: group.index,
        tree: first.tree,
        website: group.parts.some(({ website }) => website),
        units: group.parts.flatMap(({ request }) => unitsOf(request)),
        stopped: () => context.signal.aborted,
      }),
    );
    if (answer.kind === 'fallback') return new Map<Planned, Gathered>();
    const left = [...answer.units];
    return new Map(
      group.parts.map((part) => [
        part.item,
        gatheredOf(part, answer, left.splice(0, unitsOf(part.request).length)),
      ]),
    );
  });
}
