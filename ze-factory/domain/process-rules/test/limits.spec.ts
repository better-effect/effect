import { describe, expect, it } from '@rstest/core';
import {
  CAP_DRAIN_MS,
  HEAL_EVERY_MS,
  ITEM_COOLDOWN_MS,
  ITEM_FAILURE_WINDOW_MS,
  NO_LIMIT,
  PICK_WAIT_MS,
  POLISH_EVERY_MS,
} from '@better-effect/zf-model';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_RETRY,
  flowLimitOf,
  intakeOf,
  intervalOf,
  limitCountOf,
  limitOf,
  limitsOf,
  retryBudgets,
  TIME_KEYS,
} from '../src/limits.ts';

const LEASE_LINE = '- `lease`: A claim lease is 30 minutes. It starts again at each beat.';
const BEAT_LINE = '- `beat`: Beat at least every 5 minutes.';
const WATCH_LINE =
  '- `watch`: The watch runs every 15 minutes. The sweep note must be younger than 20 minutes. The watch note must be younger than 45 minutes.';
const WIP_LINES = [
  '- `wip-plan`: 15. The WIP limit of plan review.',
  '- `wip-code`: 10. The WIP limit of red review, green, code review and merge together.',
].join('\n');
const RETRY_LINE =
  '- `retry`: The total attempts of one operation on one item, across all runs, the first attempt included: outage 4, rate-limited 4, ambiguous-write 3, stale 3, credentials-lost 1, unrecognized 2, ownership-lost 1, permission-denied 1, invalid-transition 1. A count of 1 is no retry.';
const REAL_TEXT = [LEASE_LINE, BEAT_LINE, WATCH_LINE, WIP_LINES, RETRY_LINE].join('\n');

describe('limits: unit tests generated from this BDD description: Given the text of the limits file, When a key is read, Then it gives milliseconds or a count, a bad value is invalid with its line, a missing time takes its default and is named, and a missing count is no limit', () => {
  it('[ADLI-01] the lease of 30 minutes is 1800000 milliseconds, and the first number of a line wins', () => {
    expect(limitOf(REAL_TEXT, 'lease')).toStrictEqual({ kind: 'valid', value: 1_800_000 });
    expect(limitOf(REAL_TEXT, 'beat')).toStrictEqual({ kind: 'valid', value: 300_000 });
    expect(limitOf(REAL_TEXT, 'watch')).toStrictEqual({ kind: 'valid', value: 900_000 });
    expect(limitOf('- `heal`: The heal runs every 2 hours.', 'heal')).toStrictEqual({
      kind: 'valid',
      value: 7_200_000,
    });
  });

  it('[ADLI-02] the retry budget reads each class and takes the default for a class it does not name', () => {
    const budgets = retryBudgets(REAL_TEXT);
    expect(budgets.outage).toBe(4);
    expect(budgets['credentials-lost']).toBe(1);
    expect(budgets['permission-denied']).toBe(1);
    expect(retryBudgets('')).toStrictEqual(DEFAULT_RETRY);
  });

  it('[ADLI-03] the WIP limits are counts', () => {
    expect(limitOf(REAL_TEXT, 'wip-plan')).toStrictEqual({ kind: 'valid', value: 15 });
    expect(limitOf(REAL_TEXT, 'wip-code')).toStrictEqual({ kind: 'valid', value: 10 });
    const { limits } = limitsOf(REAL_TEXT);
    expect([limits.wipPlan, limits.wipCode]).toStrictEqual([15, 10]);
  });

  it('[ADLI-04] a WIP count that is not a whole number is invalid and names its line', () => {
    const line = '- `wip-plan`: -1. The WIP limit of plan review.';
    expect(limitOf(line, 'wip-plan')).toStrictEqual({ kind: 'invalid', line });
    expect(limitOf('- `lease`: no number here.', 'lease')).toStrictEqual({
      kind: 'invalid',
      line: '- `lease`: no number here.',
    });
    expect(limitsOf(line).limits.wipPlan).toBeUndefined();
  });

  it('[ADLI-05] a missing heal takes its default and is named', () => {
    const { limits, missing } = limitsOf(REAL_TEXT);
    expect(limits.lease).toBe(1_800_000);
    expect(limits.heal).toBe(HEAL_EVERY_MS);
    expect(limits.polish).toBe(POLISH_EVERY_MS);
    expect(limits.itemCooldown).toBe(ITEM_COOLDOWN_MS);
    expect(limits.pickWait).toBe(PICK_WAIT_MS);
    expect(missing).toContain('heal');
    expect(missing).not.toContain('lease');
  });

  it('[ADLI-05B] a limits text without item-failure-window and cap-drain gives their defaults; only cap-drain is named as missing, because a file with no item-failure-window has no such limit (invalid)', () => {
    const { limits, missing } = limitsOf(REAL_TEXT);
    expect(limits.itemFailureWindow).toBe(ITEM_FAILURE_WINDOW_MS);
    expect(limits.capDrain).toBe(CAP_DRAIN_MS);
    expect(ITEM_FAILURE_WINDOW_MS).toBe(86_400_000);
    expect(CAP_DRAIN_MS).toBe(3_600_000);
    expect(missing).not.toContain('item-failure-window');
    expect(limits.itemFailureSkip).toBe(false);
    expect(missing).toContain('cap-drain');
  });

  it('[ADLI-05C] item-failure-window and cap-drain read the first duration of their line, and a line with no duration is named as missing with its default (valid, exceptional)', () => {
    const text = [
      REAL_TEXT,
      '- `item-failure-window`: An item with 2 failed runs within 12 hours is not claimed again.',
      '- `cap-drain`: The drain after a cap waits at most 45 minutes.',
    ].join('\n');
    const read = limitsOf(text);
    expect(read.limits.itemFailureWindow).toBe(43_200_000);
    expect(read.limits.capDrain).toBe(2_700_000);
    expect(read.missing).not.toContain('item-failure-window');
    expect(read.missing).not.toContain('cap-drain');
    const bad = limitsOf(`${REAL_TEXT}\n- \`cap-drain\`: no time here.`);
    expect(bad.limits.capDrain).toBe(CAP_DRAIN_MS);
    expect(bad.missing).toContain('cap-drain');
  });

  it('[ADLI-06] empty text gives every default time, names every time key but the failure window, and names no count', () => {
    const { limits, missing } = limitsOf('');
    expect(missing).toStrictEqual([
      ...TIME_KEYS.map((entry) => entry.key).filter((key) => key !== 'item-failure-window'),
      'prepare-step',
    ]);
    expect(limits.retry).toStrictEqual(DEFAULT_RETRY);
    expect(limits.wipPlan).toBe(NO_LIMIT);
    expect(limitOf('', 'lease')).toStrictEqual({ kind: 'invalid', line: undefined });
  });
});

function realLine(key: string): string | undefined {
  return REAL_FILE.split('\n').find((entry) => entry.startsWith(`- \`${key}\`:`));
}

function orNone<T>(key: string, value: T, none: T): T {
  return realLine(key) === undefined ? none : value;
}

const OPEN_INTAKE = { limit: NO_LIMIT, perPlanner: NO_LIMIT, perPass: NO_LIMIT };
const REAL_FILE = readFileSync(
  path.join(import.meta.dirname, '../../../../ai-sdlc/common-knowledge/limits.md'),
  'utf8',
);

describe('limits of the fix program: unit tests generated from this BDD description: Given the real limits file and a text that lacks a line, When the parser reads provider-wait, merged-open-grace, review-rounds, paused-rounds and item-escalation, Then each key gives the number that its owner reads, a missing key takes its default and is named, and a bad line is invalid', () => {
  it('[ADLI-20] the real limits file gives provider-wait 120 minutes as 7200000 ms and reports it as not missing (valid)', () => {
    const { limits, missing } = limitsOf(REAL_FILE);
    expect(limits.providerWait).toBe(7_200_000);
    expect(missing).not.toContain('provider-wait');
    expect(missing).toStrictEqual([]);
  });

  it('[ADLI-21] a limits text with no provider-wait line uses 120 minutes and names the key as missing (invalid)', () => {
    const { limits, missing } = limitsOf(REAL_TEXT);
    expect(limits.providerWait).toBe(7_200_000);
    expect(missing).toContain('provider-wait');
  });

  it('[ADLI-22] the real file gives review-rounds 5, paused-rounds 3 or no limit when the line is gone, and merged-open-grace with limitOf as 600000 ms (valid)', () => {
    expect(limitCountOf(REAL_FILE, 'review-rounds')).toStrictEqual({ kind: 'valid', value: 5 });
    expect(flowLimitOf(REAL_FILE, 'paused-rounds')).toStrictEqual({
      kind: 'valid',
      value: orNone('paused-rounds', 3, NO_LIMIT),
    });
    expect(limitOf(REAL_FILE, 'merged-open-grace')).toStrictEqual({
      kind: 'valid',
      value: 600_000,
    });
  });

  it('[ADLI-23] limitCountOf gives invalid for a missing key and for a line that starts with words (invalid)', () => {
    expect(limitCountOf(REAL_TEXT, 'review-rounds')).toStrictEqual({
      kind: 'invalid',
      line: undefined,
    });
    const line = '- `review-rounds`: Six. Too many.';
    expect(limitCountOf(line, 'review-rounds')).toStrictEqual({ kind: 'invalid', line });
  });

  it('[ADLI-24] the real item-escalation line holds 3 failed and 7 days, the numbers that the escalation rule reads, or the file has no such line (exceptional)', () => {
    const line = realLine('item-escalation') ?? '';
    const wanted = orNone<string | undefined>('item-escalation', '3', undefined);
    expect(/(\d+) failed/u.exec(line)?.[1]).toBe(wanted);
    expect(/(\d+) days/u.exec(line)?.[1]).toBe(wanted === undefined ? undefined : '7');
  });

  it('[ADLI-25] the limits carry the failed-runs, failed-passes, input-rounds, gate-rounds and prepare-step values of today: a bad line gives the defaults 5 and 3, and an empty text gives no limit on a count (valid, exceptional)', () => {
    const expected = {
      failedRuns: { slotInRow: 3, runnerCount: 6, runnerWindowMs: 1_800_000 },
      failedPasses: 3,
      inputRounds: 5,
      gateRounds: 3,
      prepareStepMs: {
        install: 1_200_000,
        'build-lint': 1_800_000,
        'sync-website': 600_000,
        hooks: 300_000,
      },
      prepareAttempts: 3,
    };
    const cases: readonly (readonly [string, typeof expected])[] = [
      [
        '- `failed-runs`: nonsense\n- `failed-passes`: many. x\n- `input-rounds`: many. x\n- `gate-rounds`: many. x',
        expected,
      ],
      [
        '',
        {
          ...expected,
          failedRuns: { slotInRow: NO_LIMIT, runnerCount: NO_LIMIT, runnerWindowMs: 1_800_000 },
          failedPasses: NO_LIMIT,
          inputRounds: NO_LIMIT,
          gateRounds: NO_LIMIT,
        },
      ],
    ];
    for (const [text, wanted] of cases) {
      const { limits } = limitsOf(text);
      expect({
        failedRuns: limits.failedRuns,
        failedPasses: limits.failedPasses,
        inputRounds: limits.inputRounds,
        gateRounds: limits.gateRounds,
        prepareStepMs: limits.prepareStepMs,
        prepareAttempts: limits.prepareAttempts,
      }).toStrictEqual(wanted);
    }
  });

  it('[ADLI-26] the real limits file gives failed-runs 3 in a row and 6 in 30 minutes, failed-passes 3, input-rounds 12 and gate-rounds 6, or no limit for a line that is gone (valid)', () => {
    const { limits, missing } = limitsOf(REAL_FILE);
    expect(limits.failedRuns).toStrictEqual({
      slotInRow: orNone('failed-runs', 3, NO_LIMIT),
      runnerCount: orNone('failed-runs', 6, NO_LIMIT),
      runnerWindowMs: 1_800_000,
    });
    expect([limits.failedPasses, limits.inputRounds, limits.gateRounds]).toStrictEqual([
      orNone('failed-passes', 3, NO_LIMIT),
      orNone('input-rounds', 12, NO_LIMIT),
      orNone('gate-rounds', 6, NO_LIMIT),
    ]);
    expect(missing).toStrictEqual([]);
  });

  it('[ADLI-27] a changed failed-runs line gives its own numbers to the slot and to the runner (valid)', () => {
    const text =
      '- `failed-runs`: 4 failed runs in a row stop a slot. 9 failed runs in 45 minutes, over all slots of a runner, stop the runner.';
    expect(limitsOf(text).limits.failedRuns).toStrictEqual({
      slotInRow: 4,
      runnerCount: 9,
      runnerWindowMs: 2_700_000,
    });
  });

  it('[ADLI-28] a failed-runs line with only one of the two rules keeps the defaults and names the key (invalid)', () => {
    const { limits, missing } = limitsOf('- `failed-runs`: 4 failed runs in a row stop a slot.');
    expect(limits.failedRuns).toStrictEqual({
      slotInRow: 3,
      runnerCount: 6,
      runnerWindowMs: 1_800_000,
    });
    expect(missing).toContain('failed-runs');
  });

  it('[ADLI-29] failed-passes, input-rounds and gate-rounds read the count at the start of their line (valid)', () => {
    const { limits, missing } = limitsOf(
      [
        '- `failed-passes`: 5. A job slot rests.',
        '- `input-rounds`: 7. At most this many rounds.',
        '- `gate-rounds`: 4. At most this many follow-ups.',
      ].join('\n'),
    );
    expect([limits.failedPasses, limits.inputRounds, limits.gateRounds]).toStrictEqual([5, 7, 4]);
    expect(missing).not.toContain('failed-passes');
    expect(missing).not.toContain('input-rounds');
    expect(missing).not.toContain('gate-rounds');
  });

  it('[ADLI-30] a count line with no number or with a zero keeps the default and names the key (invalid)', () => {
    const { limits, missing } = limitsOf(
      [
        '- `failed-passes`: many. A job slot rests.',
        '- `input-rounds`: 0. At most this many rounds.',
        '- `gate-rounds`: -2. At most this many follow-ups.',
      ].join('\n'),
    );
    expect([limits.failedPasses, limits.inputRounds, limits.gateRounds]).toStrictEqual([3, 5, 3]);
    expect(missing).toStrictEqual(
      expect.arrayContaining(['failed-passes', 'input-rounds', 'gate-rounds']),
    );
  });

  it('[ADLI-31] the prepare-step line gives each step time and the number of attempts (valid)', () => {
    const text =
      '- `prepare-step`: One attempt of a prepare step ends after its time: install 25 minutes, build-lint 35 minutes, sync-website 12 minutes, hooks 6 minutes. A step has at most 4 attempts.';
    const { limits, missing } = limitsOf(text);
    expect(limits.prepareStepMs).toStrictEqual({
      install: 1_500_000,
      'build-lint': 2_100_000,
      'sync-website': 720_000,
      hooks: 360_000,
    });
    expect(limits.prepareAttempts).toBe(4);
    expect(missing).not.toContain('prepare-step');
  });

  it('[ADLI-32] a prepare-step line that lacks one step or the attempts keeps every default and names the key (invalid)', () => {
    const noHooks =
      '- `prepare-step`: install 25 minutes, build-lint 35 minutes, sync-website 12 minutes. A step has at most 4 attempts.';
    const noAttempts =
      '- `prepare-step`: install 25 minutes, build-lint 35 minutes, sync-website 12 minutes, hooks 6 minutes.';
    for (const text of [noHooks, noAttempts]) {
      const { limits, missing } = limitsOf(text);
      expect(limits.prepareStepMs['install']).toBe(1_200_000);
      expect(limits.prepareAttempts).toBe(3);
      expect(missing).toContain('prepare-step');
    }
  });

  it('[ADLI-33] a duration in days or in seconds parses: 3 days and 90 seconds (valid)', () => {
    expect(limitOf('- `cap-drain`: The drain waits 3 days.', 'cap-drain')).toStrictEqual({
      kind: 'valid',
      value: 259_200_000,
    });
    expect(limitOf('- `breaker`: It cools down for 90 seconds.', 'breaker')).toStrictEqual({
      kind: 'valid',
      value: 90_000,
    });
    expect(limitOf('- `lease`: A lease is 1 day.', 'lease')).toStrictEqual({
      kind: 'valid',
      value: 86_400_000,
    });
  });

  it('[ADLI-34] a duration of zero is invalid and names its line (invalid)', () => {
    const line = '- `lease`: A claim lease is 0 minutes.';
    expect(limitOf(line, 'lease')).toStrictEqual({ kind: 'invalid', line });
    expect(limitsOf(line).missing).toContain('lease');
    expect(limitsOf(line).limits.lease).toBe(1_800_000);
  });

  it('[ADLI-35] the real limits file gives hung-tool 40 minutes and pick-wait 2 minutes (valid)', () => {
    const { limits } = limitsOf(REAL_FILE);
    expect(limits.hungTool).toBe(2_400_000);
    expect(limits.pickWait).toBe(120_000);
    expect(PICK_WAIT_MS).toBe(120_000);
  });

  it('[ADLI-36] the real prepare-step line gives the four times and 3 attempts (valid)', () => {
    const { limits } = limitsOf(REAL_FILE);
    expect(limits.prepareStepMs).toStrictEqual({
      install: 1_200_000,
      'build-lint': 1_800_000,
      'sync-website': 600_000,
      hooks: 300_000,
    });
    expect(limits.prepareAttempts).toBe(3);
  });

  it('[ADLI-37] a text that has none of the count keys names only the prepare step after the times (exceptional)', () => {
    const { missing } = limitsOf(REAL_TEXT);
    expect(missing.slice(-1)).toStrictEqual(['prepare-step']);
    for (const key of ['failed-runs', 'failed-passes', 'input-rounds', 'gate-rounds']) {
      expect(missing).not.toContain(key);
    }
  });

  it('[ADLI-38] a failed-runs line with a zero count keeps the defaults (exceptional)', () => {
    const text =
      '- `failed-runs`: 0 failed runs in a row stop a slot. 0 failed runs in 0 minutes stop the runner.';
    const { limits, missing } = limitsOf(text);
    expect(limits.failedRuns.slotInRow).toBe(3);
    expect(missing).toContain('failed-runs');
  });

  it('[ADLI-39] a failed-runs line that counts the failed runs of the model and scales with the worker slots gives the same numbers (valid, exceptional)', () => {
    const text =
      '- `failed-runs`: 3 failed run of the model in a row park a slot. 8 failed runs of the model in 20 minutes for each 4 worker slots (rounded up, and never below 3), over all slots of a runner, hold the runner.';
    const { limits, missing } = limitsOf(text);
    expect(limits.failedRuns).toStrictEqual({
      slotInRow: 3,
      runnerCount: 8,
      runnerWindowMs: 1_200_000,
    });
    expect(missing).not.toContain('failed-runs');
    const broken = limitsOf('- `failed-runs`: 3 failed runs of the crew in a row park a slot.');
    expect(broken.missing).toContain('failed-runs');
  });

  it('[ADLI-40] the real limits file gives the triage 5 minutes as 300000 ms without reserving fields for retired jobs, a text without the line takes 10 minutes and names the key as missing, and TIME_KEYS holds it (valid, exceptional)', () => {
    expect(limitOf(REAL_FILE, 'triage')).toStrictEqual({ kind: 'valid', value: 300_000 });
    const real = limitsOf(REAL_FILE);
    expect(real.limits.triage).toBe(300_000);
    expect(real.limits).not.toHaveProperty('sweep');
    expect(real.limits).not.toHaveProperty('watch');
    expect(real.missing).not.toContain('triage');
    const bare = limitsOf('');
    expect(bare.limits.triage).toBe(600_000);
    expect(bare.missing).toContain('triage');
    expect(TIME_KEYS.find((entry) => entry.key === 'triage')).toStrictEqual({
      key: 'triage',
      field: 'triage',
      fallback: 600_000,
    });
  });

  it('[ADLI-41] a triage line with 0 minutes or no number is invalid and names its line, and the line of 2 hours reads as 7200000 ms (invalid, valid)', () => {
    const zero = '- `triage`: The triage runs every 0 minutes.';
    expect(limitOf(zero, 'triage')).toStrictEqual({ kind: 'invalid', line: zero });
    const none = '- `triage`: The triage runs often.';
    expect(limitOf(none, 'triage')).toStrictEqual({ kind: 'invalid', line: none });
    expect(limitOf('- `triage`: The triage runs every 2 hours.', 'triage')).toStrictEqual({
      kind: 'valid',
      value: 7_200_000,
    });
    expect(limitsOf(none).limits.triage).toBe(600_000);
  });

  it('[ADLI-42] the intake line of the real limits file keeps its numbers and names the pass of the triage and the pass of the sweep, or the file has no such line (valid)', () => {
    expect(realLine('intake') ?? 'none').toMatch(
      /^none$|At most 60 pickable issues in plan\. At least 2 for each active planner\..* 20 new ones in one pass of the triage.*A pass of the sweep takes at most 5\./u,
    );
  });

  it('[ADLI-43] the intake line of the real limits file is readable: a limit of 60, 2 for each planner and 20 in one pass, and no line is no limit (valid)', () => {
    expect(intakeOf(REAL_FILE)).toStrictEqual(
      orNone('intake', { limit: 60, perPlanner: 2, perPass: 20 }, OPEN_INTAKE),
    );
  });

  it('[ADLI-44] an intake line with a missing part, or a word in place of a number gives undefined, no line is no limit, and a limit of 0 is valid (invalid, exceptional)', () => {
    const line = (body: string): string => `- \`intake\`: ${body}`;
    const all =
      'At most 20 pickable issues in plan. At least 2 for each active planner. At most 5 new ones in one sweep.';
    expect(intakeOf(line(all))).toStrictEqual({ limit: 20, perPlanner: 2, perPass: 5 });
    expect(intakeOf('')).toStrictEqual(OPEN_INTAKE);
    expect(intakeOf(line('At most 20 pickable issues in plan.'))).toBeUndefined();
    expect(intakeOf(line(all.replace('20 pickable', 'many pickable')))).toBeUndefined();
    expect(intakeOf(line(all.replace('At most 5 new', 'At most 0 new')))).toBeUndefined();
    expect(intakeOf(line(all.replace('At least 2', 'At least -2')))).toBeUndefined();
    expect(intakeOf(line(all.replace('At most 20', 'At most 0')))).toStrictEqual({
      limit: 0,
      perPlanner: 2,
      perPass: 5,
    });
  });

  it('[ADLI-45] the intake line is read by its key only: a line of another key that holds the same words and a second intake line after the first change nothing (exceptional)', () => {
    const other =
      '- `other`: At most 99 pickable issues in plan. At least 9 for each active planner. At most 9 new ones in one pass.';
    expect(intakeOf(other)).toStrictEqual(OPEN_INTAKE);
    expect(intakeOf(`${other}\n${REAL_FILE}`)).toStrictEqual(intakeOf(REAL_FILE));
  });

  it('[ADLI-46] the pass number is the one before the words new ones in one, the sweep sentence does not change it, a word in its place gives undefined and a large number has no ceiling (valid, invalid, exceptional)', () => {
    const line = (pass: string, limit = '60'): string =>
      `- \`intake\`: At most ${limit} pickable issues in plan. At least 2 for each active planner. The room of one pass is ${pass} new ones in one pass of the triage. A pass of the sweep takes at most 5.`;
    expect(intakeOf(line('20'))).toStrictEqual({ limit: 60, perPlanner: 2, perPass: 20 });
    expect(intakeOf(line('many'))).toBeUndefined();
    expect(intakeOf(line('0'))).toBeUndefined();
    expect(intakeOf(line('100000', '100000'))).toStrictEqual({
      limit: 100_000,
      perPlanner: 2,
      perPass: 100_000,
    });
  });

  it('[ADLI-47] a file with no line for a count has no limit, and a number, 0 too, keeps its meaning (valid)', () => {
    const text = '- `wip-code`: 0. All new work waits.';
    expect(limitOf(text, 'wip-plan')).toStrictEqual({ kind: 'valid', value: NO_LIMIT });
    expect(limitOf(text, 'wip-code')).toStrictEqual({ kind: 'valid', value: 0 });
    const { limits } = limitsOf(text);
    expect([limits.wipPlan, limits.wipCode]).toStrictEqual([NO_LIMIT, 0]);
    for (const key of ['claim-parallel', 'paused-rounds']) {
      expect(flowLimitOf(text, key)).toStrictEqual({ kind: 'valid', value: NO_LIMIT });
    }
  });

  it('[ADLI-48] a line that is there and holds a word in place of its number stays invalid, and a code quality limit with no line is invalid too (invalid)', () => {
    for (const word of ['none', 'off', '-1', '3, or 4']) {
      const line = `- \`wip-plan\`: ${word}. x`;
      expect(limitOf(line, 'wip-plan')).toStrictEqual({ kind: 'invalid', line });
      expect(limitsOf(line).limits.wipPlan).toBeUndefined();
    }
    expect(limitCountOf('', 'review-rounds')).toStrictEqual({ kind: 'invalid', line: undefined });
    expect(limitsOf('- `gate-rounds`: off. x').missing).toContain('gate-rounds');
  });

  it('[ADLI-50] the words "runs every" give the interval of a job: the job lines of the real limits file have them, and the lines of a limit have not (valid, invalid)', () => {
    const minutes = (key: string) => {
      const read = intervalOf(REAL_FILE, key);
      return read.kind === 'valid' ? read.value / 60_000 : undefined;
    };
    expect(['triage', 'heal', 'polish'].map(minutes)).toStrictEqual([5, 60, 360]);
    for (const key of ['lease', 'beat', 'pick-wait', 'item-cooldown']) {
      expect(limitOf(REAL_FILE, key).kind).toBe('valid');
      expect(minutes(key)).toBeUndefined();
    }
  });

  it('[ADLI-51] the interval is the number and the unit directly after "runs every", and another duration of the line never counts (valid, invalid)', () => {
    const minutes = (words: string) => {
      const line = `- \`x\`: ${words}`;
      const read = intervalOf(line, 'x');
      if (read.kind === 'invalid') expect(read.line).toBe(line);
      return read.kind === 'valid' ? read.value / 60_000 : undefined;
    };
    expect(minutes('A pass waits at most 5 minutes. The x job runs every 20 minutes.')).toBe(20);
    expect(minutes('The x job runs every 20 minutes. A pass waits at most 5 minutes.')).toBe(20);
    expect(minutes('The x job runs every 1 hour.')).toBe(60);
    expect(minutes('The x job runs every 1 day.')).toBe(1440);
    for (const words of [
      'The check runs every 5 rounds. A round is 30 minutes.',
      'The x job runs every round. A round is 30 minutes.',
      'The x job runs every 0 minutes. A pass waits at most 5 minutes.',
      'The x job runs every 1.5 hours.',
      'The x job runs every 2 to 5 minutes.',
      'The x job reruns every 5 minutes.',
      'The x job is run every 5 minutes.',
    ]) {
      expect(minutes(words)).toBeUndefined();
    }
  });

  it('[ADLI-49] a bad item-failure-window line is named and keeps the skip, a missing one ends the skip and keeps the time for the old records, and an intake line with no number is not read as no limit (invalid, exceptional)', () => {
    const bad = limitsOf('- `item-failure-window`: An item with 2 failed runs, some time.');
    expect(bad.missing).toContain('item-failure-window');
    expect(bad.limits.itemFailureSkip).not.toBe(false);
    const gone = limitsOf('');
    expect(gone.limits.itemFailureSkip).toBe(false);
    expect(gone.limits.itemFailureWindow).toBe(ITEM_FAILURE_WINDOW_MS);
    expect(intakeOf('- `intake`: No limit on the pickable issues in plan.')).toBeUndefined();
  });
});
