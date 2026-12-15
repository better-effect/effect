import assert from 'node:assert/strict';
import type {
  FileChange,
  PolishBatch,
  PolishDeps,
  PolishGit,
  PolishHarness,
  PolishOptions,
  PolishOutcome,
} from '../../src/polish.ts';
import { runPolish } from '../../src/polish.ts';
import { promiseOfOp } from '../../src/airlocks/op-promise.ts';
export const CWD = '/work/app';

export interface Script {
  readonly after: number;
  readonly changes?: readonly FileChange[];
  readonly fail?: boolean;
}

export interface Fake {
  readonly deps: PolishDeps;
  readonly commits: string[];
  readonly discards: number[];
  readonly requests: { batch: string; repo: string; round: number }[];
  readonly state: { committed: number; working: number; batchReads: number };
}

export interface FakeChoices {
  readonly initial: number;
  readonly scripts: readonly Script[];
  readonly step?: number;
  readonly marked?: ReadonlySet<string>;
  readonly head?: string;
  readonly batchThrows?: boolean;
  readonly commitThrows?: boolean;
}

export function fake(choices: FakeChoices): Fake {
  const state = { committed: choices.initial, working: choices.initial, batchReads: 0 };
  let pending: readonly FileChange[] = [];
  const commits: string[] = [];
  const discards: number[] = [];
  const requests: Fake['requests'] = [];
  const harness: PolishHarness = {
    name: 'claude-code',
    promptFile: 'prompts/claude-code.md',
    promptHash: 'abc123',
    version: async () => Promise.resolve('2.1.0'),
    fix: async (request) => {
      requests.push({ ...request });
      const script = choices.scripts[request.round - 1];
      if (script === undefined) {
        state.working = Math.max(0, state.working - (choices.step ?? 0));
        pending = [{ file: `src/r${String(request.round)}.ts`, before: 'a', after: 'b' }];
        return Promise.resolve();
      }
      pending = script.changes ?? [{ file: 'src/a.ts', before: 'a', after: 'b' }];
      state.working = script.after;
      return script.fail === true
        ? Promise.reject(new Error('harness exited 1'))
        : Promise.resolve();
    },
  };
  const git: PolishGit = {
    head: async () => Promise.resolve(choices.head ?? 'f00dcafe'),
    changes: async () => Promise.resolve(pending),
    commit: async (_cwd, message) => {
      if (choices.commitThrows === true) return Promise.reject(new Error('commit failed'));
      commits.push(message);
      state.committed = state.working;
      pending = [];
      return Promise.resolve(`sha${String(commits.length)}`);
    },
    discard: async () => {
      discards.push(1);
      state.working = state.committed;
      pending = [];
      return Promise.resolve();
    },
  };
  const deps: PolishDeps = {
    harness,
    git,
    ...(choices.marked === undefined ? {} : { markedTests: choices.marked }),
    batch: async () => {
      state.batchReads += 1;
      if (choices.batchThrows === true) return Promise.reject(new Error('check failed'));
      const batch: PolishBatch = {
        total: state.working,
        text: `batch of ${String(state.working)}`,
      };
      return Promise.resolve(batch);
    },
  };
  return { deps, commits, discards, requests, state };
}

export const ON: PolishOptions = { cwd: CWD, harness: 'claude-code' };

export async function outcomeOf(options: PolishOptions, f: Fake): Promise<PolishOutcome> {
  const outcome = await promiseOfOp(runPolish(options, f.deps));
  assert(outcome !== undefined, 'the loop did not run');
  return outcome;
}

export const TEST_FILE = 'test/a.spec.ts';
export const SPEC_BEFORE =
  "it('a', () => {\n  expect(f()).toEqual(1);\n  expect(g()).toBe(2);\n});\n";

export function testRound(after: string | undefined, file = TEST_FILE): Script {
  return {
    after: 0,
    changes: [{ file, before: SPEC_BEFORE, ...(after === undefined ? {} : { after }) }],
  };
}
