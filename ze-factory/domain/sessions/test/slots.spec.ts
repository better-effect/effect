import { describe, expect, it } from '@rstest/core';
import {
  diffSlots,
  jobSlotName,
  jobSlotsOf,
  slotName,
  slotStatesOf,
  slotsOf,
  summaryLines,
  usable,
  waiting,
  whereLabel,
} from '../src/slots.ts';
import type { AnswerLine, JobChoice } from '@better-effect/zf-model';
import type { SlotPlan } from '../src/slots.ts';
import type { SlotReport } from '../src/session-types.ts';
import { sampleAnswer, sampleSlot } from '@better-effect/zf-testkit';

const vendorOf = (line: AnswerLine): string | undefined => line.model.split('-')[0];

function failureOf(result: ReturnType<typeof slotsOf>): {
  check: string;
  message: string;
} {
  if (result.kind === 'ok') return { check: 'none', message: 'no failure' };
  return { check: result.error.check, message: result.error.message };
}

const SWEEP: JobChoice = {
  job: 'sweep',
  harness: 'claude',
  model: 'claude-sonnet-5-5',
  everyMinutes: 5,
  vendor: 'claude',
};
const WATCH: JobChoice = {
  job: 'watch',
  harness: 'codex',
  model: 'gpt-6-luna',
  everyMinutes: 15,
  vendor: 'gpt',
};

function planOf(slot: string, model = 'claude-sonnet-5-5'): SlotPlan {
  return {
    slot,
    agentId: `octo/mbp/${slot}`,
    role: 'worker',
    harness: 'claude',
    model,
    vendor: 'claude',
  };
}

function reportOf(slot: string, start: SlotReport['start'], why?: string): SlotReport {
  return { slot, harness: 'codex', model: 'gpt-6-luna', start, why };
}

describe('slots: unit tests generated from this BDD description: Given an answer, the slots of the state file and the reports of a start, When the slots are planned, compared and summarised, Then each line gives numbered slots with agent ids, a bad prefix, name or vendor is refused, the difference lists new, same, changed and gone slots in order, and the summary names each report', () => {
  it('[ADSL-01] two lines give slots numbered over all lines', () => {
    const answer = sampleAnswer({
      lines: [
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 2 },
        { harness: 'codex', model: 'gpt-6-luna', workers: 1 },
      ],
    });
    const result = slotsOf(answer, vendorOf);
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.map((plan) => plan.slot)).toStrictEqual([
      'mbp-worker-1',
      'mbp-worker-2',
      'mbp-worker-3',
    ]);
    expect(result.value.map((plan) => plan.harness)).toStrictEqual(['claude', 'claude', 'codex']);
    expect(result.value.map((plan) => plan.agentId)).toStrictEqual([
      'octo/mbp/mbp-worker-1',
      'octo/mbp/mbp-worker-2',
      'octo/mbp/mbp-worker-3',
    ]);
    expect(result.value.map((plan) => plan.role)).toStrictEqual(['worker', 'worker', 'worker']);
    expect(result.value.map((plan) => plan.vendor)).toStrictEqual(['claude', 'claude', 'gpt']);
  });

  it('[ADSL-02] the where label of a terminal holds the slot and the model, and an extra text', () => {
    expect(whereLabel('mbp-worker-1', 'claude-sonnet-5-5')).toBe('mbp-worker-1 claude-sonnet-5-5');
    expect(whereLabel('mbp-worker-1', 'claude-sonnet-5-5', '#12 red')).toBe(
      'mbp-worker-1 claude-sonnet-5-5 #12 red',
    );
    expect(slotName('mbp', 3)).toBe('mbp-worker-3');
  });

  it('[ADSL-03] the difference with the state file is same, changed, new and gone, in that order', () => {
    const plans = [
      planOf('mbp-worker-1'),
      planOf('mbp-worker-2', 'claude-opus-5-5'),
      planOf('mbp-worker-3'),
    ];
    const records = [
      sampleSlot({ slot: 'mbp-worker-1' }),
      sampleSlot({ slot: 'mbp-worker-2' }),
      sampleSlot({ slot: 'mbp-worker-4' }),
    ];
    expect(diffSlots(plans, records).map((change) => change.kind)).toStrictEqual([
      'same',
      'changed',
      'new',
      'gone',
    ]);
  });

  it('[ADSL-04] an empty prefix is refused', () => {
    const failure = failureOf(slotsOf(sampleAnswer({ prefix: '' }), vendorOf));
    expect(failure.check).toBe('prefix');
    expect(failure.message).toBe('the prefix is necessary (epic §A1, decision 18)');
  });

  it('[ADSL-05] a prefix that breaks the herdr-core name pattern is refused', () => {
    const failure = failureOf(slotsOf(sampleAnswer({ prefix: 'Team_1' }), vendorOf));
    expect(failure.check).toBe('slot-name');
    expect(failure.message).toBe('Team_1-worker-1 does not match [a-z][a-z0-9_-]{0,31}');
  });

  it('[ADSL-06] a model with no vendor is refused and gives no plan', () => {
    const answer = sampleAnswer({
      lines: [
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 1 },
        { harness: 'codex', model: 'mystery', workers: 1 },
      ],
    });
    const failure = failureOf(
      slotsOf(answer, (line) => (line.model === 'mystery' ? undefined : 'x')),
    );
    expect(failure.check).toBe('vendor');
    expect(failure.message).toBe('mystery has no vendor: mbp-worker-2 cannot start');
  });

  it('[ADSL-07] a name of 33 characters is refused', () => {
    const failure = failureOf(slotsOf(sampleAnswer({ prefix: 'a'.repeat(24) }), vendorOf));
    expect(failure.check).toBe('slot-name');
  });

  it('[ADSL-08] the summary names each report and the reasons, and counts usable and waiting', () => {
    const reports = [
      reportOf('mbp-worker-1', 'ready'),
      reportOf('mbp-worker-2', 'reused'),
      reportOf('mbp-worker-3', 'needs-person', 'unknown start dialog: Choose'),
      reportOf('mbp-worker-4', 'not-started', 'model not confirmed'),
    ];
    expect(summaryLines(reports)).toStrictEqual([
      'mbp-worker-1  codex  gpt-6-luna  ready',
      'mbp-worker-2  codex  gpt-6-luna  reused',
      'mbp-worker-3  codex  gpt-6-luna  needs-person: unknown start dialog: Choose',
      'mbp-worker-4  codex  gpt-6-luna  not-started: model not confirmed',
    ]);
    expect(usable(reports)).toBe(2);
    expect(waiting(reports)).toBe(1);
  });

  it('[ADSL-09] an answer with no line gives no slot', () => {
    const answer = sampleAnswer({ lines: [] });
    const result = slotsOf(answer, vendorOf);
    expect(result.kind === 'ok' ? result.value : undefined).toStrictEqual([]);
    expect(diffSlots([], [])).toStrictEqual([]);
  });

  it('[ADSL-10] a record of a job slot that no plan names is gone, as a worker slot is', () => {
    const records = [sampleSlot({ slot: 'sweep', role: 'sweep' })];
    expect(diffSlots([], records).map((change) => change.kind)).toStrictEqual(['gone']);
  });

  it('[ADSL-J1] prefix mbp with watch and sweep gives mbp-watch and mbp-sweep, in the order of the input, with roles and agent ids (valid)', () => {
    const result = jobSlotsOf({
      login: 'octo',
      machine: 'mbp',
      prefix: 'mbp',
      jobs: [WATCH, SWEEP],
    });
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.map((plan) => [plan.slot, plan.role, plan.agentId])).toStrictEqual([
      ['mbp-watch', 'watch', 'octo/mbp/mbp-watch'],
      ['mbp-sweep', 'sweep', 'octo/mbp/mbp-sweep'],
    ]);
    expect(jobSlotName('mbp', 'heal')).toBe('mbp-heal');
  });

  it('[ADSL-J2] two workers and two jobs: the worker numbers do not change and the job slots follow (valid)', () => {
    const answer = sampleAnswer({
      lines: [{ harness: 'claude', model: 'claude-sonnet-5-5', workers: 2 }],
    });
    const workers = slotsOf(answer, vendorOf);
    const jobs = jobSlotsOf({ login: 'octo', machine: 'mbp', prefix: 'mbp', jobs: [SWEEP, WATCH] });
    if (workers.kind !== 'ok' || jobs.kind !== 'ok') return;
    expect([...workers.value, ...jobs.value].map((plan) => plan.slot)).toStrictEqual([
      'mbp-worker-1',
      'mbp-worker-2',
      'mbp-sweep',
      'mbp-watch',
    ]);
  });

  it('[ADSL-J3] a job slot with another model is changed and a job slot that is not in the plans is gone (valid)', () => {
    const jobs = jobSlotsOf({ login: 'octo', machine: 'mbp', prefix: 'mbp', jobs: [SWEEP] });
    if (jobs.kind !== 'ok') return;
    const record = sampleSlot({ slot: 'mbp-sweep', role: 'sweep', model: 'claude-opus-5-5' });
    const old = sampleSlot({ slot: 'mbp-heal', role: 'heal' });
    const changes = diffSlots(jobs.value, [record, old]);
    expect(changes.map((change) => change.kind)).toStrictEqual(['changed', 'gone']);
  });

  it('[ADSL-J4] an empty prefix is refused with the check prefix (invalid)', () => {
    expect(
      failureOf(jobSlotsOf({ login: 'octo', machine: 'mbp', prefix: '', jobs: [SWEEP] })).check,
    ).toBe('prefix');
  });

  it('[ADSL-J5] a prefix of 27 characters is refused with the check slot-name for the polish slot (exceptional)', () => {
    const prefix = 'a'.repeat(27);
    const result = jobSlotsOf({
      login: 'octo',
      machine: 'mbp',
      prefix,
      jobs: [{ ...SWEEP, job: 'polish' }],
    });
    expect(failureOf(result).check).toBe('slot-name');
    expect(failureOf(result).message).toContain(`${prefix}-polish`);
  });

  it('[ADSL-J6] a triage choice makes the slot prefix-triage with the role triage in the order of the input, and a prefix of 27 characters is refused for it (valid, invalid, exceptional)', () => {
    const triage: JobChoice = { ...SWEEP, job: 'triage', everyMinutes: 10 };
    const jobs = jobSlotsOf({
      login: 'octo',
      machine: 'mbp',
      prefix: 'mbp',
      jobs: [triage, WATCH, SWEEP],
    });
    expect(jobs.kind).toBe('ok');
    if (jobs.kind !== 'ok') return;
    expect(jobs.value.map((plan) => [plan.slot, plan.role])).toStrictEqual([
      ['mbp-triage', 'triage'],
      ['mbp-watch', 'watch'],
      ['mbp-sweep', 'sweep'],
    ]);
    expect(jobs.value[0]?.agentId).toBe('octo/mbp/mbp-triage');
    const prefix = 'a'.repeat(27);
    const refused = jobSlotsOf({ login: 'octo', machine: 'mbp', prefix, jobs: [triage] });
    expect(failureOf(refused).check).toBe('slot-name');
    expect(failureOf(refused).message).toContain(`${prefix}-triage`);
  });

  it('[ADSL-11] slotStatesOf gives the stages of a line to each slot of that line, and no entry to the slots of a line with no stages (valid)', () => {
    const answer = sampleAnswer({
      lines: [
        { harness: 'claude', model: 'claude-fable-5-2', workers: 1, states: ['plan'] },
        { harness: 'claude', model: 'claude-opus-5-5', workers: 2 },
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 2, states: ['red', 'green'] },
      ],
    });
    expect([...slotStatesOf(answer)]).toStrictEqual([
      ['mbp-worker-1', ['plan']],
      ['mbp-worker-4', ['red', 'green']],
      ['mbp-worker-5', ['red', 'green']],
    ]);
    expect(slotStatesOf(sampleAnswer()).size).toBe(0);
  });
});
