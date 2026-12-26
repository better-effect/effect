import { causeOf, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import type { CheckOptions, check } from '../check.ts';
import { attempt } from '../airlocks/attempt.ts';
import { batchOf, fenceCheck } from '../polish.ts';
import type { PolishHarness } from '../polish.ts';
import type { Ports } from '../ports.ts';
import { REPORT_DIR } from '../report.ts';
import type { CheckFinding, CheckResult, ProjectInfo } from '../types.ts';
import { companionLine, companionsOf, neededBy } from './fix-agent-companions.ts';
import type { CompanionRules } from './fix-agent-companions.ts';
import {
  DELETED_MODE,
  UNREADABLE_MODES,
  addCheckout,
  changesOf,
  isSnapshot,
  publishTree,
  removeCheckout,
  rollBackTree,
  snapshotOf,
} from './fix-agent-git.ts';
import type { ChangedEntry, Snapshot } from './fix-agent-git.ts';
import {
  CLEAN_VERDICT,
  agentRulesText,
  judgeRules,
  repairText,
  verdictLine,
} from './fix-agent-rules.ts';
import type { RuleVerdict } from './fix-agent-rules.ts';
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
  readonly allowed: readonly string[];
  readonly companions: readonly string[];
  readonly companionRules: CompanionRules;
  readonly agentRules: readonly string[];
  readonly blockedRules: ReadonlySet<string>;
  readonly runCheck: typeof check;
  readonly tools: AgentTools;
}

export interface ScopedCheck {
  readonly result: CheckResult;
  readonly findings: readonly CheckFinding[];
  readonly total: number;
}

interface StoppedBatch {
  readonly kind: 'stopped';
  readonly line: string;
  readonly blockedRule?: string;
}

type BatchResult = { readonly kind: 'kept'; readonly live: ScopedCheck } | StoppedBatch;

interface InspectedBatch {
  readonly kind: 'inspected';
  readonly snapshot: Snapshot;
  readonly verdict: RuleVerdict;
}

interface EntryRefusal {
  readonly line: string;
  readonly blockedRule?: string;
}

interface BatchChange {
  readonly files: readonly string[];
  readonly before: number;
  readonly after: number;
}

interface BatchContext {
  readonly live: ScopedCheck;
  readonly batch: number;
  readonly start: string;
  readonly dir: string;
}

export const CHECKOUT_PREFIX = '.be-agent-';

const NODE_MODULES = 'node_modules';

export const BETWEEN_LINE = 'check --fix: the working tree changed between batches; stopped';

export const confinementLine = (agent: string, flags: string): string =>
  `check --fix: ${agent} edits an isolated checkout under its own sandbox (${flags}); better-effect commits only a verified change`;

const changeDetail = (change: BatchChange): string => {
  const listed =
    change.files.length > 0
      ? `the agent changed ${change.files.join(', ')}`
      : 'the agent changed no files';
  return `${listed}; findings ${String(change.before)} before, ${String(change.after)} after`;
};

const noProgressLine = (batch: number, change: BatchChange): string =>
  `check --fix: batch ${String(batch)} stopped: no progress; rolled back; ${changeDetail(change)}`;

const stoppedLine = (batch: number, reason: string): string =>
  `check --fix: batch ${String(batch)} stopped: ${reason}`;

const duringLine = (batch: number): string =>
  `check --fix: the working tree changed during batch ${String(batch)}; the batch was not applied`;

const whileCheckedLine = (batch: number): string =>
  `check --fix: the working tree changed while batch ${String(batch)} was checked; the batch was not applied`;

const stopped = (line: string, blockedRule?: string): StoppedBatch =>
  blockedRule === undefined ? { kind: 'stopped', line } : { kind: 'stopped', line, blockedRule };

export const scopedCheck = (run: AgentRun, project: ProjectInfo): Op<ScopedCheck> =>
  op('scopedCheck')(async (ctx): Promise<ScopedCheck> => {
    const result = await ctx.use(run.runCheck(project, run.options, run.ports));
    const scoped = result.findings.filter((entry) => isInScope(entry.file, run.scope));
    return {
      result,
      findings: scoped.filter((entry) => !run.blockedRules.has(entry.rule)),
      total: scoped.length,
    };
  });

async function isUnchanged(run: AgentRun, start: string): Promise<boolean> {
  const { ports, project } = run;
  return (await ports.git.isClean(project.cwd)) && (await ports.git.headSha(project.cwd)) === start;
}

function entryRefusal(
  entry: ChangedEntry,
  run: AgentRun,
  findings: readonly CheckFinding[],
): EntryRefusal | undefined {
  if (UNREADABLE_MODES.includes(entry.mode)) {
    return { line: `${entry.file} is a symbolic link; a batch may not bring one back` };
  }
  if (escapes(entry.file)) return { line: `${entry.file} is outside the project` };
  if (isInScope(entry.file, run.scope) || run.allowed.includes(entry.file)) return undefined;
  const rule = run.companions.includes(entry.file)
    ? neededBy(entry.file, findings, run.companionRules)
    : undefined;
  return {
    line:
      rule === undefined
        ? `outside the scope: ${entry.file}`
        : `outside the scope: ${entry.file} (needed by ${rule})`,
    ...(rule === undefined ? {} : { blockedRule: rule }),
  };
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
  findings: readonly CheckFinding[],
): Promise<EntryRefusal | undefined> {
  for (const entry of entries) {
    const shape = entryRefusal(entry, run, findings);
    if (shape !== undefined) return shape;
  }
  const changes = await changesOf(run.ports, ctx.dir, ctx.start, entries);
  const fence = fenceCheck(changes, new Set(), REPORT_DIR);
  if (fence.violations.length > 0)
    return { line: `fence violated: ${fence.violations.join('; ')}` };
  const containment = await containmentRefusal(run, ctx, entries);
  return containment === undefined ? undefined : { line: containment };
}

async function linkDependencies(run: AgentRun, dir: string): Promise<void> {
  const source = join(run.project.cwd, NODE_MODULES);
  if (await run.ports.fs.exists(source)) await run.tools.linkDir(source, join(dir, NODE_MODULES));
}

const publish = (
  run: AgentRun,
  ctx: BatchContext,
  snapshot: Snapshot,
  counts: { readonly before: number; readonly after: number },
) =>
  op('publish')(async (opCtx): Promise<BatchResult> => {
    const { ports, project } = run;
    const message = `check --fix agent batch ${String(ctx.batch)}: ${String(counts.before)} to ${String(counts.after)} findings`;
    const outcome = await publishTree(ports, project.cwd, {
      tree: snapshot.tree,
      start: ctx.start,
      message,
      batch: ctx.batch,
    });
    if (outcome.commit === undefined) return stopped(outcome.line ?? duringLine(ctx.batch));
    const live = await opCtx.use(scopedCheck(run, project));
    if (live.total < ctx.live.total) return { kind: 'kept', live };
    const trouble = await rollBackTree(ports, project.cwd, {
      commit: outcome.commit,
      start: ctx.start,
      batch: ctx.batch,
    });
    const change: BatchChange = {
      files: snapshot.entries.map((entry) => entry.file),
      before: counts.before,
      after: live.total,
    };
    const line =
      trouble === undefined
        ? noProgressLine(ctx.batch, change)
        : `${trouble}; ${changeDetail(change)}`;
    return stopped(line);
  });

const inspected = (run: AgentRun, ctx: BatchContext) =>
  op('inspected')(async (opCtx): Promise<InspectedBatch | StoppedBatch> => {
    const snapshot = await snapshotOf(run.ports, ctx.dir, ctx.start);
    if (!isSnapshot(snapshot)) {
      return stopped(stoppedLine(ctx.batch, `the checkout could not be read: ${snapshot.cause}`));
    }
    const refusal = await refusalOf(run, ctx, snapshot.entries, ctx.live.findings);
    if (refusal !== undefined)
      return stopped(stoppedLine(ctx.batch, refusal.line), refusal.blockedRule);
    if (run.agentRules.length === 0) {
      return { kind: 'inspected', snapshot, verdict: CLEAN_VERDICT };
    }
    const verdict = await opCtx.use(judgeRules(run, ctx, snapshot));
    return { kind: 'inspected', snapshot, verdict };
  });

const askAgent = (run: AgentRun, ctx: BatchContext, batch: string) =>
  op('askAgent')(async (): Promise<StoppedBatch | undefined> => {
    const fixed = await attempt(async () =>
      run.harness.fix({ batch, repo: ctx.dir, round: ctx.batch }),
    );
    if (fixed.kind !== 'ok') {
      return stopped(stoppedLine(ctx.batch, `agent failed: ${errorMessage(causeOf(fixed))}`));
    }
    return (await isUnchanged(run, ctx.start)) ? undefined : stopped(duringLine(ctx.batch));
  });

const repaired = (run: AgentRun, ctx: BatchContext) =>
  op('repaired')(async (opCtx): Promise<InspectedBatch | StoppedBatch> => {
    const first = await opCtx.use(inspected(run, ctx));
    if (first.kind === 'stopped' || verdictLine(first.verdict) === undefined) return first;
    const request = repairText(first.verdict, run.agentRules);
    const trouble = await opCtx.use(askAgent(run, ctx, request));
    return trouble ?? (await opCtx.use(inspected(run, ctx)));
  });

const verified = (run: AgentRun, ctx: BatchContext, { snapshot, verdict }: InspectedBatch) =>
  op('verified')(async (opCtx): Promise<BatchResult> => {
    const broken = verdictLine(verdict);
    if (broken !== undefined) return stopped(stoppedLine(ctx.batch, broken));
    const before = ctx.live.total;
    const checkout = { ...run.project, cwd: ctx.dir };
    const after = (await opCtx.use(scopedCheck(run, checkout))).total;
    if (after >= before) {
      return stopped(
        noProgressLine(ctx.batch, {
          files: snapshot.entries.map((entry) => entry.file),
          before,
          after,
        }),
      );
    }
    if (!(await isUnchanged(run, ctx.start))) return stopped(whileCheckedLine(ctx.batch));
    return opCtx.use(publish(run, ctx, snapshot, { before, after }));
  });

const inCheckout = (run: AgentRun, ctx: BatchContext) =>
  op('inCheckout')(async (opCtx): Promise<BatchResult> => {
    await linkDependencies(run, ctx.dir);
    const findings = batchOf({ ...ctx.live.result, findings: ctx.live.findings }).text;
    const rules = agentRulesText(run.agentRules);
    const batch = rules === '' ? findings : `${findings}\n${rules}`;
    const trouble = await opCtx.use(askAgent(run, ctx, batch));
    if (trouble !== undefined) return trouble;
    const last = await opCtx.use(repaired(run, ctx));
    return last.kind === 'stopped' ? last : opCtx.use(verified(run, ctx, last));
  });

const oneBatch = (run: AgentRun, live: ScopedCheck, batch: number) =>
  op('oneBatch')(async (ctx): Promise<BatchResult> => {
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
      return await ctx.use(inCheckout(run, { live, batch, start, dir }));
    } finally {
      await removeCheckout(ports, project.cwd, dir);
    }
  });

export const runAgentStep = (run: AgentRun, first: ScopedCheck): Op<readonly string[]> =>
  op('runAgentStep')(async (ctx): Promise<readonly string[]> => {
    if (first.findings.length === 0) return [];
    const lines: string[] = [confinementLine(run.agent, run.flags)];
    if (run.allowed.length > 0) lines.push(companionLine(run.allowed));
    let live = first;
    const blocked = new Set<string>();
    for (let batch = 1; live.findings.length > 0; batch += 1) {
      const activeRun = {
        project: run.project,
        options: run.options,
        ports: run.ports,
        harness: run.harness,
        agent: run.agent,
        flags: run.flags,
        scope: run.scope,
        allowed: await companionsOf(live.findings, run.project, run.ports),
        companions: run.companions,
        companionRules: run.companionRules,
        agentRules: run.agentRules,
        blockedRules: blocked,
        runCheck: run.runCheck,
        tools: run.tools,
      };
      const step = await ctx.use(oneBatch(activeRun, live, batch));
      if (step.kind === 'stopped') {
        lines.push(step.line);
        if (step.blockedRule === undefined) break;
        blocked.add(step.blockedRule);
        live = {
          result: live.result,
          findings: live.findings.filter((finding) => !blocked.has(finding.rule)),
          total: live.total,
        };
        continue;
      }
      live = {
        result: step.live.result,
        findings: step.live.findings.filter((finding) => !blocked.has(finding.rule)),
        total: step.live.total,
      };
    }
    return lines;
  });
