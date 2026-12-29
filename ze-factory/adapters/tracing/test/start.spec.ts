import { op, panic, run } from '@better-effect/kernel';
import { DEFAULT_OTEL } from '@better-effect/zf-model';
import { fakeLog, valueOf } from '@better-effect/zf-testkit';
import { describe, expect, it, rstest } from '@rstest/core';
import { TRACING_HOST } from '../src/airlocks/host.ts';
import type { TracingHost } from '../src/airlocks/host.ts';
import { hooked } from '../src/hooked.ts';
import { COUNTS_EVERY_MS, startTracing } from '../src/start.ts';
import type { OpenSink } from '../src/start.ts';

const CONFIG = Object.freeze({ ...DEFAULT_OTEL, enabled: true, minSpanMs: 0 });

function rig(open: OpenSink, config = CONFIG) {
  const log = fakeLog();
  const timer = { work: (): void => undefined, stopped: false };
  const host: TracingHost = {
    ...TRACING_HOST,
    seed: () => '0123456789abcdef',
    every: (_ms, work) => {
      timer.work = work;
      return () => {
        timer.stopped = true;
      };
    },
  };
  const names = (): readonly string[] => log.events.map((event) => event.event);
  return { log, timer, names, start: startTracing({ config, log, open, host }) };
}

const NOTHING = op('nothing')(async () => Promise.resolve(1));

describe('the start of the live telemetry: unit tests generated from this BDD description: Given a config that is on, When the telemetry starts, Then it opens the sink for the loopback address, counts each minute and closes with a last count; When the sink cannot open or the address is not loopback, Then one event says so and the ops are still counted; When the close hangs or fails, Then the end of the runner does not wait longer than the limit', () => {
  it('[TRST-01] a start opens the sink, writes the counts each minute and closes it (valid)', async () => {
    const urls: string[] = [];
    const added: string[] = [];
    let closed = 0;
    const { log, timer, names, start } = rig(async ({ url, budget }) => {
      urls.push(url);
      return Promise.resolve({
        add: (seed) => {
          budget.take();
          added.push(seed.name);
        },
        close: async () => {
          closed += 1;
          return Promise.resolve();
        },
      });
    });
    const live = valueOf(await run(start));
    expect(urls).toStrictEqual(['http://127.0.0.1:4318/v1/traces']);
    await run(hooked(NOTHING, live.hook));
    timer.work();
    expect(added).toStrictEqual(['nothing']);
    expect(names()).toStrictEqual(['otel-started', 'op-counts', 'otel-spans']);
    expect(log.events[2]?.detail).toStrictEqual({
      made: 1,
      sent: 0,
      failed: 0,
      dropped: 0,
      queued: 1,
    });
    await run(live.close);
    expect([closed, timer.stopped]).toStrictEqual([1, true]);
    expect(names().at(-1)).toBe('otel-spans');
  });

  it('[TRST-02] an address that is not loopback opens nothing and is told, and the ops are counted (invalid)', async () => {
    const { log, timer, names, start } = rig(() => panic(new Error('opened')), {
      ...CONFIG,
      endpoint: 'http://collector.example:4318',
    });
    const live = valueOf(await run(start));
    await run(hooked(NOTHING, live.hook));
    timer.work();
    expect(names()).toStrictEqual(['otel-failed', 'op-counts']);
    expect(log.events[0]?.detail).toStrictEqual({
      why: 'the endpoint is not a loopback address',
    });
    expect(live.parent()).toBeUndefined();
    await run(live.close);
  });

  it('[TRST-03] an SDK that does not load is told and changes no op (exceptional)', async () => {
    const { names, start } = rig(async () => Promise.reject(new Error('no module')));
    const live = valueOf(await run(start));
    expect(names()).toStrictEqual(['otel-failed']);
    expect(await run(hooked(NOTHING, live.hook))).toMatchObject({ kind: 'ok', value: 1 });
    await run(live.close);
  });

  it('[TRST-04] a close that fails ends all the same (exceptional)', async () => {
    const { start } = rig(async () =>
      Promise.resolve({
        add: () => undefined,
        close: async () => Promise.reject(new Error('Timeout')),
      }),
    );
    const live = valueOf(await run(start));
    expect(await run(live.close)).toMatchObject({ kind: 'ok' });
  });

  it('[TRST-05] the SDK loads by default, and a dead collector costs only the count of failed spans (valid, exceptional)', async () => {
    const log = fakeLog();
    const config = { ...CONFIG, endpoint: 'http://127.0.0.1:1' };
    const live = valueOf(await run(startTracing({ config, log })));
    expect(await run(hooked(NOTHING, live.hook))).toMatchObject({ kind: 'ok', value: 1 });
    await run(live.close);
    expect(log.events.map((event) => event.event)).toStrictEqual([
      'otel-started',
      'op-counts',
      'otel-spans',
    ]);
    expect(log.events[2]?.detail).toMatchObject({ made: 1, sent: 0, queued: 0, failed: 1 });
  });

  it('[TRST-06] the timer of the machine runs each minute until it is stopped (valid)', async () => {
    rstest.useFakeTimers();
    let count = 0;
    const stop = TRACING_HOST.every(COUNTS_EVERY_MS, () => {
      count += 1;
    });
    await rstest.advanceTimersByTimeAsync(COUNTS_EVERY_MS * 2);
    stop();
    await rstest.advanceTimersByTimeAsync(COUNTS_EVERY_MS * 2);
    rstest.useRealTimers();
    expect(count).toBe(2);
    expect(TRACING_HOST.seed()).toMatch(/^[0-9a-f]{16}$/u);
  });
});
