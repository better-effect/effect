import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_TUNING,
  holdLifted,
  isoOf,
  probeStarted,
  startedHold,
} from '@better-effect/zf-model';
import type { Counters, DirectorState } from '@better-effect/zf-model';
import { SAMPLE_TIME, sampleLimits, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { breakerHolds, countersCleared } from '../src/breakers.ts';

const NOW = SAMPLE_TIME;
const MINUTE = 60_000;
const BREAKERS = DEFAULT_TUNING.breakers;

function holdsFor(counters: Partial<Counters>, now: number = NOW) {
  const state: DirectorState = sampleState({
    slots: [1, 2, 3, 4].map((index) =>
      sampleSlot({ slot: `w${String(index)}`, agentId: `octo/mbp/w${String(index)}` }),
    ),
    counters: { runs: 0, prsOpened: 0, failedAt: [], ...counters },
  });
  return breakerHolds({ state, now, limits: sampleLimits(), breakers: BREAKERS });
}

function ago(minutes: number): string {
  return isoOf(NOW - minutes * MINUTE);
}

function ends(
  causes: readonly string[],
): readonly { readonly at: string; readonly cause: string }[] {
  return causes.map((cause, at) => ({ at: ago(at + 1), cause }));
}

describe('breakers: unit tests generated from this BDD description: Given the counters of the state, the limits and the breaker config, When breakerHolds lists the holds to start, Then six model failures in the window give failed-runs, six environment ends give the hold of their most frequent cause, two gate faults of different items give gate-tools, a count below its limit gives nothing, and the counters of a started hold are cleared', () => {
  it('[ADBX-01] six model failures in 30 minutes give one failed-runs start with its evidence (valid)', () => {
    const starts = holdsFor({ failedAt: [1, 2, 3, 4, 5, 6].map(ago) });
    expect(starts).toStrictEqual([
      {
        scope: 'runner',
        cause: 'failed-runs',
        evidence: '6 model failures in 30 minutes',
      },
    ]);
  });

  it('[ADBX-02] six environment ends with four outage give tracker-down and name the top causes (valid)', () => {
    const starts = holdsFor({
      environmentEnds: ends(['outage', 'outage', 'outage', 'outage', 'died', 'session-lost']),
    });
    expect(starts).toStrictEqual([
      {
        scope: 'runner',
        cause: 'tracker-down',
        evidence: '6 environment ends in 30 minutes: outage x4, died x1, session-lost x1',
        clears: 'environmentEnds',
      },
    ]);
  });

  it('[ADBX-03] two gate faults of issues 7 and 9 give gate-tools (valid)', () => {
    const starts = holdsFor({ gateFaultsInRow: 2, gateFaultIssue: 9 });
    expect(starts.map((start) => [start.scope, start.cause, start.clears])).toStrictEqual([
      ['runner', 'gate-tools', 'gateFaults'],
    ]);
  });

  it('[ADBX-04] one gate fault, or two faults of one item, give nothing (invalid)', () => {
    expect(holdsFor({ gateFaultsInRow: 1, gateFaultIssue: 7 })).toStrictEqual([]);
    expect(holdsFor({})).toStrictEqual([]);
  });

  it('[ADBW-01] with the scale key off, six environment ends trip the hold with 21 workers, and with it on they need 36 (valid, invalid)', () => {
    const slots = Array.from({ length: 21 }, (_, index) =>
      sampleSlot({ slot: `w${String(index + 1)}`, agentId: `octo/mbp/w${String(index + 1)}` }),
    );
    const run = (count: number, scale: boolean) =>
      breakerHolds({
        state: sampleState({
          slots,
          counters: {
            runs: 0,
            prsOpened: 0,
            failedAt: [],
            environmentEnds: Array.from({ length: count }, () => ({ at: ago(1), cause: 'outage' })),
          },
        }),
        now: NOW,
        limits: sampleLimits(),
        breakers: {
          ...BREAKERS,
          environmentFailures: { ...BREAKERS.environmentFailures, scaleWithWorkers: scale },
        },
      }).map((start) => start.cause);
    expect(run(6, false)).toStrictEqual(['tracker-down']);
    expect(run(6, true)).toStrictEqual([]);
    expect(run(35, true)).toStrictEqual([]);
    expect(run(36, true)).toStrictEqual(['tracker-down']);
  });

  it('[ADBX-05] five model failures and five environment ends give nothing (invalid)', () => {
    const starts = holdsFor({
      failedAt: [1, 2, 3, 4, 5].map(ago),
      environmentEnds: ends(['outage', 'outage', 'outage', 'outage', 'outage']),
    });
    expect(starts).toStrictEqual([]);
  });

  it('[ADBX-06] failures older than the window and stamps that are no date do not count (invalid)', () => {
    const starts = holdsFor({
      failedAt: [31, 32, 33, 34, 35].map(ago).concat(['yesterday']),
      environmentEnds: [
        ...ends(['outage', 'outage', 'outage', 'outage', 'outage']),
        { at: 'no date', cause: 'outage' },
      ],
    });
    expect(starts).toStrictEqual([]);
  });

  it('[ADBX-07] stamps in the future count as now after a clock jump back (exceptional)', () => {
    const future = isoOf(NOW + 5 * 60 * MINUTE);
    const starts = holdsFor({ failedAt: Array.from({ length: 6 }, () => future) });
    expect(starts.map((start) => start.cause)).toStrictEqual(['failed-runs']);
  });

  it('[ADBX-08] a probing hold of the same key gets attempt 2 when its breaker starts again, and a waiting hold keeps its times (exceptional)', () => {
    const [start] = holdsFor({ failedAt: [1, 2, 3, 4, 5, 6].map(ago) });
    const policy = { baseMs: 60_000, maxMs: 1_800_000 };
    const key = { scope: 'runner' as const, cause: 'failed-runs' as const };
    const first = startedHold([], { ...key, evidence: start?.evidence ?? '', now: NOW, policy });
    const again = startedHold(first, { ...key, evidence: 'later', now: NOW + 1, policy });
    expect(again[0]).toMatchObject({ attempt: 1, evidence: 'later' });
    expect(again[0]?.nextProbeAt).toBe(first[0]?.nextProbeAt);
    const probing = startedHold(probeStarted(first, key), {
      ...key,
      evidence: 'again',
      now: NOW + 2,
      policy,
    });
    expect(probing[0]).toMatchObject({ attempt: 2, probing: false });
    expect(holdLifted(probing, key)).toStrictEqual([]);
  });

  it('[ADBX-09] the counters of a started hold are cleared and the others stay (valid)', () => {
    const counters: Counters = {
      runs: 3,
      prsOpened: 1,
      failedAt: [ago(1)],
      gateFaultsInRow: 2,
      gateFaultIssue: 9,
      environmentEnds: ends(['outage']),
    };
    const starts = [
      { scope: 'runner', cause: 'gate-tools', evidence: 'x', clears: 'gateFaults' },
    ] as const;
    expect(countersCleared(counters, starts)).toStrictEqual({
      ...counters,
      gateFaultsInRow: 0,
    });
    const failed = [
      { scope: 'runner', cause: 'failed-runs', evidence: 'x', clears: 'failedAt' },
    ] as const;
    expect(countersCleared(counters, failed)).toStrictEqual({ ...counters, failedAt: [] });
    const environment = [
      { scope: 'runner', cause: 'tracker-down', evidence: 'x', clears: 'environmentEnds' },
    ] as const;
    expect(countersCleared(counters, environment)).toStrictEqual({
      ...counters,
      environmentEnds: [],
    });
  });

  it('[ADBX-10] a state with no optional counter fields gets none from a clear (exceptional)', () => {
    const plain: Counters = { runs: 0, prsOpened: 0, failedAt: [ago(1)] };
    const starts = [
      { scope: 'runner', cause: 'failed-runs', evidence: 'x', clears: 'failedAt' },
    ] as const;
    expect(countersCleared(plain, starts)).toStrictEqual({ runs: 0, prsOpened: 0, failedAt: [] });
    expect(countersCleared(plain, [])).toStrictEqual(plain);
  });

  const byCause = (list: readonly { readonly cause: string; readonly issue: number }[]) =>
    breakerHolds({
      state: sampleState({
        slots: [sampleSlot()],
        counters: {
          runs: 0,
          prsOpened: 0,
          failedAt: [],
          environmentEnds: list.map((end, index) => ({ at: ago(list.length - index), ...end })),
        },
      }),
      now: NOW,
      limits: sampleLimits(),
      breakers: {
        ...BREAKERS,
        environmentFailures: { ...BREAKERS.environmentFailures, count: 0 },
      },
    }).map((start) => start.cause);

  it('[ADBX-20] with a count of 0 one environment cause on two items starts the hold of that cause (valid)', () => {
    expect(
      byCause([
        { cause: 'outage', issue: 7 },
        { cause: 'outage', issue: 9 },
      ]),
    ).toStrictEqual(['tracker-down']);
  });

  it('[ADBX-21] with a count of 0 one item that fails again and again, or two items with two causes, start no hold (invalid, exceptional)', () => {
    expect(byCause([])).toStrictEqual([]);
    expect(byCause(Array.from({ length: 9 }, () => ({ cause: 'outage', issue: 7 })))).toStrictEqual(
      [],
    );
    expect(
      byCause([
        { cause: 'outage', issue: 7 },
        { cause: 'died', issue: 9 },
      ]),
    ).toStrictEqual([]);
  });

  it('[ADBX-22] with a count of 0 two items whose models wrote two different environment texts start no hold, and a cleared conflict with main never starts one (invalid)', () => {
    expect(
      byCause([
        { cause: 'environment: the intake accepts no sha', issue: 7 },
        { cause: 'environment: the plan-base gate checks a newer main', issue: 9 },
      ]),
    ).toStrictEqual([]);
    const cleared = 'environment: the conflict with main is cleared, the next run merges main';
    expect(
      byCause([
        { cause: cleared, issue: 7 },
        { cause: cleared, issue: 9 },
      ]),
    ).toStrictEqual([]);
  });

  it('[ADBX-23] with a count of 0 the same environment text, or two faults of the host, on two items start the hold, also with another end between (valid, exceptional)', () => {
    const down = 'environment: the network is down';
    expect(
      byCause([
        { cause: down, issue: 7 },
        { cause: down, issue: 9 },
      ]),
    ).toStrictEqual(['environment']);
    expect(
      byCause([
        { cause: 'infra-fault: git status: EAGAIN', issue: 7 },
        { cause: 'environment: x', issue: 8 },
        { cause: 'infra-fault: git add: ENOMEM', issue: 9 },
      ]),
    ).toStrictEqual(['environment']);
  });
});
