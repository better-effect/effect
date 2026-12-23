import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { PICK_STATES, statesOf } from '../src/pick-states.ts';
import { workerOf } from '../src/candidate-walk.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import { sampleSlot, sampleState, sampleVendorPolicy } from '@better-effect/zf-testkit';

const PLAN_REVIEW_ONLY = ['plan', 'plan-review', 'red-review', 'code-review'];
const WITHOUT_DECIDE = PICK_STATES.filter((state) => state !== 'decide');
const SLOT = sampleSlot({
  slot: 'mbp-worker-1',
  agentId: 'octo/mbp/mbp-worker-1',
  model: 'opus',
  vendor: 'claude',
});

async function tickWith(
  slotStates: ReadonlyMap<string, readonly string[]> | undefined,
  run?: readonly string[],
): Promise<ClaimTick> {
  const r = candidateRig({ state: sampleState({ slots: [SLOT] }), issues: [redIssue(7)] });
  const ports = {
    ...r.ports,
    ...(slotStates === undefined ? {} : { slotStates }),
    ...(run === undefined ? {} : { states: run }),
  };
  const result = await claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok') return panic(new Error(`no tick: ${result.kind}`));
  return result.value;
}

describe('pick states of a slot: unit tests generated from this BDD description: Given a model, the models that take no decision, the stages of the answer line of the slot and the stages of the run flag, When the runner works out the stages of the slot, Then the slot gets the stages of all four inputs together, a line that names no stage of the run leaves an empty list, a family name and an exact id of one family exclude each other from decide, and a slot picks only an item of its stages (ADCA-PS-01 to ADCA-PS-09)', () => {
  it('[ADCA-PS-01] with no line stages and no run stages the result is the same as before (valid)', () => {
    expect(statesOf('opus')).toStrictEqual(PICK_STATES);
    expect(statesOf('opus', [], {})).toStrictEqual(PICK_STATES);
    expect(statesOf('opus', [], { line: undefined, run: undefined })).toStrictEqual(PICK_STATES);
  });

  it('[ADCA-PS-02] line stages cut the list to those stages in the order of the pick stages (valid)', () => {
    expect(statesOf('opus', [], { line: ['code-review', 'plan'] })).toStrictEqual([
      'plan',
      'code-review',
    ]);
    expect(statesOf('opus', [], { line: PLAN_REVIEW_ONLY })).toStrictEqual(PLAN_REVIEW_ONLY);
  });

  it('[ADCA-PS-03] line stages and run stages give their intersection (valid)', () => {
    expect(
      statesOf('opus', [], { line: PLAN_REVIEW_ONLY, run: ['plan', 'red', 'merge'] }),
    ).toStrictEqual(['plan']);
    expect(statesOf('opus', [], { run: ['red', 'green'] })).toStrictEqual(['red', 'green']);
  });

  it('[ADCA-PS-04] no common stage gives an empty list (exceptional)', () => {
    expect(statesOf('sonnet', [], { line: ['red', 'green'], run: ['plan'] })).toStrictEqual([]);
    expect(statesOf('sonnet', [], { line: [] })).toStrictEqual([]);
  });

  it('[ADCA-PS-05] a model of the no-decision list loses decide from a line that lists it, and a line that lists only decide gives an empty list (exceptional)', () => {
    expect(statesOf('haiku', ['haiku'], { line: ['plan', 'decide'] })).toStrictEqual(['plan']);
    expect(statesOf('haiku', ['haiku'], { line: ['decide'] })).toStrictEqual([]);
    expect(statesOf('opus', ['haiku'], { line: ['decide'] })).toStrictEqual(['decide']);
  });

  it('[ADCA-PS-06] a family name in the list excludes the exact id of the family, and an exact id excludes the family name (valid)', () => {
    expect(statesOf('claude-haiku-5-5', ['haiku'])).toStrictEqual(WITHOUT_DECIDE);
    expect(statesOf('haiku', ['claude-haiku-5-5'])).toStrictEqual(WITHOUT_DECIDE);
    expect(statesOf('claude-haiku-5-5', ['claude-haiku-5-5'])).toStrictEqual(WITHOUT_DECIDE);
  });

  it('[ADCA-PS-07] another family and another exact id of the same family are not excluded by an exact id (invalid)', () => {
    expect(statesOf('claude-opus-5-5', ['haiku'])).toStrictEqual(PICK_STATES);
    expect(statesOf('opus', ['haiku'])).toStrictEqual(PICK_STATES);
    expect(statesOf('claude-haiku-4-5', ['claude-haiku-5-5'])).toStrictEqual(PICK_STATES);
    expect(statesOf('claude-haikuu-5-5', ['haiku'])).toStrictEqual(PICK_STATES);
  });

  it('[ADCA-PS-08] workerOf gives the worker the stages of its line, and no stages field means all (valid)', () => {
    expect(workerOf(SLOT, sampleVendorPolicy(), [], ['red', 'green']).states).toStrictEqual([
      'red',
      'green',
    ]);
    expect(workerOf(SLOT, sampleVendorPolicy(), []).states).toStrictEqual(PICK_STATES);
  });

  it('[ADCA-PS-09] a slot picks an item only when its stage is a stage of the slot, and a run flag cuts it further (valid, exceptional)', async () => {
    const staged = (...names: string[]): ReadonlyMap<string, readonly string[]> =>
      new Map([['mbp-worker-1', names]]);
    expect(
      (await tickWith(staged('red', 'green'))).claimed.map((each) => each.issue),
    ).toStrictEqual([7]);
    expect((await tickWith(staged('plan', 'code-review'))).claimed).toStrictEqual([]);
    expect((await tickWith(staged())).claimed).toStrictEqual([]);
    expect((await tickWith(undefined)).claimed.map((each) => each.issue)).toStrictEqual([7]);
    expect((await tickWith(staged('red'), ['plan'])).claimed).toStrictEqual([]);
    expect(
      (await tickWith(staged('red', 'plan'), ['red'])).claimed.map((each) => each.issue),
    ).toStrictEqual([7]);
  });
});
