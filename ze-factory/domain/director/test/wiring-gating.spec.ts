import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { HOME_VARIABLE, serialLock } from '@better-effect/zf-model';
import { SAMPLE_SHA, sampleKnowledge, sampleState } from '@better-effect/zf-testkit';
import type { FakeGit, GitSeed } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { gatingOf, runnerOf } from '../src/wiring-gating.ts';
import { testDeps, testHeavy } from './support/context.ts';

const TREES = { [`${SAMPLE_SHA}:agent-director`]: 'tree-a', [`${SAMPLE_SHA}:pick`]: 'tree-b' };

function contextOf(
  over: {
    readonly git?: GitSeed;
    readonly clean?: boolean;
    readonly startSha?: string;
    readonly env?: Readonly<Record<string, string>>;
  } = {},
): { readonly c: WiringContext; readonly fake: FakeGit; readonly calls: () => number } {
  const base = testDeps({
    state: { ...sampleState(), startSha: over.startSha ?? SAMPLE_SHA },
    git: { remote: TREES, ...over.git },
  });
  const memory = newMemory();
  memory.cleanAtStart = over.clean ?? true;
  const c: WiringContext = {
    plan: base.plan,
    deps: { ...base.deps, env: over.env ?? {} },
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
  };
}

async function valueOf<A>(operation: Op<A>): Promise<A> {
  const result: Result<A, unknown> = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
}

describe('wiring gating: unit tests generated from this BDD description: Given a wiring context with the start commit and the self paths of the config, When the gate runtime is built, Then the runner fingerprint is the tree of each self path at the start commit, it is undefined when the start commit is unknown, the main clone was not clean at the start or a tree cannot be read, it is read once, and the passes are kept in the file gate-passes.json of the runner home', () => {
  it('[ADWG-01] the runner fingerprint lists the tree of each self path at the start commit, in the order of the config (valid)', async () => {
    const { c } = contextOf();
    expect(await valueOf(runnerOf(c)())).toBe('agent-director=tree-a\npick=tree-b');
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

  it('[ADWG-05] the gate runtime holds the queue of the loop and keeps the passes in the file gate-passes.json of the runner home (valid)', async () => {
    const { c } = contextOf({ env: { [HOME_VARIABLE]: '/runner-home' } });
    const gating = gatingOf(c);
    expect(gating.queue).toBe(c.heavy);
    const pass = {
      gate: 'vocabulary',
      config: 'c',
      head: 'h',
      base: 'b',
      runner: 'r',
      passedAt: 1,
      issue: 2,
      runId: 'run-2',
    } as const;
    await run(gating.passes.save(pass, 1));
    expect(await valueOf(gating.passes.read())).toStrictEqual([pass]);
    const written = await run(c.deps.files.runs.read('/runner-home', 'gate-passes.json'));
    expect(written.kind === 'ok' ? written.value : undefined).toContain('"version": 1');
  });
});
