import { describe, expect, it } from '@rstest/core';
import { MIGRATION_DEFAULTS as PUBLIC_DEFAULTS } from '../src/index.ts';
import {
  MIGRATION_DEFAULTS,
  batchOf,
  execPolishGit,
  fenceCheck,
  runPolish,
} from '../src/polish.ts';
import type { CheckFinding, CheckResult } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
import {
  CWD,
  ON,
  SPEC_BEFORE,
  TEST_FILE,
  fake,
  outcomeOf,
  testRound,
} from './support/polish-fake.ts';
import type { Script } from './support/polish-fake.ts';
import { valueOfOp } from './support/op-value.ts';

const FLAT: Script = { after: 10 };

async function afterTwoFlat(third: Script) {
  const fixture = fake({ initial: 10, scripts: [FLAT, FLAT, third] });
  const outcome = await outcomeOf(ON, fixture);
  expect(fixture.requests).toHaveLength(3);
  expect(
    outcome.result.rounds.slice(0, 2).map((round) => [round.findingsBefore, round.findingsAfter]),
  ).toStrictEqual([
    [10, 10],
    [10, 10],
  ]);
  expect(fixture.discards).toHaveLength(3);
  expect(fixture.commits).toStrictEqual([]);
  return outcome;
}

describe('[polish]', () => {
  it('[PL-05] [DL-96 CC-15] the only default is a named stall limit of 3 that cannot be changed', () => {
    expect(PUBLIC_DEFAULTS).toBe(MIGRATION_DEFAULTS);
    expect(Object.keys(MIGRATION_DEFAULTS)).toStrictEqual(['polishStallLimit']);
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
      expect(await valueOfOp(runPolish(options, f.deps))).toBeUndefined();
      expect(f.requests).toStrictEqual([]);
      expect(f.state.batchReads).toBe(0);
      expect(f.commits).toStrictEqual([]);
      expect(f.discards).toStrictEqual([]);
    }
  });

  it('[PL-10] [DL-31 DL-49] [regression] no findings at the start means no round', async () => {
    const f = fake({ initial: 0, scripts: [] });
    const { result, exitCode } = await outcomeOf(ON, f);
    expect(result.rounds).toStrictEqual([]);
    expect(f.requests).toStrictEqual([]);
    expect(result.stoppedBecause).toBe('zero-findings');
    expect(exitCode).toBe(0);
  });

  it('[DL-31 DL-49] [regression] each round fixes one batch, commits it and checks again until zero', async () => {
    const f = fake({ initial: 25, scripts: [{ after: 15 }, { after: 5 }, { after: 0 }] });
    const { result, exitCode } = await outcomeOf(ON, f);
    expect(result.rounds.map((r) => [r.round, r.findingsBefore, r.findingsAfter])).toStrictEqual([
      [1, 25, 15],
      [2, 15, 5],
      [3, 5, 0],
    ]);
    expect(f.requests).toMatchObject([
      { batch: 'batch of 25', repo: CWD, round: 1 },
      { batch: 'batch of 15', repo: CWD, round: 2 },
      { batch: 'batch of 5', repo: CWD, round: 3 },
    ]);
    expect(f.commits).toHaveLength(3);
    expect(f.discards).toStrictEqual([]);
    expect(result.stoppedBecause).toBe('zero-findings');
    expect(exitCode).toBe(0);
  });

  it('[PL-01] [DL-96] the loop has no round cap and runs until the findings reach zero', async () => {
    const fixture = fake({ initial: 60, scripts: [], step: 5 });
    const { result, exitCode } = await outcomeOf(ON, fixture);
    expect(result.rounds).toHaveLength(12);
    expect(fixture.commits).toHaveLength(12);
    expect(result.stoppedBecause).toBe('zero-findings');
    expect(exitCode).toBe(0);
  });

  it('[PL-07] [DL-96] a round limit left in the options has no effect', async () => {
    const options = { ...ON, maxRounds: 2 };
    const fixture = fake({ initial: 40, scripts: [], step: 5 });
    const { result } = await outcomeOf(options, fixture);
    expect(result.rounds).toHaveLength(8);
    expect(fixture.commits).toHaveLength(8);
    expect(result.stoppedBecause).toBe('zero-findings');
  });

  it('[PL-02] [DL-96] three rounds without progress end the loop, and each got the same batch', async () => {
    const fixture = fake({ initial: 10, scripts: [FLAT, FLAT, FLAT] });
    const { result, exitCode } = await outcomeOf(ON, fixture);
    const flat = (round: number) => ({
      round,
      findingsBefore: 10,
      findingsAfter: 10,
      filesChanged: ['src/a.ts'],
    });
    expect(result.rounds).toStrictEqual([flat(1), flat(2), flat(3)]);
    expect(fixture.requests.map((request) => request.batch)).toStrictEqual([
      'batch of 10',
      'batch of 10',
      'batch of 10',
    ]);
    expect(fixture.discards).toHaveLength(3);
    expect(fixture.commits).toStrictEqual([]);
    expect(result.stoppedBecause).toBe('no-progress');
    expect(exitCode).toBe(1);
  });

  it('[PL-03] [DL-96] a flat round is discarded and the loop goes on to a round that is committed', async () => {
    const fixture = fake({ initial: 10, scripts: [FLAT, { after: 4 }], step: 4 });
    const { result, exitCode } = await outcomeOf(ON, fixture);
    expect(result.rounds.map((round) => [round.findingsBefore, round.findingsAfter])).toStrictEqual(
      [
        [10, 10],
        [10, 4],
        [4, 0],
      ],
    );
    expect(fixture.requests.map((request) => request.batch)).toStrictEqual([
      'batch of 10',
      'batch of 10',
      'batch of 4',
    ]);
    expect(fixture.discards).toHaveLength(1);
    expect(fixture.commits).toHaveLength(2);
    expect(result.stoppedBecause).toBe('zero-findings');
    expect(exitCode).toBe(0);
  });

  it('[PL-04] [DL-96] the count of rounds without progress starts again after progress', async () => {
    const scripts = [10, 10, 6, 6, 6, 0].map((after) => ({ after }));
    const fixture = fake({ initial: 10, scripts });
    const { result, exitCode } = await outcomeOf(ON, fixture);
    expect(result.rounds).toHaveLength(6);
    expect(fixture.discards).toHaveLength(4);
    expect(fixture.commits).toHaveLength(2);
    expect(result.stoppedBecause).toBe('zero-findings');
    expect(exitCode).toBe(0);
  });

  it('[PL-06] [DL-96] a round that raises the findings counts like a flat round', async () => {
    const fixture = fake({ initial: 10, scripts: [{ after: 12 }, FLAT, { after: 12 }] });
    const { result, exitCode } = await outcomeOf(ON, fixture);
    expect(result.rounds.map((round) => [round.findingsBefore, round.findingsAfter])).toStrictEqual(
      [
        [10, 12],
        [10, 10],
        [10, 12],
      ],
    );
    expect(fixture.discards).toHaveLength(3);
    expect(fixture.commits).toStrictEqual([]);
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
    expect(result.rounds[0]?.filesChanged).toStrictEqual(['src/a.ts', 'src/b.ts']);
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
      expect(f.commits).toStrictEqual([]);
      expect(result.stoppedBecause).toBe('fence-violated');
      expect(violations.some((v) => v.includes(TEST_FILE))).toBe(true);
      expect(exitCode).toBe(4);
      expect(result.assertionsUnchanged).toBe(false);
    });
  }

  it('[DL-31] a harness that fails to run ends the loop with exit 3 and a report', async () => {
    const f = fake({ initial: 20, scripts: [{ after: 10 }, { after: 8, fail: true }] });
    const { result, exitCode } = await outcomeOf(ON, f);
    expect(f.commits).toHaveLength(1);
    expect(f.discards).toHaveLength(1);
    expect(result.stoppedBecause).toBe('harness-failed');
    expect(result.rounds.map((r) => r.round)).toStrictEqual([1]);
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
    await expect(valueOfOp(runPolish(ON, broken.deps))).rejects.toThrow('check failed');
    const noCommit = fake({ initial: 5, scripts: [{ after: 1 }], commitThrows: true });
    await expect(valueOfOp(runPolish(ON, noCommit.deps))).rejects.toThrow('commit failed');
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
    const backward = batchOf(result([...findings].toReversed()));
    expect(forward).toStrictEqual(backward);
    expect(forward.total).toBe(12);
    const lines = forward.text.trimEnd().split('\n');
    expect(lines).toHaveLength(11);
    expect(lines[0]).toContain('src/f00.ts:1');
    expect(lines[9]).toContain('src/f09.ts:10');
    expect(lines[10]).toBe('10 of 12 findings shown, 2 left. Fix these, commit, run again.');
  });

  it('[DL-56] fenceCheck reads removed assertion lines, skips, weak matchers and deletes', () => {
    const none = fenceCheck([], new Set(), 'be-migration');
    expect(none).toStrictEqual({ violations: [], testsRewritten: [], assertionsRemoved: false });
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
    expect(await git.changes(CWD)).toStrictEqual([
      { file: 'src/a.ts', before: 'old a', after: 'new a' },
    ]);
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
