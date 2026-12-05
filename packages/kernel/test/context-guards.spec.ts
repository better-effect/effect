import { describe, expect, it } from '@rstest/core';
import { NEVER_ABORTED_SIGNAL } from '../src/internal/context.ts';
import { ENDING_SINK, reportEnding, withSink } from '../src/internal/ending.ts';
import type { EndingRecord } from '../src/internal/ending.ts';
import { detachedSignalOf, JOIN_LIST, joinable, sinkOf } from '../src/internal/join.ts';
import type { Work } from '../src/internal/join.ts';
import { ok } from '../src/result.ts';
import type { RunContext } from '../src/types.ts';
import { deferred } from './support/deferred.ts';

const WAIT_UNTIL_MESSAGE = 'waitUntil needs a host sink or a run()';

interface Held {
  readonly label: string;
  readonly held: unknown;
}

const RECORD: EndingRecord = { kind: 'defect', value: 'boom', errors: [] };

const BAD_SINKS: readonly Held[] = [
  { label: 'a string', held: 'sink' },
  { label: 'a number', held: 42 },
  { label: 'an object', held: {} },
];

const noop = (): void => undefined;
const neverAborted = (): AbortSignal => NEVER_ABORTED_SIGNAL;

const NOT_JOINS: readonly Held[] = [
  { label: 'an object with no members', held: {} },
  { label: 'a string', held: 'join' },
  { label: 'a number', held: 7 },
  { label: 'an object with only a work set', held: { work: new Set<Work>() } },
  {
    label: 'an object without a user count',
    held: { work: new Set<Work>(), signal: neverAborted, stop: noop },
  },
  {
    label: 'an object whose work is an array',
    held: { work: [], signal: neverAborted, stop: noop, users: 1 },
  },
];

const FOUR_NOT_JOINS: readonly Held[] = NOT_JOINS.slice(0, 4);

function withKey(key: symbol, held: unknown): RunContext {
  const ctx: RunContext = {};
  Reflect.set(ctx, key, held);
  return ctx;
}

function settledWork(): Work {
  const done = deferred<ReturnType<typeof ok<number>>>();
  done.resolve(ok(1));
  return done.promise;
}

function joinOf(ctx: RunContext | undefined): unknown {
  return ctx === undefined ? undefined : Reflect.get(ctx, JOIN_LIST);
}

function present(ctx: RunContext | undefined): RunContext {
  expect(ctx).toBeDefined();
  return ctx ?? {};
}

async function drainedAfter(
  started: { readonly drain: () => Promise<void> },
  reach: () => (work: Work) => void,
): Promise<void> {
  const pending = deferred<ReturnType<typeof ok<number>>>();
  reach()(pending.promise);
  let drained = false;
  const draining = started.drain().then(() => {
    drained = true;
  });
  await Promise.resolve();
  await Promise.resolve();
  expect(drained).toBe(false);
  pending.resolve(ok(1));
  await draining;
  expect(drained).toBe(true);
}

describe('context guards', () => {
  for (const { label, held } of BAD_SINKS) {
    it(`[new] reportEnding ignores a context whose ending key holds ${label}`, () => {
      const ctx = withKey(ENDING_SINK, held);
      expect(() => {
        reportEnding(ctx, RECORD);
      }).not.toThrow();
    });
  }

  for (const { label, held } of NOT_JOINS) {
    it(`[new] sinkOf refuses a context whose join key holds ${label}`, () => {
      const ctx = withKey(JOIN_LIST, held);
      expect(() => {
        sinkOf(ctx)(settledWork());
      }).toThrow(WAIT_UNTIL_MESSAGE);
    });
  }

  for (const { label, held } of FOUR_NOT_JOINS) {
    it(`[new] detachedSignalOf gives the never-aborted signal when the join key holds ${label}`, () => {
      const ctx = withKey(JOIN_LIST, held);
      expect(detachedSignalOf(ctx)).toBe(NEVER_ABORTED_SIGNAL);
    });
  }

  for (const { label, held } of NOT_JOINS) {
    it(`[new] joinable starts its own join when the join key holds ${label}`, async () => {
      const ctx = withKey(JOIN_LIST, held);
      const started = joinable(ctx);
      const own = joinOf(started.ctx);
      expect(own).toBeDefined();
      expect(own).not.toBe(held);
      await drainedAfter(started, () => sinkOf(present(started.ctx)));
    });
  }

  it('[regression] reportEnding hands the record to the function under the ending key', () => {
    const seen: EndingRecord[] = [];
    const ctx = withKey(ENDING_SINK, (record: EndingRecord): void => {
      seen.push(record);
    });
    reportEnding(ctx, RECORD);
    expect(seen).toEqual([RECORD]);
  });

  it('[regression] reportEnding does nothing without a context or without the key', () => {
    expect(() => {
      reportEnding(undefined, RECORD);
      reportEnding({}, RECORD);
    }).not.toThrow();
  });

  it('[regression] withSink on a plain context makes the same object report to the sink', () => {
    const ctx: RunContext = {};
    const sink = withSink(ctx);
    expect(sink.ctx).toBe(ctx);
    reportEnding(ctx, RECORD);
    expect(sink.find('boom')).toBe(RECORD);
    sink.release();
  });

  it('[regression] withSink on a frozen context reports through a copy', () => {
    const ctx: RunContext = Object.freeze({});
    const sink = withSink(ctx);
    expect(sink.ctx).not.toBe(ctx);
    reportEnding(sink.ctx, RECORD);
    expect(sink.find('boom')).toBe(RECORD);
  });

  it('[regression] a context copied by spread still reaches the same join', async () => {
    const started = joinable({});
    const copy: RunContext = { ...started.ctx };
    expect(joinOf(copy)).toBe(joinOf(started.ctx));
    await drainedAfter(started, () => sinkOf(copy));
  });

  it('[regression] joinable on a frozen context hands out a copy that carries the join', async () => {
    const ctx: RunContext = Object.freeze({});
    const started = joinable(ctx);
    expect(started.ctx).not.toBe(ctx);
    expect(joinOf(started.ctx)).toBeDefined();
    await drainedAfter(started, () => sinkOf(present(started.ctx)));
  });

  it('[regression] a run nested on a joined context shares the join of the outer run', async () => {
    const outer = joinable({});
    const inner = joinable(outer.ctx);
    expect(joinOf(inner.ctx)).toBe(joinOf(outer.ctx));
    await inner.drain();
    await drainedAfter(outer, () => sinkOf(present(outer.ctx)));
  });
});
