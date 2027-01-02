import { causeOf, op, run } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { execPolishGit, runPolish } from '../src/polish.ts';
import type { PolishDeps, PolishGit, PolishHarness } from '../src/polish.ts';
import { launcherFor } from '../src/polish/launchers.ts';
import type { ExecResult } from '../src/ports.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';

const CWD = '/work/app';
const REQUEST = { batch: 'one finding', repo: CWD, round: 1 };

interface Probe {
  readonly deps: PolishDeps;
  readonly calls: { versions: number; batches: number; fixes: number };
}

const idleGit: PolishGit = {
  head: async () => Promise.resolve('f00dcafe'),
  changes: async () => Promise.resolve([]),
  commit: async () => Promise.resolve('sha1'),
  discard: async () => Promise.resolve(),
};

function probe(version: () => Promise<string>, git: PolishGit = idleGit): Probe {
  const calls = { versions: 0, batches: 0, fixes: 0 };
  const harness: PolishHarness = {
    name: 'claude-code',
    promptFile: 'prompts/claude-code.md',
    promptHash: 'abc123',
    version: async () => {
      calls.versions += 1;
      return version();
    },
    fix: async () => {
      calls.fixes += 1;
      return Promise.resolve();
    },
  };
  const deps: PolishDeps = {
    harness,
    git,
    batch: async () => {
      calls.batches += 1;
      return Promise.resolve({ total: 3, text: 'three findings' });
    },
  };
  return { deps, calls };
}

function exitWith(code: number, stderr: string, stdout = ''): ExecResult {
  return { code, stdout, stderr };
}

function launcherDeps(answer: (args: readonly string[]) => ExecResult): PolishDeps {
  const world = fakeWorld({ exec: (call) => answer(call.args) });
  return {
    harness: launcherFor('claude-code', world.ports),
    git: idleGit,
    batch: async () => Promise.resolve({ total: 3, text: 'three findings' }),
  };
}

function fieldOf(failure: unknown, key: string): unknown {
  return typeof failure === 'object' && failure !== null ? Reflect.get(failure, key) : undefined;
}

describe('polish failures have their own names', () => {
  it('[PL-02] a rejected version probe makes runPolish reject with PolishHarnessVersionError and no batch or fix', async () => {
    const { deps, calls } = probe(async () => Promise.reject(new Error('claude: not logged in')));
    const outcome = await run(
      op('runPolish')(async () => valueOfOp(runPolish({ cwd: CWD, harness: 'claude-code' }, deps))),
    );
    expect(outcome.kind === 'ok').toBe(false);
    const failure = outcome.kind === 'ok' ? undefined : causeOf(outcome);
    expect(fieldOf(failure, 'name')).toBe('PolishHarnessVersionError');
    expect(fieldOf(failure, 'harness')).toBe('claude-code');
    expect(String(failure)).toContain('claude: not logged in');
    expect(calls).toStrictEqual({ versions: 1, batches: 0, fixes: 0 });
  });

  it('[PL-02] the version error shows no cause when it is written as JSON', async () => {
    const { deps } = probe(async () => Promise.reject(new Error('claude: not logged in')));
    const outcome = await run(
      op('runPolish')(async () => valueOfOp(runPolish({ cwd: CWD, harness: 'claude-code' }, deps))),
    );
    const failure = outcome.kind === 'ok' ? undefined : causeOf(outcome);
    expect(fieldOf(failure, 'name')).toBe('PolishHarnessVersionError');
    expect(JSON.stringify(failure)).not.toContain('"cause"');
  });

  it('[PL-02] a launcher whose version command exits 2 gives the same named error with the stderr text', async () => {
    const deps = launcherDeps(() => exitWith(2, 'no login'));
    const outcome = await run(
      op('runPolish')(async () => valueOfOp(runPolish({ cwd: CWD, harness: 'claude-code' }, deps))),
    );
    const failure = outcome.kind === 'ok' ? undefined : causeOf(outcome);
    expect(fieldOf(failure, 'name')).toBe('PolishHarnessVersionError');
    expect(String(failure)).toContain('no login');
  });

  it('[PL-03] a failed git call rejects with PolishGitError and the version is never probed', async () => {
    const world = fakeWorld({ exec: () => exitWith(128, 'not a repo') });
    const { deps, calls } = probe(async () => Promise.resolve('2.1.0'), execPolishGit(world.ports));
    const outcome = await run(
      op('runPolish')(async () => valueOfOp(runPolish({ cwd: CWD, harness: 'claude-code' }, deps))),
    );
    const failure = outcome.kind === 'ok' ? undefined : causeOf(outcome);
    expect(fieldOf(failure, 'name')).toBe('PolishGitError');
    expect(String(failure)).toContain('git rev-parse HEAD failed: not a repo');
    expect(calls.versions).toBe(0);
  });

  it('[PL-03] [regression] with the loop off runPolish resolves with nothing and probes nothing', async () => {
    const { deps, calls } = probe(async () => Promise.resolve('2.1.0'));
    expect(await valueOfOp(runPolish({ cwd: CWD, harness: 'off' }, deps))).toBeUndefined();
    expect(calls).toStrictEqual({ versions: 0, batches: 0, fixes: 0 });
  });

  it('[PL-04] a fix call that exits 2 rejects with PolishLaunchError that holds the program, the status and the stderr text', async () => {
    const world = fakeWorld({ exec: () => exitWith(2, 'quota reached') });
    const outcome = await run(
      op('fix')(async () => launcherFor('claude-code', world.ports).fix(REQUEST)),
    );
    const failure = outcome.kind === 'ok' ? undefined : causeOf(outcome);
    expect(outcome.kind === 'ok').toBe(false);
    expect(fieldOf(failure, 'name')).toBe('PolishLaunchError');
    expect(fieldOf(failure, 'program')).toBe('claude');
    expect(fieldOf(failure, 'status')).toBe(2);
    expect(String(failure)).toContain('quota reached');
  });

  it('[PL-04] [regression] a nonzero exit in a fix round still ends the loop with harness-failed', async () => {
    const deps = launcherDeps((args) =>
      args.includes('--version') ? exitWith(0, '', '2.1.0\n') : exitWith(2, 'quota reached'),
    );
    const outcome = await valueOfOp(runPolish({ cwd: CWD, harness: 'claude-code' }, deps));
    expect(outcome?.result.stoppedBecause).toBe('harness-failed');
    expect(outcome?.result.harnessVersion).toBe('2.1.0');
  });
});
