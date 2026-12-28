import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_TUNING,
  holdPolicyOf,
  probeStarted,
  startedHold,
  vendorScopeOf,
} from '@better-effect/zf-model';
import type { HoldCause, HoldRecord, HoldScope } from '@better-effect/zf-model';
import { SAMPLE_TIME, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { isFree } from '../src/candidate-order.ts';
import { probeAllowance, slotHeld } from '../src/candidate-holds.ts';

const NOW = SAMPLE_TIME;
const AGENT = undefined;
const INPUT = { now: NOW, once: false, shell: true };

function hold(scope: HoldScope, cause: HoldCause, probing = false): readonly HoldRecord[] {
  const started = startedHold([], {
    scope,
    cause,
    evidence: 'x',
    now: NOW,
    policy: holdPolicyOf(DEFAULT_TUNING.breakers, scope, cause),
  });
  return probing ? probeStarted(started, { scope, cause }) : started;
}

describe('claims under holds: unit tests generated from this BDD description: Given free worker slots and the holds of the state, When the claim step asks which slot is free, Then a parked slot, a vendor-held slot and every slot under a runner hold claim nothing, and a probing hold lets one slot through', () => {
  it('[CPK-01] a parked slot claims nothing and the other slot of the same state does (valid)', () => {
    const parked = sampleSlot({ slot: 'w1' });
    const other = sampleSlot({ slot: 'w2' });
    const state = sampleState({ slots: [parked, other], holds: hold('slot:w1', 'start-screen') });
    expect(isFree(parked, AGENT, state, INPUT)).toBe(false);
    expect(isFree(other, AGENT, state, INPUT)).toBe(true);
    expect(slotHeld(state, parked)).toBe(true);
    expect(slotHeld(state, other)).toBe(false);
  });

  it('[CPK-02] a vendor-held slot claims nothing and a slot of another vendor does (valid, invalid)', () => {
    const openai = sampleSlot({ slot: 'w1', vendor: 'openai' });
    const xai = sampleSlot({ slot: 'w2', vendor: 'xai' });
    const state = sampleState({
      slots: [openai, xai],
      holds: hold('vendor:openai', 'provider-limited'),
    });
    expect(isFree(openai, AGENT, state, INPUT)).toBe(false);
    expect(isFree(xai, AGENT, state, INPUT)).toBe(true);
  });

  it('[CPK-03] a waiting runner hold stops every slot, and a probing half-open runner hold does not (valid)', () => {
    const slot = sampleSlot();
    const waiting = sampleState({ slots: [slot], holds: hold('runner', 'tracker-down') });
    expect(isFree(slot, AGENT, waiting, INPUT)).toBe(false);
    const probing = sampleState({ slots: [slot], holds: hold('runner', 'failed-runs', true) });
    expect(isFree(slot, AGENT, probing, INPUT)).toBe(true);
  });

  it('[CPK-04] a probing vendor hold lets one slot of that vendor through, and none while a run of that vendor works (valid, exceptional)', () => {
    const first = sampleSlot({ slot: 'w1', vendor: 'openai' });
    const second = sampleSlot({ slot: 'w2', vendor: 'openai' });
    const state = sampleState({
      slots: [first, second],
      holds: hold('vendor:openai', 'provider-limited', true),
    });
    const allowed = probeAllowance(state);
    expect([allowed(first), allowed(second)]).toStrictEqual([true, false]);
    const busy = sampleState({
      slots: [{ ...first, run: sampleRun(), phase: 'running' }, second],
      holds: hold('vendor:openai', 'provider-limited', true),
    });
    expect(probeAllowance(busy)(second)).toBe(false);
  });

  it('[CPKV-02] a dead session of the vendor does not take the place of the probe, and a run that works next to it does (exceptional)', () => {
    const dead = sampleSlot({
      slot: 'w1',
      vendor: 'openai',
      phase: 'running',
      run: sampleRun({ lastWorkingAt: '2026-12-18T10:00:00.000Z' }),
    });
    const free = sampleSlot({ slot: 'w2', vendor: 'openai' });
    const holds = hold('vendor:openai', 'provider-limited', true);
    expect(probeAllowance(sampleState({ slots: [dead, free], holds }))(free)).toBe(true);
    const working = sampleSlot({
      slot: 'w3',
      vendor: 'openai',
      phase: 'running',
      run: sampleRun(),
    });
    expect(probeAllowance(sampleState({ slots: [dead, working, free], holds }))(free)).toBe(false);
  });

  it('[CPK-05] a probing runner hold lets one slot through and none while any run works, and no hold lets all through (valid, invalid)', () => {
    const first = sampleSlot({ slot: 'w1' });
    const second = sampleSlot({ slot: 'w2' });
    const probing = sampleState({
      slots: [first, second],
      holds: hold('runner', 'failed-runs', true),
    });
    const allowed = probeAllowance(probing);
    expect([allowed(first), allowed(second)]).toStrictEqual([true, false]);
    const working = sampleState({
      slots: [{ ...first, run: sampleRun(), phase: 'running' }, second],
      holds: hold('runner', 'failed-runs', true),
    });
    expect(probeAllowance(working)(second)).toBe(false);
    const free = probeAllowance(sampleState({ slots: [first, second] }));
    expect([free(first), free(second)]).toStrictEqual([true, true]);
  });
  it('[CPK-06] a probing failed-runs hold lets a third of the worker slots through, at least one, and counts the runs that work (valid, exceptional)', () => {
    const slots = Array.from({ length: 9 }, (_, index) =>
      sampleSlot({ slot: `w${String(index + 1)}`, agentId: `octo/mbp/w${String(index + 1)}` }),
    );
    const open = sampleState({ slots, holds: hold('runner', 'failed-runs', true) });
    const allowed = probeAllowance(open);
    expect(slots.map((slot) => allowed(slot))).toStrictEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    const [first, ...rest] = slots;
    const busy = sampleState({
      slots: [{ ...(first ?? sampleSlot()), run: sampleRun(), phase: 'running' }, ...rest],
      holds: hold('runner', 'failed-runs', true),
    });
    const next = probeAllowance(busy);
    expect(rest.map((slot) => next(slot))).toStrictEqual([
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    const four = sampleState({
      slots: slots.slice(0, 4),
      holds: hold('runner', 'failed-runs', true),
    });
    const few = probeAllowance(four);
    expect(slots.slice(0, 4).map((slot) => few(slot))).toStrictEqual([true, false, false, false]);
  });

  it('[CPK-07] a probing environment hold still lets one slot through, whatever the slot count (invalid)', () => {
    const slots = Array.from({ length: 9 }, (_, index) =>
      sampleSlot({ slot: `w${String(index + 1)}`, agentId: `octo/mbp/w${String(index + 1)}` }),
    );
    const allowed = probeAllowance(
      sampleState({ slots, holds: hold('runner', 'environment', true) }),
    );
    expect(slots.filter((slot) => allowed(slot))).toHaveLength(1);
  });

  it('[CPKV-01] a hold on the vendor of models.md written with capitals holds the slot of that vendor and no other, and its probe lets one slot through (valid, invalid)', () => {
    const scope = vendorScopeOf('Anthropic');
    const first = sampleSlot({ slot: 'w1', vendor: 'Anthropic' });
    const second = sampleSlot({ slot: 'w2', vendor: 'Anthropic' });
    const other = sampleSlot({ slot: 'w3', vendor: 'OpenAI' });
    const held = sampleState({
      slots: [first, other],
      holds: hold(scope, 'provider-limited'),
    });
    expect(isFree(first, AGENT, held, INPUT)).toBe(false);
    expect(isFree(other, AGENT, held, INPUT)).toBe(true);
    const probing = sampleState({
      slots: [first, second],
      holds: hold(scope, 'provider-limited', true),
    });
    const allowed = probeAllowance(probing);
    expect([allowed(first), allowed(second)]).toStrictEqual([true, false]);
  });
});
