import { describe, expect, it } from '@rstest/core';
import { ok, panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { DEFAULT_GATE_EXECUTOR, HOME_VARIABLE, serialLock } from '@better-effect/zf-model';
import type { GateExecutorConfig } from '@better-effect/zf-model';
import type { CiRunsPort } from '@better-effect/zf-ports';
import { SAMPLE_SHA, sampleKnowledge, sampleState } from '@better-effect/zf-testkit';
import { fakeExec } from '@better-effect/zf-testkit';
import type { ExecRule, FakeExec, FakeGit, GitSeed } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { executorOf, gatingOf, runnerOf } from '../src/wiring-gating.ts';
import { testDeps, testHeavy } from './support/context.ts';

const TREES = { [`${SAMPLE_SHA}:agent-director`]: 'tree-a', [`${SAMPLE_SHA}:pick`]: 'tree-b' };

function contextOf(
  over: {
    readonly git?: GitSeed;
    readonly clean?: boolean;
    readonly startSha?: string;
    readonly env?: Readonly<Record<string, string>>;
    readonly texts?: Readonly<Record<string, string>>;
    readonly node?: string;
    readonly pnpm?: string;
    readonly rules?: readonly ExecRule[];
  } = {},
): {
  readonly c: WiringContext;
  readonly fake: FakeGit;
  readonly calls: () => number;
  readonly exec: FakeExec;
  readonly advance: (ms: number) => Promise<void>;
} {
  const base = testDeps({
    state: { ...sampleState(), startSha: over.startSha ?? SAMPLE_SHA },
    ...(over.texts === undefined ? {} : { texts: over.texts }),
    git: { remote: TREES, ...over.git },
  });
  const exec = fakeExec([
    ...(over.rules ?? []),
    { match: ['node', '--version'], output: { stdout: `${over.node ?? 'v22.1.0'}\n` } },
    { match: ['pnpm', '--version'], output: { stdout: `${over.pnpm ?? '10.2.0'}\n` } },
  ]);
  const memory = newMemory();
  memory.cleanAtStart = over.clean ?? true;
  const c: WiringContext = {
    plan: base.plan,
    deps: { ...base.deps, env: over.env ?? {}, exec },
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory,
    commonDir: '/clone/.git',
  };
  return {
    c,
    fake: base.git,
    calls: () => base.git.calls.filter((call) => call.method === 'revParse').length,
    exec,
    advance: async (ms) => base.clock.advance(ms),
  };
}

async function valueOf<A>(operation: Op<A>): Promise<A> {
  const result: Result<A, unknown> = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
}

describe('wiring gating: unit tests generated from this BDD description: Given a wiring context with the start commit and the self paths of the config, When the gate runtime is built, Then the runner fingerprint is the tree of each self path at the start commit, it is undefined when the start commit is unknown, the main clone was not clean at the start or a tree cannot be read, the Node version and the pnpm version are part of it, it is read once, and the passes are kept only in the memory of the process, shared by all slots, never in a file, and the executor of CI exists only when the config names it (ADWG-11), with the kind overflow a gate goes to CI only over its bound (ADWG-16), a run that no machine took is cancelled and every slot then keeps its gates on this machine (ADWG-17), and the key of the parts of a lint gate reaches the gates only when the config has it (ADWG-12)', () => {
  it('[ADWG-01] the runner fingerprint lists the tree of each self path at the start commit, in the order of the config (valid)', async () => {
    const { c } = contextOf();
    expect(await valueOf(runnerOf(c)())).toBe(
      'node=v22.1.0\npnpm=10.2.0\nagent-director=tree-a\npick=tree-b',
    );
  });

  it('[ADWG-02] the fingerprint is undefined when the start commit is empty or the main clone was not clean at the start (invalid)', async () => {
    expect(await valueOf(runnerOf(contextOf({ startSha: '' }).c)())).toBeUndefined();
    const dirty = contextOf({ clean: false });
    expect(await valueOf(runnerOf(dirty.c)())).toBeUndefined();
    expect(dirty.calls()).toBe(0);
  });

  it('[ADWG-03] the fingerprint is undefined when one tree cannot be read or does not exist (exceptional)', async () => {
    const missing = contextOf({ git: { remote: { [`${SAMPLE_SHA}:agent-director`]: 'tree-a' } } });
    expect(await valueOf(runnerOf(missing.c)())).toBeUndefined();
    const failing = contextOf();
    failing.fake.failNext('revParse', 'fatal: bad object');
    expect(await valueOf(runnerOf(failing.c)())).toBeUndefined();
  });

  it('[ADWG-04] the fingerprint is read once: the second call asks git nothing (valid)', async () => {
    const { c, calls } = contextOf();
    const runner = runnerOf(c);
    await valueOf(runner());
    expect(calls()).toBe(2);
    await valueOf(runner());
    expect(calls()).toBe(2);
  });

  it('[ADWG-09] the fingerprint is computed again after an hour, and not before (valid)', async () => {
    const { c, calls, advance } = contextOf();
    const runner = runnerOf(c);
    await valueOf(runner());
    await advance(3_599_000);
    await valueOf(runner());
    expect(calls()).toBe(2);
    await advance(1000);
    await valueOf(runner());
    expect(calls()).toBe(4);
  });

  it('[ADWG-10] a tree that cannot be read at the second computation turns the cache off, and a later hour gives it back (exceptional)', async () => {
    const { c, fake, advance } = contextOf();
    const runner = runnerOf(c);
    const first = await valueOf(runner());
    expect(first).toBeDefined();
    fake.failNext('revParse', 'gone');
    await advance(3_600_000);
    expect(await valueOf(runner())).toBeUndefined();
    await advance(3_600_000);
    expect(await valueOf(runner())).toBe(first);
  });

  it('[ADWG-07] a changed Node version or a changed pnpm version gives another fingerprint (valid)', async () => {
    const base = await valueOf(runnerOf(contextOf().c)());
    const node = await valueOf(runnerOf(contextOf({ node: 'v24.0.0' }).c)());
    const pnpm = await valueOf(runnerOf(contextOf({ pnpm: '11.0.0' }).c)());
    expect(node).toBe('node=v24.0.0\npnpm=10.2.0\nagent-director=tree-a\npick=tree-b');
    expect(pnpm).toBe('node=v22.1.0\npnpm=11.0.0\nagent-director=tree-a\npick=tree-b');
    expect([...new Set([base, node, pnpm])]).toHaveLength(3);
  });

  it('[ADWG-08] the versions are read once through the exec port and a version that cannot be read turns the cache off (exceptional)', async () => {
    const once = contextOf();
    const runner = runnerOf(once.c);
    await valueOf(runner());
    await valueOf(runner());
    expect(once.exec.calls.map((call) => [call.command, ...call.args].join(' '))).toStrictEqual([
      'node --version',
      'pnpm --version',
    ]);
    const noNode = contextOf({ rules: [{ match: ['node', '--version'], error: 'failed' }] });
    expect(await valueOf(runnerOf(noNode.c)())).toBeUndefined();
    const noPnpm = contextOf({ rules: [{ match: ['pnpm', '--version'], output: { code: 1 } }] });
    expect(await valueOf(runnerOf(noPnpm.c)())).toBeUndefined();
    const empty = contextOf({ pnpm: '' });
    expect(await valueOf(runnerOf(empty.c)())).toBeUndefined();
  });

  it('[ADWG-05] the gate runtime holds the queue of the loop, and a pass that one slot saves is reused by another slot of the same process (valid)', async () => {
    const { c } = contextOf({ env: { [HOME_VARIABLE]: '/runner-home' } });
    const gating = gatingOf(c);
    expect(gating.queue).toBe(c.heavy);
    const pass = {
      gate: 'vocabulary',
      config: 'c',
      head: 'h',
      base: 'b',
      modules: 'm',
      runner: 'r',
      passedAt: 1,
      issue: 2,
      runId: 'run-2',
    } as const;
    await run(gating.passes.save(pass, 1));
    expect(await valueOf(gating.passes.read())).toStrictEqual([pass]);
  });

  it('[ADWG-11] the runtime carries the key gateReuse: by content it holds a memory for the generators, and with head, off or no key it holds none (valid)', () => {
    const { c } = contextOf();
    expect(gatingOf(c)).toMatchObject({ reuse: { key: 'head', ignores: {} } });
    expect(gatingOf(c).generated).toBeUndefined();
    for (const key of ['inputs', 'head', 'off'] as const) {
      const reuse = { key, ignores: {} };
      const plan = { ...c.plan, config: { ...c.plan.config, gateReuse: reuse } };
      const gating = gatingOf({ ...c, plan });
      expect(gating.reuse).toBe(reuse);
      expect(gating.generated !== undefined).toBe(key === 'inputs');
    }
  });

  it('[ADWG-06] a file named gate-passes.json in the runner home is never read and nothing about passes is written (invalid)', async () => {
    const forged = JSON.stringify({ version: 1, passes: [{ gate: 'preflight', head: 'h' }] });
    const { c } = contextOf({
      env: { [HOME_VARIABLE]: '/runner-home' },
      texts: { '/runner-home/gate-passes.json': forged },
    });
    const touched: string[] = [];
    const watched: WiringContext = {
      ...c,
      deps: {
        ...c.deps,
        files: {
          ...c.deps.files,
          readText: (file) => {
            touched.push(`readText ${file}`);
            return c.deps.files.readText(file);
          },
          exists: (file) => {
            touched.push(`exists ${file}`);
            return c.deps.files.exists(file);
          },
          runs: {
            ...c.deps.files.runs,
            read: (dir, name) => {
              touched.push(`read ${dir}/${name}`);
              return c.deps.files.runs.read(dir, name);
            },
            write: (dir, name, text) => {
              touched.push(`write ${dir}/${name}`);
              return c.deps.files.runs.write(dir, name, text);
            },
          },
        },
      },
    };
    const gating = gatingOf(watched);
    expect(await valueOf(gating.passes.read())).toStrictEqual([]);
    await valueOf(
      gating.passes.save(
        {
          gate: 'vocabulary',
          config: 'c',
          head: 'h',
          base: 'b',
          modules: 'm',
          runner: 'r',
          passedAt: 1,
          issue: 2,
          runId: 'r2',
        },
        1,
      ),
    );
    expect(touched).toStrictEqual([]);
  });

  it('[ADWG-11] the executor of CI exists only when the config names it and the tracker reads runs, so a missing key and the kind local keep each gate on this machine (valid, invalid, exceptional)', () => {
    const { c } = contextOf();
    const ciRuns: CiRunsPort = {
      runsOf: () => async () => Promise.resolve(ok([])),
      jobsOf: () => async () => Promise.resolve(ok([])),
      jobLog: () => async () => Promise.resolve(ok('')),
    };
    const withConfig = (kind: 'ci' | 'local' | undefined, reads: boolean): WiringContext => ({
      ...c,
      plan: {
        ...c.plan,
        config: {
          ...c.plan.config,
          ...(kind === undefined ? {} : { gateExecutor: { ...DEFAULT_GATE_EXECUTOR, kind } }),
        },
      },
      tracker: { ...c.tracker, ...(reads ? { ciRuns } : {}) },
    });
    expect(executorOf(withConfig('ci', true))).toBeDefined();
    expect(gatingOf(withConfig('ci', true)).executor).toBeDefined();
    expect(executorOf(withConfig('ci', false))).toBeUndefined();
    expect(executorOf(withConfig('local', true))).toBeUndefined();
    expect(gatingOf(withConfig(undefined, true))).not.toHaveProperty('executor');
  });

  it('[ADWG-15] the executor reads CI with the must reads when the config says so, and with the low reads for no key and for a port that has no must reads (valid, invalid, exceptional)', async () => {
    const { c } = contextOf();
    const seen: string[] = [];
    const readsOf = (name: string): CiRunsPort => ({
      runsOf: () => async () => {
        seen.push(name);
        return Promise.resolve(ok([]));
      },
      jobsOf: () => async () => Promise.resolve(ok([])),
      jobLog: () => async () => Promise.resolve(ok('')),
    });
    const both: CiRunsPort = { ...readsOf('low'), must: readsOf('must') };
    const ask = {
      stage: 'green',
      issue: 7,
      gate: 'vocabulary',
      step: 'vocabulary',
      command: ['pnpm'],
      worktree: '/w',
      stopped: () => true,
    } as const;
    for (const [ciRuns, readPriority] of [
      [both, 'must'],
      [both, 'may'],
      [both, undefined],
      [readsOf('low'), 'must'],
    ] as const) {
      const gateExecutor = {
        ...DEFAULT_GATE_EXECUTOR,
        kind: 'ci',
        ...(readPriority === undefined ? {} : { readPriority }),
      } as const;
      const config = { ...c.plan.config, gateExecutor };
      const executor = executorOf({
        ...c,
        plan: { ...c.plan, config },
        tracker: { ...c.tracker, ciRuns },
      });
      if (executor === undefined) expect.unreachable('the config names no executor');
      await run(executor.run(ask));
    }
    expect(seen).toStrictEqual(['must', 'low', 'low', 'low']);
  });

  it('[ADWG-16] with the kind overflow a gate goes to CI only when its expected wait on this machine is over the bound, or when it is listed, and a port with no CI reads gives no executor (valid, invalid)', async () => {
    const { c } = contextOf();
    let reads = 0;
    const ciRuns: CiRunsPort = {
      runsOf: () => async () => {
        reads += 1;
        return Promise.resolve(ok([]));
      },
      jobsOf: () => async () => Promise.resolve(ok([])),
      jobLog: () => async () => Promise.resolve(ok('')),
    };
    const ask = {
      stage: 'green',
      issue: 7,
      gate: 'vocabulary',
      step: 'vocabulary',
      command: ['pnpm'],
      worktree: '/w',
      stopped: () => false,
    } as const;
    const wentToCi = async (
      waitS: number | undefined,
      rule: { readonly maxLocalWaitSeconds?: number; readonly alwaysCi?: readonly string[] },
    ): Promise<boolean> => {
      const gateExecutor = { ...DEFAULT_GATE_EXECUTOR, kind: 'overflow', ...rule } as const;
      const executor = executorOf({
        ...c,
        plan: { ...c.plan, config: { ...c.plan.config, gateExecutor } },
        tracker: { ...c.tracker, ciRuns },
        heavy: {
          run: c.heavy.run,
          waitingSince: c.heavy.waitingSince,
          ...(waitS === undefined ? {} : { expectedWaitMs: () => waitS * 1000 }),
        },
      });
      if (executor === undefined) expect.unreachable('the config names no executor');
      const before = reads;
      await run(executor.run(ask));
      return reads > before;
    };
    expect(await wentToCi(301, {})).toBe(true);
    expect(await wentToCi(300, {})).toBe(false);
    expect(await wentToCi(11, { maxLocalWaitSeconds: 10 })).toBe(true);
    expect(await wentToCi(0, { alwaysCi: ['vocabulary'] })).toBe(true);
    expect(await wentToCi(undefined, { maxLocalWaitSeconds: 0 })).toBe(false);
    const gateExecutor = { ...DEFAULT_GATE_EXECUTOR, kind: 'overflow' } as const;
    const plan = { ...c.plan, config: { ...c.plan.config, gateExecutor } };
    expect(executorOf({ ...c, plan })).toBeUndefined();
  });

  it('[ADWG-17] a CI gate that found no machine cancels its run, and each executor of the same process then stays on this machine; with no key both do not happen (valid, invalid)', async () => {
    const jobs = [{ id: 7, headSha: SAMPLE_SHA, started: false, done: false, steps: [] }];
    const lostWith = async (
      kind: 'ci' | 'overflow',
      rule: Partial<GateExecutorConfig>,
    ): Promise<{ readonly reads: number; readonly cancelled: readonly number[] }> => {
      const { c } = contextOf({ git: { head: SAMPLE_SHA } });
      const cancelled: number[] = [];
      let reads = 0;
      const ciRuns: CiRunsPort = {
        runsOf: () => async () => {
          reads += 1;
          return Promise.resolve(
            ok([
              {
                id: 41,
                path: DEFAULT_GATE_EXECUTOR.workflow,
                event: 'push',
                headSha: SAMPLE_SHA,
                headBranch: 'zf-gates/green/issue-7',
                headRepository: c.plan.repository,
              },
            ]),
          );
        },
        jobsOf: () => async () => Promise.resolve(ok(jobs)),
        jobLog: () => async () => Promise.resolve(ok('')),
        cancelRun: (runID) => async () => {
          cancelled.push(runID);
          return Promise.resolve(ok(undefined));
        },
      };
      const gateExecutor = { ...DEFAULT_GATE_EXECUTOR, kind, alwaysCi: ['vocabulary'], ...rule };
      const plan = { ...c.plan, config: { ...c.plan.config, gateExecutor } };
      const context = { ...c, plan, tracker: { ...c.tracker, ciRuns } };
      let time = 0;
      const clock = {
        now: () => time,
        sleep: async (ms: number) => {
          time += ms;
          return Promise.resolve();
        },
      };
      for (const issue of [7, 8]) {
        const executor = executorOf(context);
        if (executor === undefined) expect.unreachable('the config names no executor');
        const ask = {
          stage: 'green',
          issue,
          gate: 'vocabulary',
          step: 'vocabulary',
          command: ['pnpm', 'nx', 'run-many', '-t', 'vocabulary'],
          worktree: '/w',
          stopped: () => issue === 8,
        } as const;
        await run(executor.run(ask), {}, { clock });
      }
      return { reads, cancelled };
    };
    const on = { startNeedsJob: true, cancelLostRuns: true, backOffMinutes: 30 };
    expect(await lostWith('ci', on)).toStrictEqual({ reads: 1, cancelled: [41] });
    expect(await lostWith('overflow', on)).toStrictEqual({ reads: 1, cancelled: [41] });
    expect(await lostWith('ci', {})).toStrictEqual({ reads: 2, cancelled: [] });
    expect(await lostWith('ci', { backOffMinutes: 0 })).toMatchObject({ reads: 2 });
  });

  it('[ADWG-12] the parts of a lint gate reach the gates as the config has them, and a missing key gives none (valid, invalid)', () => {
    const { c } = contextOf();
    expect(gatingOf(c)).not.toHaveProperty('lintParts');
    const lintParts = { beside: true, alone: ['^apps/'] };
    const plan = { ...c.plan, config: { ...c.plan.config, lintParts } };
    expect(gatingOf({ ...c, plan }).lintParts).toStrictEqual(lintParts);
  });
});
