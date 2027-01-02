import { causeOf, cryptoIds, op, panic, provide, settle } from '@better-effect/core';
import type { IdSource, Op } from '@better-effect/core';
import { dirname, join, posix } from 'node:path';
import type { CheckOptions, check } from '../check.ts';
import { copyIgnored } from '../airlocks/checkout.ts';
import { batchOf, fenceCheck } from '../polish.ts';
import type { PolishHarness } from '../polish.ts';
import type { Ports } from '../ports.ts';
import { REPORT_DIR } from '../report-model.ts';
import type { CheckFinding, CheckResult, ProjectInfo } from '../types.ts';
import { companionLine, companionsOf, neededBy } from './fix-agent-companions.ts';
import type { CompanionRules } from './fix-agent-companions.ts';
import { isOutside, linkDependencies, projectSnapshot } from './fix-agent-repository.ts';
import type { AgentRepository } from './fix-agent-repository.ts';
import {
  UNREADABLE_MODES,
  addCheckout,
  changesOf,
  gitRun,
  isSnapshot,
  publishTree,
  removeCheckout,
  rollBackTree,
  snapshotOf,
} from './fix-agent-git.ts';
import type { ChangedEntry, Snapshot } from './fix-agent-git.ts';
import { insideOf, isInScope } from './fix-agent-scope.ts';
import { CHECK_REPORT_FILE } from './output.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export interface AgentTools {
  readonly realpath: (path: string) => Promise<string>;
  readonly linkDir: (target: string, path: string) => Promise<void>;
}

export interface AgentRun {
  readonly project: ProjectInfo;
  readonly repository: AgentRepository;
  readonly options: CheckOptions;
  readonly ports: Ports;
  readonly harness: PolishHarness;
  readonly agent: string;
  readonly flags: string;
  readonly scope: readonly string[];
  readonly allowed: readonly string[];
  readonly companions: readonly string[];
  readonly companionRules: CompanionRules;
  readonly blockedRules: ReadonlySet<string>;
  readonly runCheck: typeof check;
  readonly tools: AgentTools;
  readonly checkNotice?: string | undefined;
  readonly onScopeDrop?: (reason: string) => void;
}

export interface ScopedCheck {
  readonly result: CheckResult;
  readonly findings: readonly CheckFinding[];
  readonly total: number;
}

type BatchResult =
  | { readonly kind: 'kept'; readonly live: ScopedCheck }
  | { readonly kind: 'stopped'; readonly line: string; readonly blockedRule?: string };

interface EntryRefusal {
  readonly line: string;
  readonly blockedRule?: string;
  readonly outsideScope?: boolean;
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
  readonly work: string;
  readonly verificationDir: string;
}

export const CHECKOUT_PREFIX = '.be-agent-';

const DELETED_MODE = '000000';
const NOT_CHECKED = Object.freeze(['the candidate could not be', 'checked'].join(' '));

const IGNORED_ARGS: readonly string[] = Object.freeze([
  'ls-files',
  '--others',
  '--ignored',
  '--exclude-standard',
  '--directory',
  '-z',
]);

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

const stopped = (line: string, blockedRule?: string): BatchResult =>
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
  if (isOutside(entry.file)) {
    return { line: `outside the scope: ${entry.file}`, outsideScope: true };
  }
  if (UNREADABLE_MODES.includes(entry.mode)) {
    return { line: `${entry.file} is a symbolic link; a batch may not bring one back` };
  }
  if (isInScope(entry.file, run.scope) || run.allowed.includes(entry.file)) return undefined;
  const rule = run.companions.includes(entry.file)
    ? neededBy(entry.file, findings, run.companionRules)
    : undefined;
  return {
    line:
      rule === undefined
        ? `outside the scope: ${entry.file}`
        : `outside the scope: ${entry.file} (needed by ${rule})`,
    outsideScope: true,
    ...(rule === undefined ? {} : { blockedRule: rule }),
  };
}

async function containmentRefusal(
  run: AgentRun,
  ctx: BatchContext,
  entries: readonly ChangedEntry[],
): Promise<string | undefined> {
  const root = await run.tools.realpath(ctx.work);
  for (const { file, mode } of entries) {
    if (mode === DELETED_MODE) continue;
    if (!insideOf(root, await run.tools.realpath(join(ctx.work, file)))) {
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
  const { dir, start } = ctx;
  const checkout = { dir, start, prefix: run.repository.prefix };
  const changes = await changesOf(run.ports, checkout, entries);
  const fence = fenceCheck(changes, new Set(), REPORT_DIR);
  if (fence.violations.length > 0)
    return { line: `fence violated: ${fence.violations.join('; ')}` };
  const containment = await containmentRefusal(run, ctx, entries);
  return containment === undefined ? undefined : { line: containment };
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

const reportOf = (run: AgentRun): string => posix.join(run.repository.prefix, CHECK_REPORT_FILE);

const preview = (run: AgentRun, ctx: BatchContext, snapshot: Snapshot) =>
  op('preview')(async (opCtx): Promise<number | string> => {
    const { ports, project, repository } = run;
    const dir = ctx.verificationDir;
    const added = await addCheckout(ports, project.cwd, dir, ctx.start);
    if (!added.ok) return added.cause;
    try {
      const restore = ['restore', '--source', snapshot.tree, '--staged', '--worktree', '--', '.'];
      const loaded = await gitRun(ports, dir, restore);
      if (!loaded.ok) return loaded.cause;
      const ignored = await gitRun(ports, repository.root, IGNORED_ARGS);
      if (!ignored.ok) return ignored.cause;
      if (ignored.out !== '' && !ignored.out.endsWith('\0')) return 'incomplete ignored file list';
      const names = ignored.out.split('\0').filter((name) => name !== '' && name !== reportOf(run));
      const copied = await copyIgnored(repository.root, dir, names, opCtx.signal);
      if (copied.kind === 'aborted') return panic(copied.reason);
      if (copied.kind !== 'ok') return errorMessage(causeOf(copied));
      const work = join(dir, repository.prefix);
      return (await opCtx.use(scopedCheck(run, { ...project, cwd: work }))).total;
    } finally {
      await removeCheckout(ports, project.cwd, dir);
    }
  });

const verified = (run: AgentRun, ctx: BatchContext) =>
  op('verified')(async (opCtx): Promise<BatchResult> => {
    const { ports, project } = run;
    const { prefix, dependencies } = run.repository;
    const kept = [...dependencies, reportOf(run)];
    const taken = await snapshotOf(ports, ctx.dir, ctx.start, kept);
    if (!isSnapshot(taken)) {
      return stopped(stoppedLine(ctx.batch, `the checkout could not be read: ${taken.cause}`));
    }
    const snapshot = projectSnapshot(taken, prefix);
    const refusal = await refusalOf(run, ctx, snapshot.entries, ctx.live.findings);
    if (refusal !== undefined) {
      if (refusal.outsideScope === true) {
        run.onScopeDrop?.(`batch ${String(ctx.batch)}: ${refusal.line}`);
      }
      return stopped(stoppedLine(ctx.batch, refusal.line), refusal.blockedRule);
    }
    const before = ctx.live.total;
    if (snapshot.entries.length === 0) {
      await opCtx.use(scopedCheck(run, { ...project, cwd: ctx.work }));
      return stopped(noProgressLine(ctx.batch, { files: [], before, after: before }));
    }
    const after = await opCtx.use(preview(run, ctx, snapshot));
    if (typeof after === 'string') {
      return stopped(stoppedLine(ctx.batch, `${NOT_CHECKED}: ${after}`));
    }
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
    const unlinked = await opCtx.use(linkDependencies(run.repository, run.tools.linkDir, ctx.dir));
    if (unlinked !== undefined) return stopped(stoppedLine(ctx.batch, unlinked));
    const text = batchOf({ ...ctx.live.result, findings: ctx.live.findings }).text;
    const batch = run.checkNotice === undefined ? text : `${run.checkNotice}\n${text}`;
    const fixed = await opCtx.use(
      settle(
        op('agentFix')(async (inner) =>
          run.harness.fix({ batch, repo: ctx.work, round: ctx.batch, signal: inner.signal }),
        ),
      ),
    );
    if (fixed.kind === 'aborted') return panic(fixed.reason);
    if (fixed.kind !== 'ok') {
      return stopped(stoppedLine(ctx.batch, `agent failed: ${errorMessage(causeOf(fixed))}`));
    }
    if (!(await isUnchanged(run, ctx.start))) return stopped(duringLine(ctx.batch));
    return opCtx.use(verified(run, ctx));
  });

const checkoutDir = (repository: AgentRepository, id: string, suffix: string): string =>
  join(dirname(repository.root), `${CHECKOUT_PREFIX}${id}-${suffix}`);

const probed = (run: AgentRun) =>
  op<{ deps: { ids: IdSource } }>('probed')(async (ctx): Promise<string | undefined> => {
    const { ports, project, repository, tools } = run;
    const start = await ports.git.headSha(project.cwd, { signal: ctx.signal });
    const dir = checkoutDir(repository, ctx.deps.ids.randomUUID(), 'probe');
    const added = await addCheckout(ports, project.cwd, dir, start);
    if (!added.ok) return `the isolated checkout could not be made: ${added.cause}`;
    try {
      return await ctx.use(linkDependencies(repository, tools.linkDir, dir));
    } finally {
      await removeCheckout(ports, project.cwd, dir);
    }
  });

export const dependencyRefusal = (run: AgentRun): Op<string | undefined> =>
  op('dependencyRefusal')(async (ctx): Promise<string | undefined> => {
    if (run.repository.dependencies.length === 0) return undefined;
    const reason = await ctx.use(provide(probed(run), { ids: cryptoIds }));
    return reason === undefined ? undefined : `check --fix: ${reason}; nothing was written`;
  });

const oneBatch = (run: AgentRun, live: ScopedCheck, batch: number) =>
  op<{ deps: { ids: IdSource } }>('oneBatch')(async (ctx): Promise<BatchResult> => {
    const { ports, project } = run;
    const clean = await ports.git.isClean(project.cwd, { signal: ctx.signal });
    if (!clean) return stopped(BETWEEN_LINE);
    const start = await ports.git.headSha(project.cwd, { signal: ctx.signal });
    const dir = checkoutDir(run.repository, ctx.deps.ids.randomUUID(), String(batch));
    const verificationDir = checkoutDir(run.repository, ctx.deps.ids.randomUUID(), 'verify');
    const added = await addCheckout(ports, project.cwd, dir, start);
    if (!added.ok) {
      return stopped(stoppedLine(batch, `the isolated checkout could not be made: ${added.cause}`));
    }
    try {
      const work = join(dir, run.repository.prefix);
      return await ctx.use(inCheckout(run, { live, batch, start, dir, work, verificationDir }));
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
        ...run,
        allowed: await companionsOf(live.findings, run.project, run.ports),
        blockedRules: blocked,
      };
      const step = await ctx.use(provide(oneBatch(activeRun, live, batch), { ids: cryptoIds }));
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
