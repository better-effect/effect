import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { HarnessID, RunRecord } from '@better-effect/zf-model';
import type { SessionHost } from '@better-effect/zf-session-host-contract';
import { fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_SLOT,
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { FakeSessionHost } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { stepsOf } from '../src/wiring.ts';
import type { Steps } from '../src/steps.ts';
import { testDeps, testHeavy } from './support/context.ts';

const MAIN = 'a'.repeat(40);
const COMMON_DIR = `${SAMPLE_MAIN_CLONE}/.git`;
const SERVER = 'server-1';
const THEME = 'Choose a theme\n 1. Dark\n 2. Light';
const ANY: Readonly<RegExp> = /\b(claude|codex|opencode|grok)\b/u;

interface Setup {
  readonly warm?: { readonly enabled: boolean; readonly harnesses: readonly HarnessID[] };
  readonly run?: Partial<RunRecord>;
  readonly screen?: string;
}

function startsClaude(text: string): boolean {
  return text.startsWith('/bin/sh -c ') && text.includes("'claude'");
}

function stuck(base: FakeSessionHost, screen: string | undefined): SessionHost {
  if (screen === undefined) return base;
  return {
    ...base,
    send: (name, text) => async (ctx) => {
      const result = await base.send(name, text)(ctx);
      if (startsClaude(text)) {
        base.setStatus(name, 'working');
        base.setScreen(name, screen);
      }
      return result;
    },
  };
}

function rig(setup: Setup = {}) {
  const record = sampleRun({ state: 'plan', worktree: null, orderDigest: 'digest', ...setup.run });
  const base = testDeps({
    git: { commonDir: COMMON_DIR, remote: { 'origin/main': MAIN } },
    state: sampleState({
      coreId: SERVER,
      slots: [sampleSlot({ phase: 'ordered', run: record })],
    }),
    terminals: [{ name: SAMPLE_SLOT, address: 't1' }],
    texts: { [`${record.runDir}/work-order.md`]: 'do it' },
    harnesses: fakeHarnesses({ claude: { modelProof: ANY } }),
    plan: {
      config: sampleConfig({
        sandboxWorkOrders: true,
        warmStart: setup.warm ?? { enabled: true, harnesses: ['claude'] },
      }),
    },
  });
  const c: WiringContext = {
    plan: base.plan,
    deps: base.deps,
    core: stuck(base.core, setup.screen),
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: COMMON_DIR,
  };
  return { steps: stepsOf(c), base, record };
}

async function driven<A, E>(operation: Op<A, E>, base: ReturnType<typeof testDeps>): Promise<A> {
  const progress = { done: false };
  const pending = (async (): Promise<A> => {
    try {
      const result: Result<A, unknown> = await run(operation);
      return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
    } finally {
      progress.done = true;
    }
  })();
  while (!progress.done) await base.clock.advance(500);
  return pending;
}

async function warmOf(steps: Steps, base: ReturnType<typeof testDeps>) {
  return driven(steps.warmStart({ slot: SAMPLE_SLOT, coreId: SERVER }), base);
}

async function sendOf(steps: Steps, base: ReturnType<typeof testDeps>) {
  return driven(steps.sendOrder({ slot: SAMPLE_SLOT, ownership: 'own', coreId: SERVER }), base);
}

function harnessStarts(base: ReturnType<typeof testDeps>): number {
  return base.core.calls.filter(
    (call) =>
      call.method === 'send' && typeof call.args[1] === 'string' && startsClaude(call.args[1]),
  ).length;
}

describe('wiring warm start: unit tests generated from this BDD description: Given the config key warmStart and a claimed worker slot of a stage that edits no code, When the director warms the harness before the order is sent, Then with the key on and the harness listed the harness starts once in the run folder and the send afterwards starts nothing again, a missing or off key, a harness that is not listed and a code stage start nothing, and a warm start that ends on an unknown screen makes the first send fail as start-needs-person with no second start (ADWW-01 to ADWW-05)', () => {
  it('[ADWW-01] with the key on and claude listed, the harness starts once in the run folder and the send afterwards starts nothing again (valid)', async () => {
    const { steps, base, record } = rig();
    expect(await warmOf(steps, base)).toBe('started');
    expect(harnessStarts(base)).toBe(1);
    expect(base.core.cwdOf(SAMPLE_SLOT)).toBe(record.runDir);
    expect(await sendOf(steps, base)).toStrictEqual({ kind: 'started', beat: true });
    expect(harnessStarts(base)).toBe(1);
    expect(base.core.calls.filter((call) => call.method === 'keys')).toStrictEqual([]);
  });

  it('[ADWW-02] a key that is off or an empty list starts nothing (invalid)', async () => {
    for (const warm of [
      { enabled: false, harnesses: ['claude'] as const },
      { enabled: true, harnesses: [] as const },
    ]) {
      const { steps, base } = rig({ warm });
      expect(await warmOf(steps, base)).toBe('skipped');
      expect(harnessStarts(base)).toBe(0);
    }
  });

  it('[ADWW-03] a harness that is not listed starts nothing (invalid)', async () => {
    const { steps, base } = rig({ warm: { enabled: true, harnesses: ['codex'] } });
    expect(await warmOf(steps, base)).toBe('skipped');
    expect(harnessStarts(base)).toBe(0);
  });

  it('[ADWW-04] a code stage starts nothing (invalid)', async () => {
    const { steps, base } = rig({ run: { state: 'green' } });
    expect(await warmOf(steps, base)).toBe('skipped');
    expect(harnessStarts(base)).toBe(0);
  });

  it('[ADWW-05] a warm start that ends on an unknown screen makes the first send fail as start-needs-person, with no second start (exceptional)', async () => {
    const { steps, base } = rig({ screen: THEME });
    expect(await warmOf(steps, base)).toBe('failed');
    expect(await sendOf(steps, base)).toStrictEqual({
      kind: 'failed',
      cause: 'start-needs-person',
    });
    expect(harnessStarts(base)).toBe(1);
    expect(base.core.calls.filter((call) => call.method === 'keys')).toStrictEqual([]);
  });
});
