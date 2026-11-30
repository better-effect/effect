// Polish loop: a bounded, fenced loop in which the user's own AI harness fixes one batch of findings per round.
import type { Ports } from './ports.ts';
import type { CheckResult } from './types.ts';

/** Named defaults of the migration (CC-15). */
export const MIGRATION_DEFAULTS: Readonly<{ readonly polishMaxRounds: number }> = Object.freeze({
  polishMaxRounds: 0,
});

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
  readonly before?: string;
  readonly after?: string;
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

export function fenceCheck(
  _changes: readonly FileChange[],
  _marked: ReadonlySet<string>,
  _reportDir: string,
): FenceReport {
  throw new Error('not implemented');
}

export function batchOf(_result: CheckResult, _size?: number): PolishBatch {
  throw new Error('not implemented');
}

export function execPolishGit(_ports: Ports): PolishGit {
  throw new Error('not implemented');
}

export function runPolish(
  _options: PolishOptions,
  _deps: PolishDeps,
): Promise<PolishOutcome | undefined> {
  return Promise.reject(new Error('not implemented'));
}
