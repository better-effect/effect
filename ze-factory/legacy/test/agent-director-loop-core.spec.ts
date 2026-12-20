import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { DirectorEnd } from '../agent-director/src/loop.ts';
import { runDirector } from '../agent-director/src/loop.ts';
import { TICK_MS } from '../agent-director/src/model.ts';
import type { Claimed } from '../agent-director/src/claim-types.ts';
import type { Steps } from '../agent-director/src/steps.ts';
import { testDeps } from './support/agent-director/context.ts';
import type { TestDeps } from './support/agent-director/context.ts';
import {
  sampleClaimed,
  sampleConfig,
  SAMPLE_MAIN_CLONE,
} from './support/agent-director/fixtures.ts';
import { realTables } from './support/agent-director/real-tables.ts';
import { done, quietSteps } from './support/agent-director/quiet-steps.ts';

const CONFIG = sampleConfig();
const TEXTS: Readonly<Record<string, string>> = Object.freeze({
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.limitsFile}`]: '- `lease`: A claim lease is 30 minutes.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.markersFile}`]: '- `claim`: `CLAIM stage=<state>`.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[0] ?? ''}`]: realTables()[0] ?? '',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[1] ?? ''}`]: realTables()[1] ?? '',
});
const FLUSHES = 6;
const TICKS = 40;

interface Driven {
  readonly end: () => DirectorEnd | undefined;
  readonly settled: Promise<void>;
  readonly until: (condition: () => boolean, limit?: number) => Promise<boolean>;
}

function drive(parts: TestDeps): Driven {
  let end: DirectorEnd | undefined;
  const settled = (async (): Promise<void> => {
    const result: Result<DirectorEnd, unknown> = await run(
      runDirector(parts.plan, parts.deps),
      {},
      { clock: parts.clock },
    );
    if (result.kind === 'ok') end = result.value;
  })();
  const flush = async (): Promise<void> => {
    for (let count = 0; count < FLUSHES; count += 1) await parts.clock.advance(0);
  };
  const tick = async (): Promise<void> => {
    await flush();
    await parts.clock.advance(TICK_MS);
    await flush();
  };
  const until = async (condition: () => boolean, limit = TICKS): Promise<boolean> => {
    for (let count = 0; count < limit && !condition(); count += 1) await tick();
    return condition();
  };
  return { end: () => end, settled, until };
}

function claimWhen(open: () => boolean, claimed: Claimed): Steps['claimForFreeSlots'] {
  let given = false;
  return () => {
    const now = open() && !given;
    given ||= now;
    return done({
      claimed: now ? [claimed] : [],
      idle: [],
      boardFailure: undefined,
      fatal: undefined,
    });
  };
}

function eventsOf(parts: TestDeps, name: string) {
  return parts.log.events.filter((event) => event.event === name);
}

interface Bed {
  readonly parts: TestDeps;
  readonly driven: Driven;
  readonly sent: (string | undefined)[];
  readonly open: () => void;
}

function bed(): Bed {
  const sent: (string | undefined)[] = [];
  let changed = false;
  const parts = testDeps({
    steps: {
      ...quietSteps(),
      claimForFreeSlots: claimWhen(() => changed, sampleClaimed()),
      sendOrder: (input) => {
        sent.push(input.coreId);
        return done({ kind: 'started', beat: true });
      },
    },
    texts: TEXTS,
  });
  return {
    parts,
    driven: drive(parts),
    sent,
    open: () => {
      changed = true;
    },
  };
}

async function stop(held: Bed): Promise<void> {
  held.parts.signals.send('SIGINT');
  await held.driven.until(() => held.driven.end() !== undefined);
}

describe('loop server id: unit tests generated from this BDD description: Given a loop that reads the herdr-core id in its setup, When the id changes, disappears or cannot be read between two ticks, Then the loop reads it again at each tick, writes it to the state, names the change in an event, hands the new id to the steps and keeps the old id while Herdr does not answer', () => {
  it('[ADSV-01] a new server id is written to the state, named in an event and given to the next order (valid)', async () => {
    const held = bed();
    await held.driven.until(() => false, 3);
    held.parts.core.setCoreID('server-2');
    held.open();
    expect(await held.driven.until(() => held.sent.length > 0)).toBe(true);
    expect(held.sent).toStrictEqual(['server-2']);
    expect(held.parts.cell.get().coreId).toBe('server-2');
    const changes = eventsOf(held.parts, 'core-changed');
    expect(changes).toHaveLength(1);
    expect(changes[0]?.detail).toStrictEqual({ from: 'server-1', to: 'server-2' });
    await stop(held);
  });

  it('[ADSV-02] an id that does not change gives no event (valid)', async () => {
    const held = bed();
    await held.driven.until(() => false, 5);
    expect(eventsOf(held.parts, 'core-changed')).toHaveLength(0);
    expect(held.parts.cell.get().coreId).toBe('server-1');
    await stop(held);
  });

  it('[ADSV-03] a server that gives no id is an id of undefined for the steps and null in the state (invalid)', async () => {
    const held = bed();
    await held.driven.until(() => false, 3);
    held.parts.core.setCoreID(undefined);
    held.open();
    expect(await held.driven.until(() => held.sent.length > 0)).toBe(true);
    expect(held.sent).toStrictEqual([undefined]);
    expect(held.parts.cell.get().coreId).toBeNull();
    await stop(held);
  });

  it('[ADSV-04] a read that fails keeps the old id and gives no event (exceptional)', async () => {
    const held = bed();
    await held.driven.until(() => false, 3);
    for (let count = 0; count < 6; count += 1) held.parts.core.failNext('coreID', 'down');
    held.open();
    expect(await held.driven.until(() => held.sent.length > 0)).toBe(true);
    expect(held.sent).toStrictEqual(['server-1']);
    expect(eventsOf(held.parts, 'core-changed')).toHaveLength(0);
    await stop(held);
  });

  it('[ADSV-05] after a change of the id the session proofs stay as they are: a session of the old life stays foreign (valid)', async () => {
    const held = bed();
    await held.driven.until(() => false, 2);
    const before = held.parts.cell.get().slots.map((slot) => slot.session.startedIn);
    held.parts.core.setCoreID('server-2');
    await held.driven.until(() => held.parts.cell.get().coreId === 'server-2');
    const after = held.parts.cell.get().slots.map((slot) => slot.session.startedIn);
    expect(after).toStrictEqual(before);
    expect(after.every((id) => id !== 'server-2')).toBe(true);
    await stop(held);
  });
});
