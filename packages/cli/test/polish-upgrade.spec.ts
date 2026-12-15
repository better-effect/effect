import { describe, expect, it } from '@rstest/core';
import type { CodemodResult } from '../src/codemod.ts';
import { ExitCode } from '../src/exit-codes.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../src/upgrade.ts';
import type { FileChange, PolishGit, PolishHarness } from '../src/polish.ts';
import type { CheckResult } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { isRecord, readJson } from './support/json-read.ts';
import { CWD, SPEC_BEFORE, TEST_FILE } from './support/polish-fake.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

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

  const reportOf = (w: ReturnType<typeof fakeWorld>): Record<string, unknown> =>
    readJson(w.files.get(`${CWD}/be-migration/report.json`) ?? '{}', isRecord, 'report.json');

  it('[DL-31 DL-56] upgrade runs the loop only when asked, and checks again afterwards', async () => {
    const w = fakeWorld({ files: FILES });
    const state = { findings: 3 };
    const log: string[] = [];
    const p = polishFake(state, { file: 'src/index.ts', before: 'a', after: 'b' });
    const code = await promiseOfOp(
      upgrade(
        { ...BASE, stages: stages(state, log), polish: { harness: p.harness, git: p.git } },
        w.ports,
      ),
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
    const code = await promiseOfOp(upgrade({ ...BASE, stages: stages(state, []) }, w.ports));
    expect(code).toBe(ExitCode.FINDINGS);
    expect(reportOf(w)['polish']).toBeUndefined();
  });

  it('[DL-56] a fence violation inside upgrade turns the exit code into 4', async () => {
    const w = fakeWorld({ files: FILES });
    const state = { findings: 3 };
    const p = polishFake(state, { file: TEST_FILE, before: SPEC_BEFORE, after: undefined });
    const code = await promiseOfOp(
      upgrade(
        { ...BASE, stages: stages(state, []), polish: { harness: p.harness, git: p.git } },
        w.ports,
      ),
    );
    expect(code).toBe(ExitCode.TESTS_DIFFER);
    expect(reportOf(w)['polish']).toMatchObject({ stoppedBecause: 'fence-violated' });
  });
});
