import { describe, expect, it } from '@rstest/core';
import { BenchError } from '../src/bench/types.ts';
import { upgrade } from '../src/upgrade.ts';
import { fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { harnessResult } from './support/harness-result.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  BASE,
  CODEMOD_OK,
  CWD,
  FILES,
  FINDING_CHECK,
  fakes,
  world,
} from './support/upgrade-fakes.ts';
import type { Fakes } from './support/upgrade-fakes.ts';
import { fieldOf, record, worldJSON } from './support/upgrade-records.ts';

function expectBeforeInstalledAndRemoved(
  w: FakeWorld,
  call: Fakes['harnessCalls'][number] | undefined,
): void {
  const install = w.execCalls.find(
    (c) => c.cwd === call?.before.path && c.args.includes('--frozen-lockfile'),
  );
  expect(install).toBeDefined();
  const remove = w.execCalls.find((c) => c.args.includes('worktree') && c.args.includes('remove'));
  expect(remove?.args).toContain(call?.before.path ?? '');
}

describe('[upgrade]', () => {
  it('[upgrade] a dirty git tree stops the run before any write', async () => {
    const w = world();
    w.git.clean = false;
    const f = fakes();
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports))).toBe(6);
    expect(f.log).toStrictEqual([]);
    expect(w.writes).toStrictEqual([]);
    expect(w.execCalls).toStrictEqual([]);
  });

  it('[upgrade] a missing lockfile stops the run with exit 6', async () => {
    const w = world();
    w.files.delete(`${CWD}/pnpm-lock.yaml`);
    const f = fakes();
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports))).toBe(6);
    expect(f.log).toStrictEqual([]);
  });

  it('[upgrade] every stage succeeds', async () => {
    const w = world();
    const f = fakes();
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports))).toBe(0);
    expect(f.log).toStrictEqual([
      'codemod',
      'compose',
      'generate',
      'deps',
      'lintConfig',
      'repair',
      'check',
    ]);
    for (const name of ['report.json', 'report.md', 'upgrade.json']) {
      expect(w.files.has(`${CWD}/be-migration/${name}`)).toBe(true);
    }
    const parsed: unknown = JSON.parse(w.files.get(`${CWD}/be-migration/report.json`) ?? '{}');
    expect(parsed).toMatchObject({ schemaVersion: 1, exitCode: 0 });
    expect(record(w).exitCode).toBe(0);
  });

  it('[upgrade] the before side is a git worktree of HEAD and the after side is the working tree', async () => {
    const w = world();
    const f = fakes();
    expect(await valueOfOp(upgrade({ ...BASE, bench: true, stages: f.stages }, w.ports))).toBe(0);
    const add = w.execCalls.find(
      (c) => c.command === 'git' && c.args.includes('worktree') && c.args.includes('add'),
    );
    expect(add?.args).toContain('HEAD');
    const [call] = f.harnessCalls;
    expect(call?.after.path).toBe(CWD);
    expect(call?.before.gitSha).toBe('abc1234');
    expect(add?.args).toContain(call?.before.path ?? '');
    expectBeforeInstalledAndRemoved(w, call);
    const stored = record(w);
    expect(stored.harness?.exitCode).toBe(0);
    const reportJSON = worldJSON(w, 'be-migration/report.json');
    expect(fieldOf(reportJSON, 'harness')).toBeDefined();
  });

  it('[upgrade] --no-bench skips both harness sides', async () => {
    const w = world();
    const f = fakes();
    await valueOfOp(upgrade({ ...BASE, bench: false, stages: f.stages }, w.ports));
    expect(f.harnessCalls).toStrictEqual([]);
    expect(w.execCalls.some((c) => c.args.includes('worktree'))).toBe(false);
    const reportJSON = worldJSON(w, 'be-migration/report.json');
    expect(reportJSON).not.toHaveProperty('harness');
    expect(record(w).harness).toBeUndefined();
  });

  it('[upgrade] findings left by check exit 1', async () => {
    const f = fakes({ check: FINDING_CHECK });
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, world().ports))).toBe(1);
  });

  it('[upgrade] type errors after repair exit 3 and the files stay rewritten', async () => {
    const w = world();
    const f = fakes({ remaining: 2 });
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports))).toBe(3);
    const stored = record(w);
    expect(stored.exitCode).toBe(3);
    expect(stored.filesRewritten).toBe(true);
    expect(stored.notes.join('\n')).toMatch(/git (checkout|restore|stash)/i);
  });

  it('[upgrade] tests that differ exit 4', async () => {
    const f = fakes({ harness: harnessResult(4) });
    expect(
      await valueOfOp(upgrade({ ...BASE, bench: true, stages: f.stages }, world().ports)),
    ).toBe(4);
  });

  it('[upgrade][regression] a benchmark that ends with exit code 0 leaves the exit code 0', async () => {
    const f = fakes({ harness: harnessResult(0) });
    expect(
      await valueOfOp(upgrade({ ...BASE, bench: true, stages: f.stages }, world().ports)),
    ).toBe(0);
    expect(f.harnessCalls).toHaveLength(1);
  });

  it('[upgrade][regression] several outcomes follow the priority 7, 2, 6, 3, 1, 4, 0', async () => {
    const all = fakes({ remaining: 1, check: FINDING_CHECK, harness: harnessResult(4) });
    expect(
      await valueOfOp(upgrade({ ...BASE, bench: true, stages: all.stages }, world().ports)),
    ).toBe(3);
    const some = fakes({ check: FINDING_CHECK, harness: harnessResult(4) });
    expect(
      await valueOfOp(upgrade({ ...BASE, bench: true, stages: some.stages }, world().ports)),
    ).toBe(1);
  });

  it('[upgrade] a stage that throws is an internal error', async () => {
    const w = world();
    const f = fakes({ throwIn: 'repair' });
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports))).toBe(7);
    expect(record(w).notes.join('\n')).toContain('boom in repair');
  });

  it('[upgrade] a BenchError from the harness keeps its own exit code', async () => {
    const f = fakes({ harnessError: new BenchError('runner/unknown', 2, 'unknown runner') });
    expect(
      await valueOfOp(upgrade({ ...BASE, bench: true, stages: f.stages }, world().ports)),
    ).toBe(2);
    const g = fakes({ harnessError: new BenchError('build/failed', 7, 'build failed') });
    expect(
      await valueOfOp(upgrade({ ...BASE, bench: true, stages: g.stages }, world().ports)),
    ).toBe(7);
  });

  it('[upgrade] the worktree is removed even when the harness fails', async () => {
    const w = world();
    const f = fakes({ harnessError: new BenchError('build/failed', 7, 'build failed') });
    await valueOfOp(upgrade({ ...BASE, bench: true, stages: f.stages }, w.ports));
    expect(w.execCalls.some((c) => c.args.includes('worktree') && c.args.includes('remove'))).toBe(
      true,
    );
  });

  it('[upgrade] a failed install is an internal error', async () => {
    const f = fakes({ installCode: 7 });
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, world().ports))).toBe(7);
  });

  it('[upgrade] files the codemod could not write are an internal error', async () => {
    const f = fakes({
      codemod: { ...CODEMOD_OK, errors: [{ file: 'src/index.ts', message: 'disk full' }] },
    });
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, world().ports))).toBe(7);
  });

  it('[upgrade] Node outside engines is refused unless allowed, and then recorded', async () => {
    const none = fakes();
    const old = { ...BASE, nodeVersion: 'v18.0.0' };
    const strictFiles = {
      ...FILES,
      [`${CWD}/package.json`]: '{"name":"app","engines":{"node":">=24"}}',
    };
    const w = fakeWorld({ files: strictFiles });
    expect(await valueOfOp(upgrade({ ...old, stages: none.stages }, w.ports))).toBe(6);
    expect(none.log).toStrictEqual([]);
    const allowed = fakeWorld({ files: strictFiles });
    const f = fakes();
    expect(
      await valueOfOp(
        upgrade({ ...old, allowNodeMismatch: true, stages: f.stages }, allowed.ports),
      ),
    ).toBe(0);
    const stored = record(allowed);
    expect(stored.node.mismatch).toBe(true);
    expect(stored.node.allowed).toBe(true);
  });

  it('[upgrade] flags reach the stages', async () => {
    const w = world();
    const f = fakes();
    const options = {
      ...BASE,
      only: 'src/**/*.ts',
      depsFrom: '/artifacts/tarballs',
      install: false,
      importStyle: 'kit' as const,
      stages: f.stages,
    };
    expect(await valueOfOp(upgrade(options, w.ports))).toBe(0);
    expect(f.codemodCalls).toStrictEqual([{ only: 'src/**/*.ts' }]);
    expect(f.planCalls).toStrictEqual([
      { source: '/artifacts/tarballs', install: false, importStyle: 'kit' },
    ]);
    expect(w.execCalls.some((c) => c.args.includes('install'))).toBe(false);
  });

  it('[upgrade] --report-dir moves the report', async () => {
    const w = world();
    const f = fakes();
    expect(
      await valueOfOp(upgrade({ ...BASE, reportDir: 'out/rep', stages: f.stages }, w.ports)),
    ).toBe(0);
    for (const name of ['report.json', 'report.md', 'upgrade.json']) {
      expect(w.files.has(`${CWD}/out/rep/${name}`)).toBe(true);
    }
    expect(w.files.has(`${CWD}/be-migration/report.json`)).toBe(false);
  });
});
