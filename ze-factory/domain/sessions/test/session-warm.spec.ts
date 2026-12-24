import { describe, expect, it } from '@rstest/core';
import { valueOp } from '@better-effect/zf-model';
import type { RunRecord, SlotRecord } from '@better-effect/zf-model';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';
import type { Agent, SessionHost } from '@better-effect/zf-session-host-contract';
import type { FakeSessionHost } from '@better-effect/zf-testkit';
import {
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { launchKeyOf } from '../src/launch-key.ts';
import { launchMemory } from '../src/launch-kit.ts';
import type { LaunchDeps } from '../src/launch-kit.ts';
import { warmStart, WARM_OUTCOMES_MAX } from '../src/session-warm.ts';
import type { WarmResult } from '../src/session-warm.ts';
import type { Rig, RigOptions, WrapCore } from '../src/testkit/session-kit.ts';
import {
  callsOf,
  drive,
  RIG_PLACE,
  SERVER,
  sessionRig,
  valueOf,
} from '../src/testkit/session-kit.ts';

const THEME = 'Choose a theme\n 1. Dark\n 2. Light';
const START_SCREEN_FILE = `${SAMPLE_RUN_DIR}/start-screen.txt`;

interface Setup {
  readonly slot?: Partial<SlotRecord>;
  readonly run?: Partial<RunRecord>;
  readonly agent?: Partial<Agent>;
  readonly wrap?: WrapCore;
  readonly harness?: RigOptions['harness'];
  readonly core?: RigOptions['core'];
}
interface Bed {
  readonly rig: Rig;
  readonly deps: LaunchDeps;
}

function startsClaude(text: string): boolean {
  return text.startsWith('/bin/sh -c ') && text.includes("'claude'");
}

function stuckOnScreen(screen: string): WrapCore {
  return (base: FakeSessionHost): SessionHost => ({
    ...base,
    send: (name, text) => async (ctx) => {
      const result = await base.send(name, text)(ctx);
      if (startsClaude(text)) {
        base.setStatus(name, 'working');
        base.setScreen(name, screen);
      }
      return result;
    },
  });
}

function exitsAfterStart(output: string): WrapCore {
  return (base: FakeSessionHost): SessionHost => ({
    ...base,
    send: (name, text) => async (ctx) => {
      const result = await base.send(name, text)(ctx);
      if (startsClaude(text)) {
        base.exitHarness(name);
        base.setScreen(name, `$ ${text}\n${output}\n$ `);
      }
      return result;
    },
  });
}

function bed(setup: Setup = {}): Bed {
  const slot = sampleSlot({
    phase: 'claimed',
    run: sampleRun(setup.run),
    ...setup.slot,
  });
  const agent: Agent | undefined =
    setup.agent === undefined
      ? undefined
      : {
          name: SAMPLE_SLOT,
          address: 't1',
          kind: 'claude',
          status: 'idle',
          turn: 0,
          ...setup.agent,
        };
  const rig = sessionRig({
    state: sampleState({ slots: [slot] }),
    core: {
      coreId: SERVER,
      ...(agent === undefined
        ? { terminals: [{ name: SAMPLE_SLOT, address: 't1' }] }
        : { agents: [agent] }),
      ...setup.core,
    },
    ...(setup.wrap === undefined ? {} : { wrap: setup.wrap }),
    ...(setup.harness === undefined ? {} : { harness: setup.harness }),
  });
  const deps: LaunchDeps = {
    ...rig.deps,
    exists: (path) => valueOp(path.length > 0),
    memory: launchMemory(),
    silenceMs: 900_000,
  };
  return { rig, deps };
}

async function warm(held: Bed, place: HarnessPlace = RIG_PLACE): Promise<WarmResult | undefined> {
  return valueOf(
    await drive(
      warmStart(held.deps, { slot: SAMPLE_SLOT, coreId: SERVER, place })({}),
      held.rig.clock,
    ),
  );
}

function harnessStarts(held: Bed): number {
  return callsOf(held.rig.core, 'send').filter((args) => startsClaude(String(args[1]))).length;
}

function keyOfBed(held: Bed): string | undefined {
  return launchKeyOf(held.deps, {
    slot: SAMPLE_SLOT,
    harness: 'claude',
    model: SAMPLE_MODEL,
    role: 'worker',
    place: RIG_PLACE,
  });
}

describe('warm start: unit tests generated from this BDD description: Given a claimed slot of a worker whose terminal holds a plain shell, When the runner starts the harness of the next order before the send, Then the harness starts once in the planned place, the session is cleared and the launch key is stored, an agent in the terminal, a run that sent a prompt, a slot that waits for a person, a job slot or a slot with no terminal gives skipped with no start and no key sent, a start that ends on an unknown screen stores the failed outcome of the run, saves the screen, holds the slot, sends no key and stores no launch key, a harness that exits at once stores start-exited, a session host that does not answer gives skipped with no throw, and the memory of stored outcomes stays under its bound (ADWM-01 to ADWM-08)', () => {
  it('[ADWM-01] a plain shell gives started, one harness start in the planned place, a cleared session and a stored launch key (valid)', async () => {
    const held = bed();
    expect(await warm(held)).toBe('started');
    expect(harnessStarts(held)).toBe(1);
    expect(held.rig.core.cwdOf(SAMPLE_SLOT)).toBe(RIG_PLACE.root);
    expect(held.rig.cell.get().slots[0]?.session.state).toBe('cleared');
    expect(held.deps.memory.launchKeys.get(SAMPLE_SLOT)).toBe(keyOfBed(held));
    expect(held.rig.log.events.some((event) => event.event === 'session-warm-ready')).toBe(true);
  });

  it('[ADWM-02] an agent of ours in the terminal gives skipped, with no start and no key sent (invalid)', async () => {
    const held = bed({ agent: {} });
    expect(await warm(held)).toBe('skipped');
    expect(harnessStarts(held)).toBe(0);
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(held.deps.memory.launchKeys.size).toBe(0);
  });

  it('[ADWM-03] a run that already sent a prompt gives skipped (invalid)', async () => {
    const held = bed({ run: { promptAttempts: 1 } });
    expect(await warm(held)).toBe('skipped');
    expect(harnessStarts(held)).toBe(0);
  });

  it('[ADWM-04] a session that waits for a person, a job slot and a slot with no terminal give skipped (invalid)', async () => {
    const waiting = bed({
      slot: {
        session: { state: 'needs-person', clearedAt: null, startedIn: null, lastTryAt: null },
      },
    });
    expect(await warm(waiting)).toBe('skipped');
    const job = bed({ slot: { role: 'sweep' } });
    expect(await warm(job)).toBe('skipped');
    const bare = bed({ slot: { terminal: null } });
    expect(await warm(bare)).toBe('skipped');
    expect(harnessStarts(waiting) + harnessStarts(job) + harnessStarts(bare)).toBe(0);
  });

  it('[ADWM-05] a start that ends on an unknown screen stores failed start-needs-person, saves the screen, holds the slot, sends no key and stores no launch key (exceptional)', async () => {
    const held = bed({ wrap: stuckOnScreen(THEME) });
    expect(await warm(held)).toBe('failed');
    expect(held.deps.memory.warmOutcomes.get(SAMPLE_RUN)).toStrictEqual({
      kind: 'failed',
      cause: 'start-needs-person',
    });
    expect(held.rig.written.get(START_SCREEN_FILE)).toBe(THEME);
    expect(held.rig.cell.get().slots[0]?.session.state).toBe('needs-person');
    expect(held.rig.cell.get().holds).toMatchObject([
      { scope: `slot:${SAMPLE_SLOT}`, cause: 'start-screen' },
    ]);
    expect(callsOf(held.rig.core, 'keys')).toStrictEqual([]);
    expect(held.deps.memory.launchKeys.size).toBe(0);
  });

  it('[ADWM-06] a harness that exits at once stores failed start-exited with its first line (exceptional)', async () => {
    const held = bed({ wrap: exitsAfterStart('Error: bad flag') });
    expect(await warm(held)).toBe('failed');
    expect(held.deps.memory.warmOutcomes.get(SAMPLE_RUN)).toStrictEqual({
      kind: 'failed',
      cause: 'start-exited',
      reason: 'Error: bad flag',
    });
    expect(held.deps.memory.launchKeys.size).toBe(0);
  });

  it('[ADWM-07] a model that is not confirmed gives the same hold as the gate: failed start-needs-person with the screen saved and no launch key (exceptional)', async () => {
    const held = bed({ harness: { claude: { modelProof: /never-on-screen/u } } });
    expect(await warm(held)).toBe('failed');
    expect(held.deps.memory.warmOutcomes.get(SAMPLE_RUN)).toStrictEqual({
      kind: 'failed',
      cause: 'start-needs-person',
    });
    expect(held.rig.written.has(START_SCREEN_FILE)).toBe(true);
    expect(held.deps.memory.launchKeys.size).toBe(0);
  });

  it('[ADWM-08] a session host that does not answer gives skipped with no throw, and many stored outcomes stay under the bound (exceptional)', async () => {
    const silent = bed();
    silent.rig.core.failAll('no_answer');
    expect(await warm(silent)).toBe('skipped');
    expect(harnessStarts(silent)).toBe(0);
    const held = bed({ wrap: exitsAfterStart('Error: bad flag') });
    for (let at = 0; at < WARM_OUTCOMES_MAX; at += 1) {
      held.deps.memory.warmOutcomes.set(`old-${String(at)}`, {
        kind: 'failed',
        cause: 'start-exited',
      });
    }
    expect(await warm(held)).toBe('failed');
    expect(held.deps.memory.warmOutcomes.size).toBe(WARM_OUTCOMES_MAX);
    expect(held.deps.memory.warmOutcomes.has('old-0')).toBe(false);
    expect(held.deps.memory.warmOutcomes.has(SAMPLE_RUN)).toBe(true);
  });
});
