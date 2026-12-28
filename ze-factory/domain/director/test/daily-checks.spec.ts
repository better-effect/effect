import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_TUNING, startedHold } from '@better-effect/zf-model';
import { holdsOf, stateCell } from '@better-effect/zf-state';
import { fakeFiles, fakeLog, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { PRICE_OLD_DAYS, dailyChecksStepOf, dailyDue } from '../src/daily-checks.ts';
import type { DailyMemory, DailyPorts } from '../src/daily-checks.ts';
import { housekeepingStepOf } from '../src/housekeeping-steps.ts';
import type { DailyReport } from '../src/loop-context.ts';
import { NO_CLEANUP } from '../src/worktree-cleanup.ts';
import { parksDueNow, runnerHoldOf } from '../src/wiring-housekeeping.ts';
import { done } from './support/quiet-steps.ts';

const DAY = 86_400_000;
const MINUTE = 60_000;

function reportOf(over: Partial<DailyReport> = {}): DailyReport {
  return {
    priceAgeDays: 10,
    harnessVersions: { grok: '1.0.0', codex: '2.0.0' },
    telemetry: 'ok',
    login: 'octo',
    ...over,
  };
}

interface Probe {
  readonly ports: DailyPorts;
  readonly log: ReturnType<typeof fakeLog>;
  readonly held: string[];
  readonly changed: string[];
}

function probeOf(
  checks: (() => Op<DailyReport>) | undefined,
  over: Partial<DailyPorts> = {},
): Probe {
  const log = fakeLog();
  const held: string[] = [];
  const changed: string[] = [];
  const ports: DailyPorts = {
    log,
    checks,
    login: () => 'octo',
    holdCredentials: (evidence) => {
      held.push(evidence);
      return done(undefined);
    },
    harnessChanged: (harness) => {
      changed.push(harness);
      return done(undefined);
    },
    ...over,
  };
  return { ports, log, held, changed };
}

const eventsOf = (probe: Probe): readonly string[] => probe.log.events.map((each) => each.event);

async function saidWith(removed: number, unremoved = 0): Promise<string> {
  const telemetryFiles = {
    folder: '/t',
    files: 69,
    bytes: 5_242_880,
    oldest: '2026-12-14',
    names: ['a'],
    removed,
    unremoved,
    unread: 0,
  };
  const probe = probeOf(() => done(reportOf({ telemetryFiles })));
  await run(dailyChecksStepOf(probe.ports, { versions: undefined })());
  expect(probe.log.events).toStrictEqual([
    { event: 'telemetry-files-old', detail: telemetryFiles },
  ]);
  expect(probe.log.said).toHaveLength(1);
  return probe.log.said.join('');
}

describe('daily checks: unit tests generated from this BDD description: Given the daily report of the start checks (price age, harness versions, telemetry and login), When the housekeeping asks for it once a day, Then an old price table, a down telemetry, a changed harness version and a changed login are logged and acted on without any exit, a report with no change logs nothing, a missing or failing check is told in one line and the loop goes on, and the step runs once a day', () => {
  it('[ADDC-01] a price table older than the limit logs price-old with its age (valid)', async () => {
    const probe = probeOf(() => done(reportOf({ priceAgeDays: PRICE_OLD_DAYS + 1 })));
    await run(dailyChecksStepOf(probe.ports, { versions: undefined })());
    expect(probe.log.events).toStrictEqual([
      { event: 'price-old', detail: { ageDays: PRICE_OLD_DAYS + 1 } },
    ]);
  });

  it('[ADDC-02] a down telemetry logs telemetry-down (valid)', async () => {
    const probe = probeOf(() => done(reportOf({ telemetry: 'down' })));
    await run(dailyChecksStepOf(probe.ports, { versions: undefined })());
    expect(eventsOf(probe)).toStrictEqual(['telemetry-down']);
  });

  it('[ADDC-03] a harness version that changed since the first call logs harness-changed once and asks for the due parks (valid)', async () => {
    let version = '1.0.0';
    const probe = probeOf(() => done(reportOf({ harnessVersions: { grok: version } })));
    const memory: DailyMemory = { versions: undefined };
    const step = dailyChecksStepOf(probe.ports, memory);
    await run(step());
    expect(probe.log.events).toStrictEqual([]);
    version = '1.1.0';
    await run(step());
    await run(step());
    expect(probe.log.events).toStrictEqual([
      { event: 'harness-changed', detail: { harness: 'grok', from: '1.0.0', to: '1.1.0' } },
    ]);
    expect(probe.changed).toStrictEqual(['grok']);
  });

  it('[ADDC-04] a login that differs from the login of the state starts the credentials hold with the evidence login changed (valid)', async () => {
    const probe = probeOf(() => done(reportOf({ login: 'someone-else' })));
    await run(dailyChecksStepOf(probe.ports, { versions: undefined })());
    expect(probe.held).toStrictEqual(['login changed']);
    expect(eventsOf(probe)).toStrictEqual(['login-changed']);
  });

  it('[ADDC-05] a report with no change logs nothing and holds nothing (invalid)', async () => {
    const probe = probeOf(() => done(reportOf({ priceAgeDays: PRICE_OLD_DAYS })));
    const step = dailyChecksStepOf(probe.ports, { versions: undefined });
    await run(step());
    await run(step());
    expect(probe.log.events).toStrictEqual([]);
    expect(probe.held).toStrictEqual([]);
    expect(probe.changed).toStrictEqual([]);
  });

  it('[ADDC-06] no daily check function does nothing (exceptional)', async () => {
    const probe = probeOf(undefined);
    const result = await run(dailyChecksStepOf(probe.ports, { versions: undefined })());
    expect(result.kind).toBe('ok');
    expect(probe.log.events).toStrictEqual([]);
  });

  it('[ADDC-07] a check that fails or throws logs daily-check-failed and the step ends (exceptional)', async () => {
    const throwing = probeOf(() => op('boom')(async () => Promise.reject(new Error('gh is down'))));
    const first = await run(dailyChecksStepOf(throwing.ports, { versions: undefined })());
    expect(first.kind).toBe('ok');
    expect(throwing.log.events).toStrictEqual([
      { event: 'daily-check-failed', detail: { problem: 'Error: gh is down' } },
    ]);
    const holdFails = probeOf(() => done(reportOf({ login: 'other' })), {
      holdCredentials: () => op('hold')(async () => Promise.reject(new Error('unwritable'))),
    });
    const second = await run(dailyChecksStepOf(holdFails.ports, { versions: undefined })());
    expect(second.kind).toBe('ok');
    expect(eventsOf(holdFails)).toStrictEqual(['login-changed', 'daily-check-failed']);
  });

  it('[ADDC-08] a login that cannot be read does nothing, and the first call only keeps the versions (valid)', async () => {
    const probe = probeOf(() => done(reportOf({ login: undefined })));
    const memory: DailyMemory = { versions: undefined };
    await run(dailyChecksStepOf(probe.ports, memory)());
    expect(probe.held).toStrictEqual([]);
    expect(memory.versions).toStrictEqual({ grok: '1.0.0', codex: '2.0.0' });
  });

  it('[ADDC-09] the housekeeping asks the daily step at the first pass and then once a day (valid)', async () => {
    let asked = 0;
    const log = fakeLog();
    const step = housekeepingStepOf(
      {
        log,
        now: () => 0,
        runFolders: () => done(0),
        cleanup: () => done(NO_CLEANUP),
        branches: () => done({ all: 0, merged: 0 }),
        freeBytes: () => done<number | undefined>(undefined),
        minFreeGb: 20,
        holdDiskLow: () => done(undefined),
        daily: () => {
          asked += 1;
          return done(undefined);
        },
      },
      { fullAt: undefined },
    );
    await run(step({ now: 10 * MINUTE }));
    await run(step({ now: 20 * MINUTE }));
    await run(step({ now: DAY + 9 * MINUTE }));
    await run(step({ now: DAY + 10 * MINUTE }));
    expect(asked).toBe(2);
    expect(dailyDue(undefined, 0)).toBe(true);
    expect(dailyDue(0, DAY - 1)).toBe(false);
  });

  it('[ADDC-10] a changed harness makes only the start-screen parks of its slots due now, and the credentials hold is not started twice (valid)', async () => {
    const files = fakeFiles();
    const key = (slot: string) => ({
      scope: `slot:${slot}` as const,
      cause: 'start-screen' as const,
      evidence: 'x',
      now: 0,
      policy: { baseMs: 900_000, maxMs: 900_000 },
    });
    let holds = startedHold([], { ...key('mbp-worker-3'), cause: 'model-failures' });
    for (const slot of ['mbp-worker-1', 'mbp-worker-2']) holds = startedHold(holds, key(slot));
    const state = sampleState({
      holds,
      slots: [
        sampleSlot({ slot: 'mbp-worker-1', harness: 'grok' }),
        sampleSlot({ slot: 'mbp-worker-2', harness: 'codex' }),
        sampleSlot({ slot: 'mbp-worker-3', harness: 'grok' }),
      ],
    });
    const cell = stateCell(files.state, state);
    const log = fakeLog();
    await run(parksDueNow({ cell, now: () => 5 * DAY }, 'grok'));
    const next = holdsOf(cell.get()).map((record) => [record.scope, record.nextProbeAt]);
    const due = new Date(5 * DAY).toISOString();
    expect(next.filter(([, at]) => at === due).map(([scope]) => scope)).toStrictEqual([
      'slot:mbp-worker-1',
    ]);
    const holdInput = { cell, breakers: DEFAULT_TUNING.breakers, now: () => 5 * DAY, log };
    await run(runnerHoldOf(holdInput, 'credentials', 'login changed'));
    await run(runnerHoldOf(holdInput, 'credentials', 'login changed again'));
    expect(holdsOf(cell.get()).filter((record) => record.cause === 'credentials')).toHaveLength(1);
  });

  it('[ADDC-11] a harness with no slot, and a state with no start-screen park, leave every hold as it is (invalid, exceptional)', async () => {
    const files = fakeFiles();
    const key = {
      scope: 'slot:mbp-worker-1' as const,
      cause: 'start-screen' as const,
      evidence: 'x',
      now: 0,
      policy: { baseMs: 900_000, maxMs: 900_000 },
    };
    const state = sampleState({
      holds: startedHold([], key),
      slots: [sampleSlot({ slot: 'mbp-worker-1', harness: 'grok' })],
    });
    const cell = stateCell(files.state, state);
    const before = holdsOf(cell.get());
    await run(parksDueNow({ cell, now: () => 5 * DAY }, 'nobody'));
    expect(holdsOf(cell.get())).toStrictEqual(before);
    const empty = stateCell(files.state, sampleState({ holds: [], slots: [] }));
    await run(parksDueNow({ cell: empty, now: () => 5 * DAY }, 'grok'));
    expect(holdsOf(empty.get())).toStrictEqual([]);
  });

  it('[ADDC-5282-1] old telemetry files give one event and one line, with the hint only when none was removed (valid)', async () => {
    const kept = await saidWith(0);
    expect(kept).toContain('69 old telemetry files (5 MB, the oldest of 2026-12-14) are in /t.');
    expect(kept).toContain('otel.removeFilesAfterDays');
    const gone = await saidWith(3);
    expect(gone).toContain('The runner removed 3 of them.');
    expect(gone).not.toContain('otel.removeFilesAfterDays');
  });

  it('[ADDC-5282-2] a folder that cannot be read gives its own event, and the login check still runs (exceptional)', async () => {
    const telemetryFiles = { folder: '/t', problem: 'no' };
    const probe = probeOf(() => done(reportOf({ telemetryFiles, login: 'other' })));
    await run(dailyChecksStepOf(probe.ports, { versions: undefined })());
    expect(eventsOf(probe)).toStrictEqual(['telemetry-files-unread', 'login-changed']);
    expect(probe.log.said).toStrictEqual([]);
  });

  it('[ADDC-5282-3] a removal that failed is said with its count, with no hint to set the key (exceptional)', async () => {
    const rows = [
      { removed: 0, unremoved: 3, has: ['The runner could not remove 3 of them.'] },
      {
        removed: 2,
        unremoved: 1,
        has: ['The runner removed 2 of them.', 'The runner could not remove 1 of them.'],
      },
    ];
    for (const { removed, unremoved, has } of rows) {
      const line = await saidWith(removed, unremoved);
      for (const part of has) expect(line).toContain(part);
      expect(line).not.toContain('No file was removed');
      expect(line).not.toContain('otel.removeFilesAfterDays');
    }
  });
});
