import { describe, expect, it } from '@rstest/core';
import { ok, panic, run, settleSync } from '@better-effect/kernel';
import type { FileWatchInput } from '@better-effect/zf-ports';
import { RUN_FILES } from '@better-effect/zf-model';
import type { SlotRecord } from '@better-effect/zf-model';
import { patchSlot } from '@better-effect/zf-state';
import {
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { TURN_POLL_MS } from '../src/loop-results.ts';
import type { Steps, WatchOutcome } from '../src/steps.ts';
import type { TestDeps } from './support/context.ts';
import { build, drive, WATCH_MEMORY } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const SETTLE_TURNS = 100;
const GOOD = JSON.stringify({ runId: SAMPLE_RUN });

interface Rig {
  readonly driven: Driven;
  readonly parts: TestDeps;
  readonly watches: FileWatchInput[];
  readonly closed: string[];
  readonly watched: number[];
  readonly finished: number[];
  readonly claims: number[];
  readonly write: (text: string) => Promise<void>;
  readonly change: () => void;
  readonly settle: () => Promise<void>;
  readonly idle: () => void;
}

interface RigInput {
  readonly working?: boolean;
  readonly noWatch?: boolean;
  readonly broken?: boolean;
  readonly steps?: Partial<Steps>;
  readonly slot?: Partial<SlotRecord>;
}

function rigOf(input: RigInput = {}): Rig {
  const watches: FileWatchInput[] = [];
  const closed: string[] = [];
  const watched: number[] = [];
  const finished: number[] = [];
  const claims: number[] = [];
  const busy = { now: input.working === true };
  let written: string | undefined;
  const files = { get: () => written };
  const base = build(
    {
      watchSlot: ({ now }) => {
        watched.push(now);
        const text = files.get();
        const outcome: WatchOutcome =
          text === GOOD && !busy.now
            ? { kind: 'turn-ended', memory: WATCH_MEMORY }
            : { kind: 'keep', memory: WATCH_MEMORY, lastActivityAt: 0 };
        return done(outcome);
      },
      finishRun: () => {
        finished.push(parts.clock.now());
        return async (given, ctx) => {
          await patchSlot(parts.cell, SAMPLE_SLOT, (record) => ({
            ...record,
            phase: 'free',
            run: null,
          }))(given, ctx);
          return done({ kind: 'no-run' as const })(given, ctx);
        };
      },
      claimForFreeSlots: ({ now }) => {
        claims.push(now);
        return done({
          claimed: [],
          idle: [],
          resumed: [],
          boardFailure: undefined,
          fatal: undefined,
        });
      },
      ...input.steps,
    },
    sampleState({ slots: [sampleSlot({ phase: 'running', run: sampleRun(), ...input.slot })] }),
    [{ name: SAMPLE_SLOT, kind: 'claude', status: input.working === true ? 'working' : 'idle' }],
  );
  const parts: TestDeps = {
    ...base,
    deps: {
      ...base.deps,
      ...(input.noWatch === true
        ? {}
        : {
            watchFile: (request: FileWatchInput) => {
              watches.push(request);
              if (input.broken === true) return settleSync(() => panic(new Error('no watch')));
              return ok({
                close: () => {
                  closed.push(request.dir);
                },
              });
            },
          }),
    },
  };
  const driven = drive(parts);
  const settle = async (): Promise<void> => {
    for (let count = 0; count < SETTLE_TURNS; count += 1) await parts.clock.advance(0);
  };
  return {
    driven,
    parts,
    watches,
    closed,
    watched,
    finished,
    claims,
    write: async (text) => {
      written = text;
      await run(parts.files.runs.write(SAMPLE_RUN_DIR, RUN_FILES.result, text));
    },
    change: () => {
      for (const watch of watches) watch.onChange();
    },
    settle,
    idle: () => {
      busy.now = false;
      parts.core.setStatus(SAMPLE_SLOT, 'idle');
    },
  };
}

describe('result watch: unit tests generated from this BDD description: Given a run whose folder is watched, When a complete result.json lands, Then the finish starts with no sleep (RWA-01) and the freed slot is claimed one second after the last tick at the latest (RWA-02); When the file is half written, names another run or is gone, Then nothing starts (RWA-03); When the session still works, Then the slot is asked again each second until the turn ends (RWA-04); When the watch gives no event or the host has no watch, Then the tick of 15 seconds finds the result (RWA-05, RWA-06); When the watch and the tick both see the result, Then it is handled once (RWA-07); When an event comes while the slot has a task, Then it is not lost (RWA-08); When the run ends or the loop ends, Then the watch is closed (RWA-09)', () => {
  it('[RWA-01] a complete result starts the finish at the time of the event (valid)', async () => {
    const rig = rigOf();
    await rig.driven.tick();
    expect(rig.watches.map((watch) => [watch.dir, watch.name])).toStrictEqual([
      [SAMPLE_RUN_DIR, RUN_FILES.result],
    ]);
    await rig.parts.clock.advance(3000);
    const at = rig.parts.clock.now();
    await rig.write(GOOD);
    rig.change();
    await rig.settle();
    expect(rig.finished).toStrictEqual([at]);
  });

  it('[RWA-02] the freed slot starts a claim with no wait for the 15 second tick (valid)', async () => {
    const rig = rigOf();
    await rig.driven.tick();
    await rig.parts.clock.advance(3000);
    const at = rig.parts.clock.now();
    const before = rig.claims.length;
    await rig.write(GOOD);
    rig.change();
    await rig.settle();
    expect(rig.claims.slice(before)).toStrictEqual([at]);
  });

  it('[RWA-03] a half-written file, a file of another run and a missing file start nothing (invalid)', async () => {
    const rig = rigOf();
    await rig.driven.tick();
    const before = rig.watched.length;
    rig.change();
    await rig.settle();
    await rig.write(GOOD.slice(0, 10));
    rig.change();
    await rig.settle();
    await rig.write(JSON.stringify({ runId: 'other@20261218T100000Z' }));
    rig.change();
    await rig.settle();
    expect(rig.watched).toHaveLength(before);
    expect(rig.finished).toStrictEqual([]);
  });

  it('[RWA-04] a session that still works is asked each second and the finish starts when its turn ends (valid)', async () => {
    const rig = rigOf({ working: true });
    await rig.driven.tick();
    const at = rig.parts.clock.now();
    await rig.write(GOOD);
    rig.change();
    await rig.settle();
    await rig.parts.clock.advance(TURN_POLL_MS);
    await rig.settle();
    expect(rig.finished).toStrictEqual([]);
    rig.idle();
    await rig.parts.clock.advance(TURN_POLL_MS);
    await rig.settle();
    expect(rig.finished).toStrictEqual([at + 2 * TURN_POLL_MS]);
  });

  it('[RWA-05] a result that gives no event is found by the next tick (exceptional)', async () => {
    const rig = rigOf();
    await rig.driven.tick();
    await rig.write(GOOD);
    await rig.driven.tick();
    expect(rig.finished).toHaveLength(1);
  });

  it('[RWA-06] a host with no watch works as before, and a watch that cannot start is logged once (exceptional)', async () => {
    const none = rigOf({ noWatch: true });
    await none.driven.tick();
    await none.write(GOOD);
    await none.driven.tick();
    expect(none.finished).toHaveLength(1);
    const broken = rigOf({ broken: true });
    await broken.driven.tick();
    await broken.driven.tick();
    const names = broken.parts.log.events.map((event) => event.event);
    expect(names.filter((name) => name === 'result-watch-failed')).toHaveLength(1);
    await broken.write(GOOD);
    await broken.driven.tick();
    expect(broken.finished).toHaveLength(1);
  });

  it('[RWA-07] many events and a tick at the same time handle the result once (invalid)', async () => {
    const rig = rigOf();
    await rig.driven.tick();
    await rig.write(GOOD);
    rig.change();
    rig.change();
    await rig.driven.tick();
    rig.change();
    await rig.driven.tick();
    expect(rig.finished).toHaveLength(1);
  });

  it('[RWA-08] an event during a slow watch runs a second watch when the first ends (valid)', async () => {
    const slow: { open: (() => void) | undefined; count: number } = { open: undefined, count: 0 };
    const rig = rigOf({
      steps: {
        watchSlot: () => async (given, ctx) => {
          slow.count += 1;
          if (slow.count === 1) {
            await new Promise<void>((resolve) => {
              slow.open = resolve;
            });
          }
          return done<WatchOutcome>({ kind: 'keep', memory: WATCH_MEMORY, lastActivityAt: 0 })(
            given,
            ctx,
          );
        },
      },
    });
    await rig.settle();
    expect(slow.count).toBe(1);
    await rig.write(GOOD);
    rig.change();
    await rig.settle();
    expect(slow.count).toBe(1);
    slow.open?.();
    await rig.settle();
    expect(slow.count).toBe(2);
  });

  it('[RWA-09] the watch closes with its run, and the end of the loop closes the others (valid)', async () => {
    const rig = rigOf();
    await rig.driven.tick();
    await rig.write(GOOD);
    rig.change();
    await rig.settle();
    expect(rig.closed).toStrictEqual([SAMPLE_RUN_DIR]);
    const open = rigOf();
    await open.driven.tick();
    open.parts.signals.send('SIGINT');
    open.parts.signals.send('SIGINT');
    expect(await open.driven.until(() => open.driven.end() !== undefined)).toBe(true);
    expect(open.closed).toStrictEqual([SAMPLE_RUN_DIR]);
  });
});
