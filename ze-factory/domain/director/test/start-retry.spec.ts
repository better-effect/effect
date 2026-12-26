import { describe, expect, it } from '@rstest/core';
import { err, ok, op, run } from '@better-effect/kernel';
import { CheckFailed, HOME_FILES, StateError } from '@better-effect/zf-model';
import { sampleFlags } from '@better-effect/zf-testkit';
import type { Steps } from '../src/steps.ts';
import { ensureWaitMs, trackerOpensIn } from '../src/start-retry.ts';
import { stopKind } from '../src/stop.ts';
import { build, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const REPORT = {
  reports: [
    {
      slot: 'mbp-worker-1',
      harness: 'claude',
      model: 'm',
      start: 'ready' as const,
      why: undefined,
    },
  ],
  warnings: [],
  pendingChange: new Map(),
  retiring: [],
};

function failing(): ReturnType<Steps['ensureSlots']> {
  return async () =>
    Promise.resolve(
      err(new CheckFailed({ check: 'core', message: 'herdr-core is down', fix: 'start it' })),
    );
}

describe('start retry: unit tests generated from this BDD description: Given a loop whose ensureSlots fails at the start, When the failure is no state fault, Then it is tried again with waits of 5 s, 10 s and so on up to 5 minutes, a signal during the wait ends the runner with exit 0 and the reason drain, a stop word during a resume stop ends it with exit 0 as well (RSM-78), and a state fault still fails at once; and Given a plan with its own jobs or only the flag, Then ensureSlots gets the jobs of the plan, else those of the flag', () => {
  it('[ADBF-01] the second try passes after one wait, and each failed try logs ensure-slots-retry (valid)', async () => {
    let tries = 0;
    const parts = build({
      ensureSlots: () => {
        tries += 1;
        return tries === 1 ? failing() : done(REPORT);
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => tries >= 2, 6)).toBe(true);
    expect(tries).toBe(2);
    const retries = parts.log.events.filter((event) => event.event === 'ensure-slots-retry');
    expect(retries).toHaveLength(1);
    expect(retries[0]?.detail).toMatchObject({ attempt: 1, waitMs: 5000 });
    expect(driven.end()).toBeUndefined();
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADBF-02] a signal during the wait ends the runner with exit 0 and the reason drain, and no second try runs (invalid)', async () => {
    let tries = 0;
    const parts = build({
      ensureSlots: () => {
        tries += 1;
        return failing();
      },
    });
    const driven = drive(parts);
    for (let flush = 0; flush < 6; flush += 1) await parts.clock.advance(0);
    expect(tries).toBe(1);
    parts.signals.send('SIGTERM');
    expect(await driven.until(() => driven.end() !== undefined, 4)).toBe(true);
    expect(driven.end()?.exit).toBe(0);
    expect(driven.end()?.reason).toBe('drain');
    expect(tries).toBe(1);
  });

  it('[RSM-26] two signals or the word resume during the wait end the runner with exit 76, so the supervisor starts it again (valid)', async () => {
    for (const word of [undefined, 'resume flag\n']) {
      const parts = build({ ensureSlots: () => failing(), stopKind });
      const driven = drive(parts);
      for (let flush = 0; flush < 6; flush += 1) await parts.clock.advance(0);
      if (word === undefined) {
        parts.signals.send('SIGINT');
        parts.signals.send('SIGINT');
      } else {
        await run(parts.files.stop.write(word));
        parts.signals.wake();
      }
      expect(await driven.until(() => driven.end() !== undefined, 4)).toBe(true);
      expect(driven.end()).toMatchObject({ exit: 76, reason: 'resume' });
    }
  });

  it('[RSM-78] a stop word that comes during the resume stop of a retry ends the runner with exit 0, so nothing starts it again (exceptional)', async () => {
    for (const word of ['now flag\n', 'drain flag\n']) {
      const parts = build({ ensureSlots: () => failing(), stopKind });
      const { write } = parts.files.runs;
      const runs = {
        ...parts.files.runs,
        write: (dir: string, name: string, text: string) =>
          op<{ errors: StateError }>('late-word')(async (task) => {
            if (name === HOME_FILES.resume) await task.use(parts.files.stop.write(word));
            return task.use(write(dir, name, text));
          }),
      };
      const driven = drive({ ...parts, deps: { ...parts.deps, files: { ...parts.files, runs } } });
      for (let flush = 0; flush < 6; flush += 1) await parts.clock.advance(0);
      parts.signals.send('SIGINT');
      parts.signals.send('SIGINT');
      expect(await driven.until(() => driven.end() !== undefined, 4)).toBe(true);
      expect(driven.end()).toMatchObject({ exit: 0, reason: 'drain' });
    }
  });

  it('[ADBF-04] ensureSlots gets the jobs of the plan with no --jobs flag, the jobs of the flag when the plan names none, and an empty plan list wins over the flag (valid, exceptional)', async () => {
    const flags = { ...sampleFlags(), once: false };
    const cases = [
      { plan: { flags, jobs: ['triage'] as const }, wanted: ['triage'] },
      { plan: { flags: { ...flags, jobs: ['sweep'] as const } }, wanted: ['sweep'] },
      { plan: { flags: { ...flags, jobs: ['sweep'] as const }, jobs: [] }, wanted: [] },
    ];
    for (const { plan, wanted } of cases) {
      const given: (readonly string[] | undefined)[] = [];
      const parts = build(
        {
          ensureSlots: (input) => {
            given.push(input.jobs);
            return done(REPORT);
          },
        },
        undefined,
        undefined,
        plan,
      );
      const driven = drive(parts);
      await driven.until(() => given.length > 0, 6);
      expect(given[0]).toStrictEqual(wanted);
      parts.signals.send('SIGINT');
      await driven.until(() => driven.end() !== undefined);
    }
  });

  it('[ADBF-03] a state fault of ensureSlots still fails at once and is not tried again (exceptional)', async () => {
    let tries = 0;
    const parts = build({
      ensureSlots: () => {
        tries += 1;
        return async () =>
          Promise.resolve(
            err(new StateError({ message: 'disk gone', file: 'state.json', problems: [] })),
          );
      },
    });
    const driven = drive(parts);
    await driven.until(() => driven.failure() !== undefined, 6);
    expect(driven.failure()).toBe('failure');
    expect(tries).toBe(1);
  });

  it('[ADBF-03a] the stop file during the retry ends the runner with exit 0 and the reason drain (exceptional)', async () => {
    let tries = 0;
    const parts = build({
      ensureSlots: () => {
        tries += 1;
        return failing();
      },
    });
    await run(parts.files.stop.write('drain flag\n'));
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined, 4)).toBe(true);
    expect(driven.end()?.reason).toBe('drain');
    expect(tries).toBe(1);
  });

  it('[ADBF-08] a start that the empty GitHub budget holds back waits for the reset and no longer (valid)', async () => {
    let tries = 0;
    const parts = build({
      ensureSlots: () => {
        tries += 1;
        return failing();
      },
    });
    const resetAt = parts.clock.now() + 12_000;
    const budget = () => ({
      limit: 5000,
      remaining: 11,
      resetAt,
      low: true,
      level: 'first-only' as const,
    });
    const tracker = Object.assign(parts.tracker, { budget });
    const driven = drive({ ...parts, deps: { ...parts.deps, tracker: () => tracker } });
    const waits = (): readonly unknown[] =>
      parts.log.events
        .filter((event) => event.event === 'ensure-slots-retry')
        .map((event) => event.detail?.['waitMs']);
    expect(await driven.until(() => tries >= 4, 12)).toBe(true);
    expect(waits().slice(0, 3)).toStrictEqual([5000, 8000, 20_000]);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADBF-09] only a budget for first calls or a pause gives a time, the earliest one counts, and it is never under 5 s (valid, invalid, exceptional)', () => {
    const at = (level: 'first-only' | 'slow', resetAt: number) => ({
      budget: () => ({ limit: 5000, remaining: 11, resetAt, low: true, level }),
    });
    expect(trackerOpensIn(at('first-only', 61_000), 1000)).toBe(61_000);
    expect(trackerOpensIn(at('slow', 61_000), 1000)).toBeUndefined();
    expect(trackerOpensIn(at('first-only', 900), 1000)).toBeUndefined();
    expect(trackerOpensIn({ pausedUntil: () => ({ core: 31_000, graphql: 500 }) }, 1000)).toBe(
      31_000,
    );
    const both = { ...at('first-only', 61_000), pausedUntil: () => ({ core: 1500 }) };
    expect(trackerOpensIn(both, 1000)).toBe(5000);
    expect(trackerOpensIn({}, 1000)).toBeUndefined();
  });

  it('[ADBF-03b] the wait is 5 s, 10 s, 20 s and so on, and never more than 5 minutes (valid, exceptional)', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map((attempt) => ensureWaitMs(attempt))).toStrictEqual([
      5000, 10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000,
    ]);
    expect(ensureWaitMs(0)).toBe(5000);
    expect(ok(1).kind).toBe('ok');
  });
});
