import { causeOf, op, panic, run, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { join } from 'node:path';
import { CHECK_DEFAULTS } from '@better-effect/lint';
import { agentBatch } from './check/finding-order.ts';
import { formatFinding } from './check/output.ts';
import { PolishGitError, PolishHarnessVersionError } from './polish/errors.ts';
import { REWRITE_REASON, TEST_PATH, checkTestFile, removedAssertions } from './polish/fence.ts';
import type { Ports } from './ports.ts';
import type { CheckResult } from './types.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export const MIGRATION_DEFAULTS: Readonly<{ readonly polishStallLimit: number }> = Object.freeze({
  polishStallLimit: 3,
});

export type HarnessName = 'claude-code' | 'codex' | 'cursor' | 'gemini';

export interface PolishRequest {
  readonly batch: string;
  readonly repo: string;
  readonly round: number;
  readonly signal?: AbortSignal;
}

export interface PolishHarness {
  readonly name: HarnessName;
  readonly promptFile: string;
  readonly promptHash: string;
  version: () => Promise<string>;
  fix: (request: PolishRequest) => Promise<void>;
}

export interface FileChange {
  readonly file: string;
  readonly before?: string | undefined;
  readonly after?: string | undefined;
}

export interface PolishGit {
  head: (cwd: string) => Promise<string>;
  changes: (cwd: string) => Promise<readonly FileChange[]>;
  commit: (cwd: string, message: string) => Promise<string>;
  discard: (cwd: string) => Promise<void>;
}

export interface PolishBatch {
  readonly total: number;
  readonly text: string;
}

export interface PolishDeps {
  readonly harness: PolishHarness;
  readonly git: PolishGit;
  batch: () => Promise<PolishBatch>;
  readonly markedTests?: ReadonlySet<string>;
}

export interface PolishOptions {
  readonly cwd: string;
  readonly harness?: 'off' | 'auto' | HarnessName;
  readonly reportDir?: string;
  readonly commitMigration?: boolean;
}

export interface PolishRound {
  readonly round: number;
  readonly findingsBefore: number;
  readonly findingsAfter: number;
  readonly filesChanged: readonly string[];
}

export interface PolishResult {
  readonly harness: HarnessName;
  readonly harnessVersion: string;
  readonly promptFile: string;
  readonly promptHash: string;
  readonly gitBeforePolish: string;
  readonly rounds: readonly PolishRound[];
  readonly stoppedBecause: 'zero-findings' | 'no-progress' | 'harness-failed' | 'fence-violated';
  readonly assertionsUnchanged: boolean;
}

export interface TestRewrite {
  readonly file: string;
  readonly testId: string;
  readonly reason: string;
}

export interface PolishOutcome {
  readonly result: PolishResult;
  readonly testsRewritten: readonly TestRewrite[];
  readonly violations: readonly string[];
  readonly exitCode: 0 | 1 | 3 | 4;
}

export interface FenceReport {
  readonly violations: readonly string[];
  readonly testsRewritten: readonly TestRewrite[];
  readonly assertionsRemoved: boolean;
}

export function fenceCheck(
  changes: readonly FileChange[],
  marked: ReadonlySet<string>,
  reportDir: string,
): FenceReport {
  const violations: string[] = [];
  const testsRewritten: TestRewrite[] = [];
  let assertionsRemoved = false;
  for (const { file, before = '', after } of changes) {
    if (file === reportDir || file.startsWith(`${reportDir}/`)) {
      violations.push(`${file}: edit under the report folder ${reportDir}`);
    } else if (TEST_PATH.test(file)) {
      if (after === undefined) {
        violations.push(`${file}: test file deleted`);
        assertionsRemoved ||= removedAssertions(before, '');
        continue;
      }
      const checked = checkTestFile(file, before, after, marked);
      violations.push(...checked.violations);
      assertionsRemoved ||= checked.removed;
      if (checked.rewritten) testsRewritten.push({ file, testId: file, reason: REWRITE_REASON });
    }
  }
  return { violations, testsRewritten, assertionsRemoved };
}

export function batchOf(
  result: CheckResult,
  size: number = CHECK_DEFAULTS.agentBatchSize,
): PolishBatch {
  const batch = agentBatch(result.findings, size);
  return {
    total: batch.total,
    text: [...batch.shown.map(formatFinding), batch.summary].join('\n'),
  };
}

function stateOf(status: string): { readonly file: string; readonly code: string } | undefined {
  if (status.length < 4) return undefined;
  const rest = status.slice(3);
  const arrow = rest.indexOf(' -> ');
  return { code: status.slice(0, 2), file: arrow === -1 ? rest : rest.slice(arrow + 4) };
}

async function committedText(ports: Ports, cwd: string, file: string): Promise<string | undefined> {
  const shown = await ports.exec.run('git', ['show', `HEAD:${file}`], cwd);
  return shown.code === 0 ? shown.stdout : undefined;
}

const workingText = (ports: Ports, cwd: string, file: string): Op<string | undefined> =>
  op('workingText')(async (ctx): Promise<string | undefined> => {
    const read = await ctx.use(
      settle(op('readWorkingText')(async () => ports.fs.readText(join(cwd, file)))),
    );
    return read.kind === 'ok' ? read.value : undefined;
  });

async function workingAfter(ports: Ports, cwd: string, file: string): Promise<string | undefined> {
  const working = await run(workingText(ports, cwd, file));
  return working.kind === 'ok' ? working.value : panic(causeOf(working));
}

export function execPolishGit(ports: Ports): PolishGit {
  const git = async (cwd: string, ...args: string[]): Promise<string> => {
    const result = await ports.exec.run('git', args, cwd);
    return result.code === 0
      ? result.stdout
      : panic(new PolishGitError({ message: `git ${args.join(' ')} failed: ${result.stderr}` }));
  };
  return {
    head: async (cwd) => (await git(cwd, 'rev-parse', 'HEAD')).trim(),
    changes: async (cwd) => {
      const found: FileChange[] = [];
      for (const line of (await git(cwd, 'status', '--porcelain=v1', '-uall')).split('\n')) {
        const entry = stateOf(line);
        if (entry === undefined) continue;
        const isNew = entry.code.includes('?') || entry.code.includes('A');
        const before = isNew ? undefined : await committedText(ports, cwd, entry.file);
        const after = entry.code.includes('D')
          ? undefined
          : await workingAfter(ports, cwd, entry.file);
        found.push({
          file: entry.file,
          ...(before === undefined ? {} : { before }),
          ...(after === undefined ? {} : { after }),
        });
      }
      return found;
    },
    commit: async (cwd, message) => {
      await git(cwd, 'add', '-A');
      await git(cwd, 'commit', '-m', message);
      return (await git(cwd, 'rev-parse', 'HEAD')).trim();
    },
    discard: async (cwd) => {
      await git(cwd, 'restore', '--source=HEAD', '--staged', '--worktree', '.');
      await git(cwd, 'clean', '-fd');
    },
  };
}

function exitFor(
  stoppedBecause: PolishResult['stoppedBecause'],
  violations: readonly string[],
  reportDir: string,
): PolishOutcome['exitCode'] {
  if (stoppedBecause === 'zero-findings') return 0;
  if (stoppedBecause === 'harness-failed') return 3;
  if (stoppedBecause === 'fence-violated') {
    return violations.every((violation) => violation.startsWith(`${reportDir}/`)) ? 1 : 4;
  }
  return 1;
}

interface LoopState {
  readonly rounds: readonly PolishRound[];
  readonly testsRewritten: readonly TestRewrite[];
  readonly violations: readonly string[];
  readonly assertionsUnchanged: boolean;
  readonly stoppedBecause: PolishResult['stoppedBecause'];
  readonly batch: PolishBatch;
  readonly stalled: number;
  readonly done: boolean;
}

interface LoopContext {
  readonly options: PolishOptions;
  readonly deps: PolishDeps;
  readonly reportDir: string;
}

interface Counted {
  readonly round: PolishRound;
  readonly removed: boolean;
}

type RoundResult =
  | { readonly kind: 'harness-failed' }
  | (Counted & { readonly kind: 'fence-violated'; readonly violations: readonly string[] })
  | (Counted & { readonly kind: 'stalled' })
  | (Counted & {
      readonly kind: 'improved';
      readonly after: PolishBatch;
      readonly rewritten: readonly TestRewrite[];
    });

function withRewrites(
  known: readonly TestRewrite[],
  found: readonly TestRewrite[],
): readonly TestRewrite[] {
  const next = [...known];
  for (const entry of found) {
    if (!next.some((seen) => seen.file === entry.file)) next.push(entry);
  }
  return next;
}

function applyRound(state: LoopState, result: RoundResult): LoopState {
  if (result.kind === 'harness-failed') {
    return { ...state, stoppedBecause: 'harness-failed', done: true };
  }
  const next = {
    ...state,
    rounds: [...state.rounds, result.round],
    assertionsUnchanged: state.assertionsUnchanged && !result.removed,
  };
  if (result.kind === 'fence-violated') {
    const { violations } = result;
    return { ...next, violations, stoppedBecause: 'fence-violated', done: true };
  }
  if (result.kind === 'stalled') {
    const stalled = state.stalled + 1;
    const done = stalled >= MIGRATION_DEFAULTS.polishStallLimit;
    return { ...next, stalled, done, ...(done ? { stoppedBecause: 'no-progress' } : {}) };
  }
  const done = result.after.total === 0;
  return {
    ...next,
    stalled: 0,
    testsRewritten: withRewrites(state.testsRewritten, result.rewritten),
    batch: result.after,
    done,
    ...(done ? { stoppedBecause: 'zero-findings' } : {}),
  };
}

const runRound = (round: number, ctx: LoopContext, batch: PolishBatch): Op<RoundResult> =>
  op('runRound')(async (opCtx): Promise<RoundResult> => {
    const { harness, git, markedTests } = ctx.deps;
    const { cwd } = ctx.options;
    const fixed = await opCtx.use(
      settle(
        op('harnessFix')(async (inner) =>
          harness.fix({ batch: batch.text, repo: cwd, round, signal: inner.signal }),
        ),
      ),
    );
    if (fixed.kind !== 'ok') {
      await git.discard(cwd);
      if (fixed.kind === 'aborted') return panic(fixed.reason);
      return { kind: 'harness-failed' };
    }
    const changes = await git.changes(cwd);
    const filesChanged = changes.map((change) => change.file).toSorted();
    const fence = fenceCheck(changes, markedTests ?? new Set(), ctx.reportDir);
    const entry = (findingsAfter: number): PolishRound => ({
      round,
      findingsBefore: batch.total,
      findingsAfter,
      filesChanged,
    });
    if (fence.violations.length > 0) {
      await git.discard(cwd);
      const { violations } = fence;
      return {
        kind: 'fence-violated',
        round: entry(batch.total),
        removed: true,
        violations,
      };
    }
    const after = await ctx.deps.batch();
    const removed = fence.assertionsRemoved;
    if (after.total >= batch.total) {
      await git.discard(cwd);
      return { kind: 'stalled', round: entry(after.total), removed };
    }
    await git.commit(
      cwd,
      `polish round ${String(round)}: ${String(batch.total)} to ${String(after.total)} findings`,
    );
    const rewritten = fence.testsRewritten;
    return { kind: 'improved', round: entry(after.total), removed, after, rewritten };
  });

export const runPolish = (
  options: PolishOptions,
  deps: PolishDeps,
): Op<PolishOutcome | undefined> =>
  op('runPolish')(async (context): Promise<PolishOutcome | undefined> => {
    if (options.harness === undefined || options.harness === 'off') return undefined;
    const ctx: LoopContext = { options, deps, reportDir: options.reportDir ?? 'be-migration' };
    const { harness, git } = deps;
    let gitBeforePolish = await git.head(options.cwd);
    const probed = await context.use(settle(op('probeVersion')(async () => harness.version())));
    if (probed.kind === 'aborted') return panic(probed.reason);
    if (probed.kind !== 'ok') {
      return panic(
        new PolishHarnessVersionError({
          harness: harness.name,
          message: errorMessage(causeOf(probed)),
        }),
      );
    }
    const harnessVersion = probed.value;
    if (options.commitMigration === true && (await git.changes(options.cwd)).length > 0) {
      gitBeforePolish = await git.commit(options.cwd, 'better-effect: deterministic migration');
    }
    let state: LoopState = {
      rounds: [],
      testsRewritten: [],
      violations: [],
      assertionsUnchanged: true,
      stoppedBecause: 'zero-findings',
      batch: await deps.batch(),
      stalled: 0,
      done: false,
    };
    for (let round = 1; state.batch.total > 0 && !state.done; round += 1) {
      state = applyRound(state, await context.use(runRound(round, ctx, state.batch)));
    }
    const { rounds, testsRewritten, violations, assertionsUnchanged, stoppedBecause } = state;
    return {
      result: {
        harness: harness.name,
        harnessVersion,
        promptFile: harness.promptFile,
        promptHash: harness.promptHash,
        gitBeforePolish,
        rounds,
        stoppedBecause,
        assertionsUnchanged,
      },
      testsRewritten,
      violations,
      exitCode: exitFor(stoppedBecause, violations, ctx.reportDir),
    };
  });
