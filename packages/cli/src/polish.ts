// Polish loop: a bounded, fenced loop in which the user's own AI harness fixes one batch of findings per round.
import { CHECK_DEFAULTS } from '@better-effect/lint';
import { join } from 'node:path';
import { agentBatch, formatFinding } from './check.ts';
import type { Ports } from './ports.ts';
import type { CheckResult } from './types.ts';

/** Refuses every write instead of ignoring it, so a changed default is a loud error. */
const READ_ONLY: ProxyHandler<object> = {
  set: () => {
    throw new TypeError('MIGRATION_DEFAULTS is read-only');
  },
  defineProperty: () => {
    throw new TypeError('MIGRATION_DEFAULTS is read-only');
  },
  deleteProperty: () => {
    throw new TypeError('MIGRATION_DEFAULTS is read-only');
  },
};

/** Named defaults of the migration (CC-15); frozen, and writes throw. */
export const MIGRATION_DEFAULTS: Readonly<{ readonly polishMaxRounds: number }> = new Proxy<{
  readonly polishMaxRounds: number;
}>(Object.freeze({ polishMaxRounds: 5 }), READ_ONLY);

/** AI harnesses the CLI can launch headless. */
export type HarnessName = 'claude-code' | 'codex' | 'cursor' | 'gemini';

/** What the harness gets for one round. */
export interface PolishRequest {
  readonly batch: string;
  readonly repo: string;
  readonly round: number;
}

/** The port to an AI harness; real launchers are a later task. */
export interface PolishHarness {
  readonly name: HarnessName;
  readonly promptFile: string;
  readonly promptHash: string;
  version(): Promise<string>;
  /** Edits the working tree to fix the batch; rejects when the harness cannot run. */
  fix(request: PolishRequest): Promise<void>;
}

/** One file that differs from the last commit; `after` is absent for a deleted file, `before` for a new one. */
export interface FileChange {
  readonly file: string;
  readonly before?: string | undefined;
  readonly after?: string | undefined;
}

/** The git operations of the loop. */
export interface PolishGit {
  head(cwd: string): Promise<string>;
  changes(cwd: string): Promise<readonly FileChange[]>;
  commit(cwd: string, message: string): Promise<string>;
  discard(cwd: string): Promise<void>;
}

/** The next batch of findings. */
export interface PolishBatch {
  readonly total: number;
  readonly text: string;
}

/** Everything the loop needs from outside. */
export interface PolishDeps {
  readonly harness: PolishHarness;
  readonly git: PolishGit;
  batch(): Promise<PolishBatch>;
  /** Test files the codemod marked as tied to old-library internals. */
  readonly markedTests?: ReadonlySet<string>;
}

/** Options of the loop. */
export interface PolishOptions {
  readonly cwd: string;
  readonly harness?: 'off' | 'auto' | HarnessName;
  readonly maxRounds?: number;
  readonly reportDir?: string;
}

/** One round of the loop. */
export interface PolishRound {
  readonly round: number;
  readonly findingsBefore: number;
  readonly findingsAfter: number;
  readonly filesChanged: readonly string[];
}

/** What the loop reports. */
export interface PolishResult {
  readonly harness: HarnessName;
  readonly harnessVersion: string;
  readonly promptFile: string;
  readonly promptHash: string;
  readonly gitBeforePolish: string;
  readonly rounds: readonly PolishRound[];
  readonly stoppedBecause:
    | 'zero-findings'
    | 'max-rounds'
    | 'no-progress'
    | 'harness-failed'
    | 'fence-violated';
  readonly assertionsUnchanged: boolean;
}

/** A test the loop rewrote because it was tied to old internals. */
export interface TestRewrite {
  readonly file: string;
  readonly testId: string;
  readonly reason: string;
}

/** The loop's result with the report list and the exit code. */
export interface PolishOutcome {
  readonly result: PolishResult;
  readonly testsRewritten: readonly TestRewrite[];
  readonly violations: readonly string[];
  readonly exitCode: 0 | 1 | 3 | 4;
}

/** Result of the fence check of one round. */
export interface FenceReport {
  readonly violations: readonly string[];
  readonly testsRewritten: readonly TestRewrite[];
  readonly assertionsRemoved: boolean;
}

const TEST_PATH = /\.(?:spec|test)\.[cm]?[jt]sx?$|(?:^|\/)(?:__tests__|tests?)\//;
const ASSERTION = /\bexpect\b|\bassert\b/;
const SKIPPED = /\b(?:it|test|describe)\.(?:skip|todo)\b|\b(?:xit|xtest|xdescribe)\b/g;
const WEAK = /\.(?:toBeTruthy|toBeFalsy|toBeDefined)\(|\bexpect\.(?:anything|any)\(/g;
const REWRITE_REASON = 'tied to the old library internals (marked by the codemod)';

const countOf = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;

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

/** Checks the uncommitted changes of one round against the fences: tests never weakened or deleted, no edit under the report folder. */
export function fenceCheck(
  changes: readonly FileChange[],
  marked: ReadonlySet<string>,
  reportDir: string,
): FenceReport {
  const violations: string[] = [];
  const testsRewritten: TestRewrite[] = [];
  let assertionsRemoved = false;
  for (const change of changes) {
    const { file } = change;
    if (file === reportDir || file.startsWith(`${reportDir}/`)) {
      violations.push(`${file}: edit under the report folder ${reportDir}`);
      continue;
    }
    if (!TEST_PATH.test(file)) continue;
    const before = change.before ?? '';
    if (change.after === undefined) {
      violations.push(`${file}: test file deleted`);
      assertionsRemoved ||= removedAssertions(before, '');
      continue;
    }
    const { after } = change;
    if (countOf(after, SKIPPED) > countOf(before, SKIPPED)) {
      violations.push(`${file}: test skipped or marked todo`);
    }
    if (countOf(after, WEAK) > countOf(before, WEAK)) {
      violations.push(`${file}: matcher loosened`);
    }
    if (removedAssertions(before, after)) {
      assertionsRemoved = true;
      if (marked.has(file)) {
        testsRewritten.push({ file, testId: file, reason: REWRITE_REASON });
      } else {
        violations.push(`${file}: assertion removed or changed`);
      }
    } else if (marked.has(file) && before !== after) {
      testsRewritten.push({ file, testId: file, reason: REWRITE_REASON });
    }
  }
  return { violations, testsRewritten, assertionsRemoved };
}

/** The first findings in stable order as prompt text, with the number left. */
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

/** Git through the exec port: every command runs in the project folder. */
export function execPolishGit(ports: Ports): PolishGit {
  const git = async (cwd: string, ...args: string[]): Promise<string> => {
    const result = await ports.exec.run('git', args, cwd);
    if (result.code !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
    return result.stdout;
  };
  return {
    head: async (cwd) => (await git(cwd, 'rev-parse', 'HEAD')).trim(),
    changes: async (cwd) => {
      const found: FileChange[] = [];
      for (const line of (await git(cwd, 'status', '--porcelain=v1', '-uall')).split('\n')) {
        const entry = stateOf(line);
        if (entry === undefined) continue;
        const isNew = entry.code.includes('?') || entry.code.includes('A');
        const before = isNew
          ? undefined
          : await ports.exec
              .run('git', ['show', `HEAD:${entry.file}`], cwd)
              .then((r) => (r.code === 0 ? r.stdout : undefined));
        const after = entry.code.includes('D')
          ? undefined
          : await ports.fs.readText(join(cwd, entry.file)).catch(() => undefined);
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

/** Runs the loop: the harness fixes one batch per round, the CLI checks, fences and commits it. Resolves with nothing when the loop is off. */
export async function runPolish(
  options: PolishOptions,
  deps: PolishDeps,
): Promise<PolishOutcome | undefined> {
  if (options.harness === undefined || options.harness === 'off') return undefined;
  const maxRounds = options.maxRounds ?? MIGRATION_DEFAULTS.polishMaxRounds;
  if (!Number.isInteger(maxRounds) || maxRounds < 1) {
    throw new RangeError(`maxRounds must be a positive integer, got ${String(maxRounds)}`);
  }
  const reportDir = options.reportDir ?? 'be-migration';
  const { harness, git, markedTests } = deps;
  const { cwd } = options;
  const gitBeforePolish = await git.head(cwd);
  const harnessVersion = await harness.version();
  const rounds: PolishRound[] = [];
  const testsRewritten: TestRewrite[] = [];
  let violations: readonly string[] = [];
  let assertionsUnchanged = true;
  let stoppedBecause: PolishResult['stoppedBecause'] = 'max-rounds';
  let batch = await deps.batch();
  for (let round = 1; round <= maxRounds; round += 1) {
    if (batch.total === 0) {
      stoppedBecause = 'zero-findings';
      break;
    }
    try {
      await harness.fix({ batch: batch.text, repo: cwd, round });
    } catch {
      await git.discard(cwd);
      stoppedBecause = 'harness-failed';
      break;
    }
    const changes = await git.changes(cwd);
    const filesChanged = changes.map((change) => change.file).sort();
    const fence = fenceCheck(changes, markedTests ?? new Set(), reportDir);
    if (fence.assertionsRemoved) assertionsUnchanged = false;
    if (fence.violations.length > 0) {
      assertionsUnchanged = false;
      violations = fence.violations;
      await git.discard(cwd);
      rounds.push({ round, findingsBefore: batch.total, findingsAfter: batch.total, filesChanged });
      stoppedBecause = 'fence-violated';
      break;
    }
    const after = await deps.batch();
    rounds.push({ round, findingsBefore: batch.total, findingsAfter: after.total, filesChanged });
    if (after.total >= batch.total) {
      await git.discard(cwd);
      stoppedBecause = 'no-progress';
      break;
    }
    await git.commit(
      cwd,
      `polish round ${String(round)}: ${String(batch.total)} to ${String(after.total)} findings`,
    );
    for (const entry of fence.testsRewritten) {
      if (!testsRewritten.some((known) => known.file === entry.file)) testsRewritten.push(entry);
    }
    batch = after;
    if (after.total === 0) {
      stoppedBecause = 'zero-findings';
      break;
    }
  }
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
    exitCode: exitFor(stoppedBecause, violations, reportDir),
  };
}
