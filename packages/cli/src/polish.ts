import { join } from 'node:path';
import { NamedError } from '@better-effect/core';
import type { NamedErrorConstructor } from '@better-effect/core';
import { CHECK_DEFAULTS } from '@better-effect/lint';
import { attempt } from './airlocks/attempt.ts';
import { refuse } from './airlocks/refuse.ts';
import { agentBatch, formatFinding } from './check.ts';
import type { Ports } from './ports.ts';
import type { CheckResult } from './types.ts';

const READ_ONLY_MESSAGE = 'MIGRATION_DEFAULTS is read-only';

const READ_ONLY: ProxyHandler<object> = Object.freeze({
  set: (): never => refuse(new TypeError(READ_ONLY_MESSAGE)),
  deleteProperty: (): never => refuse(new TypeError(READ_ONLY_MESSAGE)),
});

export const MIGRATION_DEFAULTS: Readonly<{ readonly polishStallLimit: number }> = Object.freeze(
  new Proxy<{ readonly polishStallLimit: number }>(
    Object.freeze({ polishStallLimit: 3 }),
    READ_ONLY,
  ),
);

export type HarnessName = 'claude-code' | 'codex' | 'cursor' | 'gemini';

const PolishGitErrorBase: NamedErrorConstructor<'PolishGitError'> = Object.freeze(
  NamedError('PolishGitError'),
);

export class PolishGitError extends PolishGitErrorBase<{
  readonly message: string;
}> {}

const PolishLaunchErrorBase: NamedErrorConstructor<'PolishLaunchError'> = Object.freeze(
  NamedError('PolishLaunchError'),
);

export class PolishLaunchError extends PolishLaunchErrorBase<{
  readonly program: string;
  readonly status: number;
  readonly message: string;
}> {}

const PolishHarnessVersionErrorBase: NamedErrorConstructor<'PolishHarnessVersionError'> =
  Object.freeze(NamedError('PolishHarnessVersionError'));

export class PolishHarnessVersionError extends PolishHarnessVersionErrorBase<{
  readonly harness: HarnessName;
  readonly message: string;
}> {}

export interface PolishRequest {
  readonly batch: string;
  readonly repo: string;
  readonly round: number;
}

export interface PolishHarness {
  readonly name: HarnessName;
  readonly promptFile: string;
  readonly promptHash: string;
  version(): Promise<string>;
  fix(request: PolishRequest): Promise<void>;
}

export interface FileChange {
  readonly file: string;
  readonly before?: string | undefined;
  readonly after?: string | undefined;
}

export interface PolishGit {
  head(cwd: string): Promise<string>;
  changes(cwd: string): Promise<readonly FileChange[]>;
  commit(cwd: string, message: string): Promise<string>;
  discard(cwd: string): Promise<void>;
}

export interface PolishBatch {
  readonly total: number;
  readonly text: string;
}

export interface PolishDeps {
  readonly harness: PolishHarness;
  readonly git: PolishGit;
  batch(): Promise<PolishBatch>;
  readonly markedTests?: ReadonlySet<string>;
}

export interface PolishOptions {
  readonly cwd: string;
  readonly harness?: 'off' | 'auto' | HarnessName;
  readonly reportDir?: string;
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

const TEST_PATH = Object.freeze(/\.(?:spec|test)\.[cm]?[jt]sx?$|(?:^|\/)(?:__tests__|tests?)\//);
const ASSERTION = Object.freeze(/\bexpect\b|\bassert\b/);
const REWRITE_REASON = 'tied to the old library internals (marked by the codemod)';

const skippedMarks = (): RegExp =>
  /\b(?:it|test|describe)\.(?:skip|todo)\b|\b(?:xit|xtest|xdescribe)\b/g;
const weakMatchers = (): RegExp =>
  /\.(?:toBeTruthy|toBeFalsy|toBeDefined)\(|\bexpect\.(?:anything|any)\(/g;

const countOf = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function assertionLines(text: string): Map<string, number> {
  const lines = new Map<string, number>();
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (ASSERTION.test(line)) lines.set(line, (lines.get(line) ?? 0) + 1);
  }
  return lines;
}

function removedAssertions(before: string, after: string): boolean {
  const kept = assertionLines(after);
  for (const [line, count] of assertionLines(before)) {
    if ((kept.get(line) ?? 0) < count) return true;
  }
  return false;
}

function checkTestFile(
  file: string,
  before: string,
  after: string,
  marked: ReadonlySet<string>,
): {
  readonly violations: readonly string[];
  readonly removed: boolean;
  readonly rewritten: boolean;
} {
  const violations: string[] = [];
  if (countOf(after, skippedMarks()) > countOf(before, skippedMarks())) {
    violations.push(`${file}: test skipped or marked todo`);
  }
  if (countOf(after, weakMatchers()) > countOf(before, weakMatchers()))
    violations.push(`${file}: matcher loosened`);
  const removed = removedAssertions(before, after);
  if (removed && !marked.has(file)) violations.push(`${file}: assertion removed or changed`);
  return {
    violations,
    removed,
    rewritten: marked.has(file) && (removed || before !== after),
  };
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

async function workingText(ports: Ports, cwd: string, file: string): Promise<string | undefined> {
  const read = await attempt(async () => ports.fs.readText(join(cwd, file)));
  return read.ok ? read.value : undefined;
}

export function execPolishGit(ports: Ports): PolishGit {
  const git = async (cwd: string, ...args: string[]): Promise<string> => {
    const result = await ports.exec.run('git', args, cwd);
    return result.code === 0
      ? result.stdout
      : refuse(new PolishGitError({ message: `git ${args.join(' ')} failed: ${result.stderr}` }));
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
          : await workingText(ports, cwd, entry.file);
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
    return violations.every((v) => v.startsWith(`${reportDir}/`)) ? 1 : 4;
  }
  return 1;
}

interface LoopState {
  readonly rounds: PolishRound[];
  readonly testsRewritten: TestRewrite[];
  violations: readonly string[];
  assertionsUnchanged: boolean;
  stoppedBecause: PolishResult['stoppedBecause'];
  batch: PolishBatch;
  stalled: number;
}

interface LoopContext {
  readonly options: PolishOptions;
  readonly deps: PolishDeps;
  readonly reportDir: string;
}

async function discardWithoutProgress(ctx: LoopContext, state: LoopState): Promise<boolean> {
  await ctx.deps.git.discard(ctx.options.cwd);
  state.stalled += 1;
  if (state.stalled < MIGRATION_DEFAULTS.polishStallLimit) return true;
  state.stoppedBecause = 'no-progress';
  return false;
}

async function runRound(round: number, ctx: LoopContext, state: LoopState): Promise<boolean> {
  const { harness, git, markedTests } = ctx.deps;
  const { cwd } = ctx.options;
  const { batch } = state;
  const fixed = await attempt(async () => harness.fix({ batch: batch.text, repo: cwd, round }));
  if (!fixed.ok) {
    await git.discard(cwd);
    state.stoppedBecause = 'harness-failed';
    return false;
  }
  const changes = await git.changes(cwd);
  const filesChanged = changes.map((change) => change.file).sort();
  const fence = fenceCheck(changes, markedTests ?? new Set(), ctx.reportDir);
  if (fence.assertionsRemoved) state.assertionsUnchanged = false;
  if (fence.violations.length > 0) {
    state.assertionsUnchanged = false;
    state.violations = fence.violations;
    await git.discard(cwd);
    state.rounds.push({
      round,
      findingsBefore: batch.total,
      findingsAfter: batch.total,
      filesChanged,
    });
    state.stoppedBecause = 'fence-violated';
    return false;
  }
  const after = await ctx.deps.batch();
  state.rounds.push({
    round,
    findingsBefore: batch.total,
    findingsAfter: after.total,
    filesChanged,
  });
  if (after.total >= batch.total) return discardWithoutProgress(ctx, state);
  state.stalled = 0;
  await git.commit(
    cwd,
    `polish round ${String(round)}: ${String(batch.total)} to ${String(after.total)} findings`,
  );
  for (const entry of fence.testsRewritten) {
    if (!state.testsRewritten.some((known) => known.file === entry.file)) {
      state.testsRewritten.push(entry);
    }
  }
  state.batch = after;
  if (after.total === 0) state.stoppedBecause = 'zero-findings';
  return after.total !== 0;
}

export async function runPolish(
  options: PolishOptions,
  deps: PolishDeps,
): Promise<PolishOutcome | undefined> {
  if (options.harness === undefined || options.harness === 'off') return undefined;
  const ctx: LoopContext = { options, deps, reportDir: options.reportDir ?? 'be-migration' };
  const { harness, git } = deps;
  const gitBeforePolish = await git.head(options.cwd);
  const probed = await attempt(async () => harness.version());
  if (!probed.ok) {
    return refuse(
      new PolishHarnessVersionError({ harness: harness.name, message: messageOf(probed.error) }),
    );
  }
  const harnessVersion = probed.value;
  const state: LoopState = {
    rounds: [],
    testsRewritten: [],
    violations: [],
    assertionsUnchanged: true,
    stoppedBecause: 'zero-findings',
    batch: await deps.batch(),
    stalled: 0,
  };
  for (let round = 1; state.batch.total > 0; round += 1) {
    if (!(await runRound(round, ctx, state))) break;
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
}
