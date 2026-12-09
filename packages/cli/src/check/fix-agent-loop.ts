import { causeOf } from '@better-effect/core';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import type { CheckOptions, check } from '../check.ts';
import { attempt } from '../airlocks/attempt.ts';
import { batchOf, fenceCheck } from '../polish.ts';
import type { PolishHarness } from '../polish.ts';
import type { Ports } from '../ports.ts';
import { REPORT_DIR } from '../report.ts';
import type { CheckFinding, CheckResult, ProjectInfo } from '../types.ts';
import {
  UNREADABLE_MODES,
  addCheckout,
  changesOf,
  isSnapshot,
  publishTree,
  removeCheckout,
  rollBackTree,
  snapshotOf,
} from './fix-agent-git.ts';
import type { ChangedEntry } from './fix-agent-git.ts';
import { escapes, insideOf, isInScope } from './fix-agent-scope.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export interface AgentTools {
  readonly realpath: (path: string) => Promise<string>;
  readonly linkDir: (target: string, path: string) => Promise<void>;
}

export interface AgentRun {
  readonly project: ProjectInfo;
  readonly options: CheckOptions;
  readonly ports: Ports;
  readonly harness: PolishHarness;
  readonly agent: string;
  readonly flags: string;
  readonly scope: readonly string[];
  readonly runCheck: typeof check;
  readonly tools: AgentTools;
}

export interface ScopedCheck {
  readonly result: CheckResult;
  readonly findings: readonly CheckFinding[];
}

type BatchResult =
  | { readonly kind: 'kept'; readonly live: ScopedCheck }
  | { readonly kind: 'stopped'; readonly line: string };

interface BatchContext {
  readonly live: ScopedCheck;
  readonly batch: number;
  readonly start: string;
  readonly dir: string;
}

export const CHECKOUT_PREFIX = '.be-agent-';

const NODE_MODULES = 'node_modules';
const DELETED_MODE = '000000';

export const BETWEEN_LINE = 'check --fix: the working tree changed between batches; stopped';

export const confinementLine = (agent: string, flags: string): string =>
  `check --fix: ${agent} edits an isolated checkout under its own sandbox (${flags}); better-effect commits only a verified change`;

const noProgressLine = (batch: number): string =>
  `check --fix: batch ${String(batch)} stopped: no progress; rolled back`;

const stoppedLine = (batch: number, reason: string): string =>
  `check --fix: batch ${String(batch)} stopped: ${reason}`;

const duringLine = (batch: number): string =>
  `check --fix: the working tree changed during batch ${String(batch)}; the batch was not applied`;

const whileCheckedLine = (batch: number): string =>
  `check --fix: the working tree changed while batch ${String(batch)} was checked; the batch was not applied`;

const stopped = (line: string): BatchResult => ({ kind: 'stopped', line });

export async function scopedCheck(run: AgentRun, project: ProjectInfo): Promise<ScopedCheck> {
  const result = await run.runCheck(project, run.options, run.ports);
  return { result, findings: result.findings.filter((entry) => isInScope(entry.file, run.scope)) };
}

async function isUnchanged(run: AgentRun, start: string): Promise<boolean> {
  const { ports, project } = run;
  return (await ports.git.isClean(project.cwd)) && (await ports.git.headSha(project.cwd)) === start;
}

function entryRefusal(entry: ChangedEntry, scope: readonly string[]): string | undefined {
  if (UNREADABLE_MODES.includes(entry.mode)) {
    return `${entry.file} is a symbolic link; a batch may not bring one back`;
  }
  if (escapes(entry.file)) return `${entry.file} is outside the project`;
  return isInScope(entry.file, scope) ? undefined : `outside the scope: ${entry.file}`;
}

async function containmentRefusal(
  run: AgentRun,
  ctx: BatchContext,
  entries: readonly ChangedEntry[],
): Promise<string | undefined> {
  const root = await run.tools.realpath(ctx.dir);
  for (const { file, mode } of entries) {
    if (mode === DELETED_MODE) continue;
    if (!insideOf(root, await run.tools.realpath(join(ctx.dir, file)))) {
      return `${file} resolves outside the project`;
    }
  }
  return undefined;
}

async function refusalOf(
  run: AgentRun,
  ctx: BatchContext,
  entries: readonly ChangedEntry[],
): Promise<string | undefined> {
  const shape = entries
    .map((entry) => entryRefusal(entry, run.scope))
    .find((line) => line !== undefined);
  if (shape !== undefined) return shape;
  const changes = await changesOf(run.ports, ctx.dir, ctx.start, entries);
  const fence = fenceCheck(changes, new Set(), REPORT_DIR);
  if (fence.violations.length > 0) return `fence violated: ${fence.violations.join('; ')}`;
  return containmentRefusal(run, ctx, entries);
}

async function linkDependencies(run: AgentRun, dir: string): Promise<void> {
  const source = join(run.project.cwd, NODE_MODULES);
  if (await run.ports.fs.exists(source)) await run.tools.linkDir(source, join(dir, NODE_MODULES));
}

async function publish(
  run: AgentRun,
  ctx: BatchContext,
  tree: string,
  counts: { readonly before: number; readonly after: number },
): Promise<BatchResult> {
  const { ports, project } = run;
  const message = `check --fix agent batch ${String(ctx.batch)}: ${String(counts.before)} to ${String(counts.after)} findings`;
  const outcome = await publishTree(ports, project.cwd, {
    tree,
    start: ctx.start,
    message,
    batch: ctx.batch,
  });
  if (outcome.commit === undefined) return stopped(outcome.line ?? duringLine(ctx.batch));
  const live = await scopedCheck(run, project);
  if (live.findings.length < ctx.live.findings.length) return { kind: 'kept', live };
  const trouble = await rollBackTree(ports, project.cwd, {
    commit: outcome.commit,
    start: ctx.start,
    batch: ctx.batch,
  });
  return stopped(trouble ?? noProgressLine(ctx.batch));
}

async function verified(run: AgentRun, ctx: BatchContext, before: number): Promise<BatchResult> {
  const { ports, project } = run;
  const snapshot = await snapshotOf(ports, ctx.dir, ctx.start);
  if (!isSnapshot(snapshot)) {
    return stopped(stoppedLine(ctx.batch, `the checkout could not be read: ${snapshot.cause}`));
  }
  const refusal = await refusalOf(run, ctx, snapshot.entries);
  if (refusal !== undefined) return stopped(stoppedLine(ctx.batch, refusal));
  const after = (await scopedCheck(run, { ...project, cwd: ctx.dir })).findings.length;
  if (after >= before) return stopped(noProgressLine(ctx.batch));
  if (!(await isUnchanged(run, ctx.start))) return stopped(whileCheckedLine(ctx.batch));
  return publish(run, ctx, snapshot.tree, { before, after });
}

async function inCheckout(run: AgentRun, ctx: BatchContext): Promise<BatchResult> {
  const { project } = run;
  await linkDependencies(run, ctx.dir);
  const before = (await scopedCheck(run, { ...project, cwd: ctx.dir })).findings.length;
  const batch = batchOf({ ...ctx.live.result, findings: ctx.live.findings }).text;
  const fixed = await attempt(async () =>
    run.harness.fix({ batch, repo: ctx.dir, round: ctx.batch }),
  );
  if (fixed.kind !== 'ok') {
    return stopped(stoppedLine(ctx.batch, `agent failed: ${errorMessage(causeOf(fixed))}`));
  }
  if (!(await isUnchanged(run, ctx.start))) return stopped(duringLine(ctx.batch));
  return verified(run, ctx, before);
}

async function oneBatch(run: AgentRun, live: ScopedCheck, batch: number): Promise<BatchResult> {
  const { ports, project } = run;
  if (!(await ports.git.isClean(project.cwd))) return stopped(BETWEEN_LINE);
  const start = await ports.git.headSha(project.cwd);
  const name = `${CHECKOUT_PREFIX}${randomUUID()}-${String(batch)}`;
  const dir = join(dirname(project.cwd), name);
  const added = await addCheckout(ports, project.cwd, dir, start);
  if (!added.ok) {
    return stopped(stoppedLine(batch, `the isolated checkout could not be made: ${added.cause}`));
  }
  try {
    return await inCheckout(run, { live, batch, start, dir });
  } finally {
    await removeCheckout(ports, project.cwd, dir);
  }
}

export async function runAgentStep(run: AgentRun, first: ScopedCheck): Promise<readonly string[]> {
  if (first.findings.length === 0) return [];
  const lines: string[] = [confinementLine(run.agent, run.flags)];
  let live = first;
  for (let batch = 1; live.findings.length > 0; batch += 1) {
    const step = await oneBatch(run, live, batch);
    if (step.kind === 'stopped') {
      lines.push(step.line);
      break;
    }
    live = step.live;
  }
  return lines;
}
