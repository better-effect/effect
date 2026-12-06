import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import type { CodemodResult } from '../src/codemod.ts';
import { ExitCode } from '../src/exit-codes.ts';
import { MIGRATION_DEFAULTS as PUBLIC_DEFAULTS } from '../src/index.ts';
import {
  MIGRATION_DEFAULTS,
  batchOf,
  execPolishGit,
  fenceCheck,
  runPolish,
} from '../src/polish.ts';
import type {
  FileChange,
  PolishBatch,
  PolishDeps,
  PolishGit,
  PolishHarness,
  PolishOptions,
} from '../src/polish.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../src/upgrade.ts';
import type { CheckFinding, CheckResult } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';

const CWD = '/work/app';

interface Script {
  readonly after: number;
  readonly changes?: readonly FileChange[];
  readonly fail?: boolean;
}

interface Fake {
  readonly deps: PolishDeps;
  readonly commits: string[];
  readonly discards: number[];
  readonly requests: { batch: string; repo: string; round: number }[];
  readonly state: { committed: number; working: number; batchReads: number };
}

interface FakeChoices {
  readonly initial: number;
  readonly scripts: readonly Script[];
  readonly step?: number;
  readonly marked?: ReadonlySet<string>;
  readonly head?: string;
  readonly batchThrows?: boolean;
  readonly commitThrows?: boolean;
}

function fake(choices: FakeChoices): Fake {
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

const ON: PolishOptions = { cwd: CWD, harness: 'claude-code' };

async function outcomeOf(options: PolishOptions, f: Fake) {
  const outcome = await runPolish(options, f.deps);
  return outcome ?? unreachable('the loop did not run');
}

const TEST_FILE = 'test/a.spec.ts';
const SPEC_BEFORE = "it('a', () => {\n  expect(f()).toEqual(1);\n  expect(g()).toBe(2);\n});\n";

function testRound(after: string | undefined, file = TEST_FILE): Script {
  return {
    after: 0,
    changes: [{ file, before: SPEC_BEFORE, ...(after === undefined ? {} : { after }) }],
  };
}

const FLAT: Script = { after: 10 };

async function afterTwoFlat(third: Script) {
  const f = fake({ initial: 10, scripts: [FLAT, FLAT, third] });
  const outcome = await outcomeOf(ON, f);
  expect(f.requests).toHaveLength(3);
  expect(outcome.result.rounds.slice(0, 2).map((r) => [r.findingsBefore, r.findingsAfter])).toEqual(
    [
      [10, 10],
      [10, 10],
    ],
  );
  expect(f.discards).toHaveLength(3);
  expect(f.commits).toEqual([]);
  return outcome;
}

describe('[polish]', () => {
  it('[PL-05] [DL-96 CC-15] the only default is a named stall limit of 3 that cannot be changed', () => {
    expect(PUBLIC_DEFAULTS).toBe(MIGRATION_DEFAULTS);
    expect(Object.keys(MIGRATION_DEFAULTS)).toEqual(['polishStallLimit']);
    expect(Reflect.get(MIGRATION_DEFAULTS, 'polishStallLimit')).toBe(3);
    expect(Object.isFrozen(MIGRATION_DEFAULTS)).toBe(true);
    expect(Reflect.set(MIGRATION_DEFAULTS, 'polishStallLimit', 1)).toBe(false);
    expect(() => Object.assign(MIGRATION_DEFAULTS, { polishStallLimit: 1 })).toThrow(TypeError);
    expect(Reflect.defineProperty(MIGRATION_DEFAULTS, 'polishStallLimit', { value: 1 })).toBe(
      false,
    );
    expect(Reflect.deleteProperty(MIGRATION_DEFAULTS, 'polishStallLimit')).toBe(false);
    expect(Reflect.get(MIGRATION_DEFAULTS, 'polishStallLimit')).toBe(3);
  });

  it('[DL-31] the loop is off by default and never runs the harness', async () => {
    for (const options of [{ cwd: CWD }, { cwd: CWD, harness: 'off' as const }]) {
      const f = fake({ initial: 5, scripts: [] });
      expect(await runPolish(options, f.deps)).toBeUndefined();
      expect(f.requests).toEqual([]);
      expect(f.state.batchReads).toBe(0);
      expect(f.commits).toEqual([]);
      expect(f.discards).toEqual([]);
    }
  });

  it('[PL-10] [DL-31 DL-49] [regression] no findings at the start means no round', async () => {
    const f = fake({ initial: 0, scripts: [] });
    const { result, exitCode } = await outcomeOf(ON, f);
    expect(result.rounds).toEqual([]);
    expect(f.requests).toEqual([]);
    expect(result.stoppedBecause).toBe('zero-findings');
    expect(exitCode).toBe(0);
  });

  it('[DL-31 DL-49] each round fixes one batch, commits it and checks again until zero', async () => {
    const f = fake({ initial: 25, scripts: [{ after: 15 }, { after: 5 }, { after: 0 }] });
    const { result, exitCode } = await outcomeOf(ON, f);
    expect(result.rounds.map((r) => [r.round, r.findingsBefore, r.findingsAfter])).toEqual([
      [1, 25, 15],
      [2, 15, 5],
      [3, 5, 0],
    ]);
    expect(f.requests).toEqual([
      { batch: 'batch of 25', repo: CWD, round: 1 },
      { batch: 'batch of 15', repo: CWD, round: 2 },
      { batch: 'batch of 5', repo: CWD, round: 3 },
    ]);
    expect(f.commits).toHaveLength(3);
    expect(f.discards).toEqual([]);
    expect(result.stoppedBecause).toBe('zero-findings');
    expect(exitCode).toBe(0);
  });

  it('[PL-01] [DL-96] the loop has no round cap and runs until the findings reach zero', async () => {
    const f = fake({ initial: 60, scripts: [], step: 5 });
    const { result, exitCode } = await outcomeOf(ON, f);
    expect(result.rounds).toHaveLength(12);
    expect(f.commits).toHaveLength(12);
    expect(result.stoppedBecause).toBe('zero-findings');
    expect(exitCode).toBe(0);
  });

  it('[PL-07] [DL-96] a round limit left in the options has no effect', async () => {
    const options = { ...ON, maxRounds: 2 };
    const f = fake({ initial: 40, scripts: [], step: 5 });
    const { result } = await outcomeOf(options, f);
    expect(result.rounds).toHaveLength(8);
    expect(f.commits).toHaveLength(8);
    expect(result.stoppedBecause).toBe('zero-findings');
  });

  it('[PL-02] [DL-96] three rounds without progress end the loop, and each got the same batch', async () => {
    const f = fake({ initial: 10, scripts: [FLAT, FLAT, FLAT] });
    const { result, exitCode } = await outcomeOf(ON, f);
    const flat = (round: number) => ({
      round,
      findingsBefore: 10,
      findingsAfter: 10,
      filesChanged: ['src/a.ts'],
    });
    expect(result.rounds).toEqual([flat(1), flat(2), flat(3)]);
    expect(f.requests.map((r) => r.batch)).toEqual(['batch of 10', 'batch of 10', 'batch of 10']);
    expect(f.discards).toHaveLength(3);
    expect(f.commits).toEqual([]);
    expect(result.stoppedBecause).toBe('no-progress');
    expect(exitCode).toBe(1);
  });

  it('[PL-03] [DL-96] a flat round is discarded and the loop goes on to a round that is committed', async () => {
    const f = fake({ initial: 10, scripts: [FLAT, { after: 4 }], step: 4 });
    const { result, exitCode } = await outcomeOf(ON, f);
    expect(result.rounds.map((r) => [r.findingsBefore, r.findingsAfter])).toEqual([
      [10, 10],
      [10, 4],
      [4, 0],
    ]);
    expect(f.requests.map((r) => r.batch)).toEqual(['batch of 10', 'batch of 10', 'batch of 4']);
    expect(f.discards).toHaveLength(1);
    expect(f.commits).toHaveLength(2);
    expect(result.stoppedBecause).toBe('zero-findings');
    expect(exitCode).toBe(0);
  });

  it('[PL-04] [DL-96] the count of rounds without progress starts again after progress', async () => {
    const scripts = [10, 10, 6, 6, 6, 0].map((after) => ({ after }));
    const f = fake({ initial: 10, scripts });
    const { result, exitCode } = await outcomeOf(ON, f);
    expect(result.rounds).toHaveLength(6);
    expect(f.discards).toHaveLength(4);
    expect(f.commits).toHaveLength(2);
    expect(result.stoppedBecause).toBe('zero-findings');
    expect(exitCode).toBe(0);
  });

  it('[PL-06] [DL-96] a round that raises the findings counts like a flat round', async () => {
    const f = fake({ initial: 10, scripts: [{ after: 12 }, FLAT, { after: 12 }] });
    const { result, exitCode } = await outcomeOf(ON, f);
    expect(result.rounds.map((r) => [r.findingsBefore, r.findingsAfter])).toEqual([
      [10, 12],
      [10, 10],
      [10, 12],
    ]);
    expect(f.discards).toHaveLength(3);
    expect(f.commits).toEqual([]);
    expect(result.stoppedBecause).toBe('no-progress');
    expect(exitCode).toBe(1);
  });

  it('[DL-31] the report names the harness, its version, the prompt and the starting commit', async () => {
    const f = fake({ initial: 1, scripts: [{ after: 0 }], head: 'f00dcafe' });
    const { result } = await outcomeOf(ON, f);
    expect(result).toMatchObject({
      harness: 'claude-code',
      harnessVersion: '2.1.0',
      promptFile: 'prompts/claude-code.md',
      promptHash: 'abc123',
      gitBeforePolish: 'f00dcafe',
    });
  });

  it('[DL-31] the files each round changed are listed, sorted', async () => {
    const f = fake({
      initial: 1,
      scripts: [
        {
          after: 0,
          changes: [
            { file: 'src/b.ts', before: '1', after: '2' },
            { file: 'src/a.ts', before: '1', after: '2' },
          ],
        },
      ],
    });
    const { result } = await outcomeOf(ON, f);
    expect(result.rounds[0]?.filesChanged).toEqual(['src/a.ts', 'src/b.ts']);
  });

  const WEAKENINGS: readonly (readonly [string, string | undefined])[] = [
    ['removes an assertion line', "it('a', () => {\n  expect(f()).toEqual(1);\n});\n"],
    [
      'adds it.skip to a test',
      "it.skip('a', () => {\n  expect(f()).toEqual(1);\n  expect(g()).toBe(2);\n});\n",
    ],
    [
      'adds it.todo for a test',
      "it('a', () => {\n  expect(f()).toEqual(1);\n  expect(g()).toBe(2);\n});\nit.todo('b');\n",
    ],
    [
      'replaces toEqual(...) by toBeTruthy()',
      "it('a', () => {\n  expect(f()).toBeTruthy();\n  expect(g()).toBe(2);\n});\n",
    ],
    [
      'replaces an assertion by expect.anything()',
      "it('a', () => {\n  expect(f()).toEqual(expect.anything());\n  expect(g()).toBe(2);\n});\n",
    ],
    ['deletes the test file', undefined],
  ];
  for (const [change, after] of WEAKENINGS) {
    it(`[DL-56 MR-25] a weakened or deleted test is a fence violation: ${change}`, async () => {
      const f = fake({ initial: 3, scripts: [testRound(after)] });
      const { result, exitCode, violations } = await outcomeOf(ON, f);
      expect(f.discards).toHaveLength(1);
      expect(f.commits).toEqual([]);
      expect(result.stoppedBecause).toBe('fence-violated');
      expect(violations.some((v) => v.includes(TEST_FILE))).toBe(true);
      expect(exitCode).toBe(4);
      expect(result.assertionsUnchanged).toBe(false);
    });
  }

  it('[DL-56] a fence violation keeps the commits of earlier rounds', async () => {
    const f = fake({
      initial: 20,
      scripts: [{ after: 10 }, testRound("it('a', () => {\n  expect(f()).toEqual(1);\n});\n")],
    });
    const { result } = await outcomeOf(ON, f);
    expect(f.commits).toHaveLength(1);
    expect(f.discards).toHaveLength(1);
    expect(result.stoppedBecause).toBe('fence-violated');
    expect(result.rounds.map((r) => r.round)).toEqual([1, 2]);
  });

  it('[DL-56] a test marked as tied to the old library may be rewritten and is listed', async () => {
    const file = 'test/legacy.spec.ts';
    const after = "it('a', () => {\n  expect(h()).toEqual(1);\n  expect(g()).toBe(2);\n});\n";
    const f = fake({
      initial: 1,
      scripts: [testRound(after, file)],
      marked: new Set([file]),
    });
    const { result, testsRewritten } = await outcomeOf(ON, f);
    expect(f.commits).toHaveLength(1);
    expect(testsRewritten).toHaveLength(1);
    expect(testsRewritten[0]?.file).toBe(file);
    expect(testsRewritten[0]?.testId).not.toBe('');
    expect(testsRewritten[0]?.reason).not.toBe('');
    expect(result.assertionsUnchanged).toBe(false);
  });

  it('[DL-56] a marked test still may not be skipped or deleted', async () => {
    const file = 'test/legacy.spec.ts';
    for (const after of [
      "it.skip('a', () => {\n  expect(f()).toEqual(1);\n  expect(g()).toBe(2);\n});\n",
      undefined,
    ]) {
      const f = fake({ initial: 1, scripts: [testRound(after, file)], marked: new Set([file]) });
      const { result, exitCode } = await outcomeOf(ON, f);
      expect(f.commits).toEqual([]);
      expect(result.stoppedBecause).toBe('fence-violated');
      expect(exitCode).toBe(4);
    }
  });

  it('[DL-56] a test that is not marked and is only extended is fine', async () => {
    const f = fake({
      initial: 1,
      scripts: [
        {
          after: 0,
          changes: [
            { file: 'test/new.spec.ts', after: "it('n', () => {\n  expect(1).toBe(1);\n});\n" },
            { file: TEST_FILE, before: SPEC_BEFORE, after: `${SPEC_BEFORE}expect(h()).toBe(3);\n` },
            { file: 'src/x.ts', before: 'a', after: 'b' },
          ],
        },
      ],
    });
    const { result, testsRewritten } = await outcomeOf(ON, f);
    expect(f.commits).toHaveLength(1);
    expect(testsRewritten).toEqual([]);
    expect(result.assertionsUnchanged).toBe(true);
  });

  it('[DL-31] an edit under the report folder is a fence violation with exit 1', async () => {
    const f = fake({
      initial: 1,
      scripts: [
        { after: 0, changes: [{ file: 'be-migration/report.json', before: '{}', after: '[]' }] },
      ],
    });
    const { result, exitCode } = await outcomeOf(ON, f);
    expect(f.discards).toHaveLength(1);
    expect(f.commits).toEqual([]);
    expect(result.stoppedBecause).toBe('fence-violated');
    expect(exitCode).toBe(1);
  });

  it('[DL-31] a harness that fails to run ends the loop with exit 3 and a report', async () => {
    const f = fake({ initial: 20, scripts: [{ after: 10 }, { after: 8, fail: true }] });
    const { result, exitCode } = await outcomeOf(ON, f);
    expect(f.commits).toHaveLength(1);
    expect(f.discards).toHaveLength(1);
    expect(result.stoppedBecause).toBe('harness-failed');
    expect(result.rounds.map((r) => r.round)).toEqual([1]);
    expect(exitCode).toBe(3);
  });

  it('[PL-08] [DL-96] after two flat rounds an edit under the report folder stops with fence-violated and exit 1', async () => {
    const report = { file: 'be-migration/report.json', before: '{}', after: '[]' };
    const { result, exitCode } = await afterTwoFlat({ after: 0, changes: [report] });
    expect(result.rounds).toHaveLength(3);
    expect(result.stoppedBecause).toBe('fence-violated');
    expect(exitCode).toBe(1);
  });

  it('[PL-08] [DL-96] after two flat rounds a deleted test file stops with fence-violated and exit 4', async () => {
    const { result, exitCode } = await afterTwoFlat(testRound(undefined));
    expect(result.rounds).toHaveLength(3);
    expect(result.stoppedBecause).toBe('fence-violated');
    expect(exitCode).toBe(4);
  });

  it('[PL-08] [DL-96] after two flat rounds a rejecting harness stops with harness-failed and exit 3', async () => {
    const { result, exitCode } = await afterTwoFlat({ after: 8, fail: true });
    expect(result.rounds).toHaveLength(2);
    expect(result.stoppedBecause).toBe('harness-failed');
    expect(exitCode).toBe(3);
  });

  it('[PL-10] [DL-31] [regression] a failing batch source or a failing commit is not swallowed', async () => {
    const broken = fake({ initial: 5, scripts: [], batchThrows: true });
    await expect(runPolish(ON, broken.deps)).rejects.toThrow('check failed');
    const noCommit = fake({ initial: 5, scripts: [{ after: 1 }], commitThrows: true });
    await expect(runPolish(ON, noCommit.deps)).rejects.toThrow('commit failed');
  });

  it('[DL-49 SP-agent-order] the batch text is the first 10 findings in stable order plus the number left', () => {
    const findings: CheckFinding[] = Array.from({ length: 12 }, (_, index) => ({
      rule: 'CK-01',
      file: `src/f${String(index).padStart(2, '0')}.ts`,
      line: index + 1,
      message: 'effect import left',
    }));
    const result = (list: readonly CheckFinding[]): CheckResult => ({
      findings: list,
      warnings: [],
      clean: false,
      progress: { files: 12, filesWithEffect: 12 },
      exitCode: 1,
    });
    const forward = batchOf(result(findings));
    const backward = batchOf(result([...findings].reverse()));
    expect(forward).toEqual(backward);
    expect(forward.total).toBe(12);
    const lines = forward.text.trimEnd().split('\n');
    expect(lines).toHaveLength(11);
    expect(lines[0]).toContain('src/f00.ts:1');
    expect(lines[9]).toContain('src/f09.ts:10');
    expect(lines[10]).toBe('10 of 12 findings shown, 2 left. Fix these, commit, run again.');
  });

  it('[DL-56] fenceCheck reads removed assertion lines, skips, weak matchers and deletes', () => {
    const none = fenceCheck([], new Set(), 'be-migration');
    expect(none).toEqual({ violations: [], testsRewritten: [], assertionsRemoved: false });
    const bad = fenceCheck(
      [{ file: TEST_FILE, before: SPEC_BEFORE, after: 'it("a", () => {});\n' }],
      new Set(),
      'be-migration',
    );
    expect(bad.assertionsRemoved).toBe(true);
    expect(bad.violations).toHaveLength(1);
  });

  it('[DL-31] git runs through the exec port in the project folder', async () => {
    const w = fakeWorld({
      files: { [`${CWD}/src/a.ts`]: 'new a', [`${CWD}/src/gone.ts`]: '' },
      exec: (call) => {
        const verb = call.args[0];
        if (verb === 'rev-parse') return { code: 0, stdout: 'f00dcafe\n', stderr: '' };
        if (verb === 'status') return { code: 0, stdout: ' M src/a.ts\n', stderr: '' };
        if (verb === 'show') return { code: 0, stdout: 'old a', stderr: '' };
        return { code: 0, stdout: '', stderr: '' };
      },
    });
    const git = execPolishGit(w.ports);
    expect(await git.head(CWD)).toBe('f00dcafe');
    expect(await git.changes(CWD)).toEqual([{ file: 'src/a.ts', before: 'old a', after: 'new a' }]);
    await git.commit(CWD, 'polish round 1');
    await git.discard(CWD);
    expect(w.execCalls.every((call) => call.command === 'git' && call.cwd === CWD)).toBe(true);
    const commit = w.execCalls.find((call) => call.args.includes('commit'));
    expect(commit?.args).toContain('polish round 1');
    const verbs = w.execCalls.map((call) => call.args[0]);
    expect(verbs).toContain('restore');
    expect(verbs).toContain('clean');
  });
});

describe('[polish] inside upgrade', () => {
  const FILES: Readonly<Record<string, string>> = {
    [`${CWD}/package.json`]: JSON.stringify({ name: 'app', engines: { node: '>=20' } }),
    [`${CWD}/pnpm-lock.yaml`]: 'lockfileVersion: 9\n',
    [`${CWD}/tsconfig.json`]: '{}',
    [`${CWD}/src/index.ts`]: 'export const x = 1;\n',
  };
  const BASE: UpgradeOptions = {
    cwd: CWD,
    install: true,
    bench: false,
    gate: false,
    reportDir: 'be-migration',
    timeout: 'wait-for-cleanup',
    importStyle: 'packages',
    allowNodeMismatch: false,
    nodeVersion: 'v24.0.0',
  };
  const CODEMOD: CodemodResult = {
    passes: 1,
    changedFiles: [],
    residual: [],
    maxPassesReached: false,
    errors: [],
  };
  const withFindings = (count: number): CheckResult => ({
    findings: Array.from({ length: count }, (_, i) => ({
      rule: 'CK-01',
      file: 'src/index.ts',
      line: i + 1,
      message: 'left',
    })),
    warnings: [],
    clean: count === 0,
    progress: { files: 1, filesWithEffect: count },
    exitCode: count === 0 ? 0 : 1,
  });

  function stages(state: { findings: number }, log: string[]): Partial<UpgradeStages> {
    return {
      codemod: async () => Promise.resolve(CODEMOD),
      compose: async () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
      generate: async () => Promise.resolve([]),
      planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
      applyDependencies: async (_project, plan) =>
        Promise.resolve({
          changes: plan.changes,
          installCode: undefined,
          installOutput: '',
          exitCode: 0,
        }),
      repair: async () =>
        Promise.resolve({
          rounds: 0,
          changedFiles: [],
          remaining: [],
          unknownFailureSites: [],
          exitCode: 0 as const,
        }),
      check: async () => {
        log.push('check');
        return Promise.resolve(withFindings(state.findings));
      },
    };
  }

  function polishFake(state: { findings: number }, change: FileChange) {
    const calls: number[] = [];
    let pending: readonly FileChange[] = [];
    const harness: PolishHarness = {
      name: 'codex',
      promptFile: 'p.md',
      promptHash: 'h',
      version: async () => Promise.resolve('1'),
      fix: async () => {
        calls.push(state.findings);
        state.findings = 0;
        pending = [change];
        return Promise.resolve();
      },
    };
    const git: PolishGit = {
      head: async () => Promise.resolve('abc1234'),
      changes: async () => Promise.resolve(pending),
      commit: async () => {
        pending = [];
        return Promise.resolve('sha');
      },
      discard: async () => {
        state.findings = 3;
        pending = [];
        return Promise.resolve();
      },
    };
    return { calls, harness, git };
  }

  const reportOf = (w: ReturnType<typeof fakeWorld>): Record<string, unknown> => {
    const parsed: unknown = JSON.parse(w.files.get(`${CWD}/be-migration/report.json`) ?? '{}');
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? Object.fromEntries(Object.entries(parsed))
      : unreachable('the migration report is not an object');
  };

  it('[DL-31 DL-56] upgrade runs the loop only when asked, and checks again afterwards', async () => {
    const w = fakeWorld({ files: FILES });
    const state = { findings: 3 };
    const log: string[] = [];
    const p = polishFake(state, { file: 'src/index.ts', before: 'a', after: 'b' });
    const code = await upgrade(
      { ...BASE, stages: stages(state, log), polish: { harness: p.harness, git: p.git } },
      w.ports,
    );
    expect(code).toBe(ExitCode.OK);
    expect(p.calls).toEqual([3]);
    expect(log.length).toBeGreaterThanOrEqual(3);
    const report = reportOf(w);
    expect(report['polish']).toMatchObject({ harness: 'codex', stoppedBecause: 'zero-findings' });
    expect(report['testsRewritten']).toEqual([]);
    const record: unknown = JSON.parse(w.files.get(`${CWD}/be-migration/upgrade.json`) ?? '{}');
    expect(record).toHaveProperty('polish');
  });

  it('[DL-31] upgrade without polish options leaves the run unchanged', async () => {
    const w = fakeWorld({ files: FILES });
    const state = { findings: 3 };
    const code = await upgrade({ ...BASE, stages: stages(state, []) }, w.ports);
    expect(code).toBe(ExitCode.FINDINGS);
    expect(reportOf(w)['polish']).toBeUndefined();
  });

  it('[DL-56] a fence violation inside upgrade turns the exit code into 4', async () => {
    const w = fakeWorld({ files: FILES });
    const state = { findings: 3 };
    const p = polishFake(state, { file: TEST_FILE, before: SPEC_BEFORE, after: undefined });
    const code = await upgrade(
      { ...BASE, stages: stages(state, []), polish: { harness: p.harness, git: p.git } },
      w.ports,
    );
    expect(code).toBe(ExitCode.TESTS_DIFFER);
    expect(reportOf(w)['polish']).toMatchObject({ stoppedBecause: 'fence-violated' });
  });
});
