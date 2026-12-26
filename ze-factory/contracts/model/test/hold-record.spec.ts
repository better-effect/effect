import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import {
  EVIDENCE_MAX,
  HALF_OPEN_CAUSES,
  RUNNER_HOLD_CAUSES,
  SLOT_PARK_CAUSES,
  VENDOR_HOLD_CAUSES,
  boundedEvidence,
  dueHolds,
  escalationDue,
  holdLifted,
  holdWaitMs,
  isoOf,
  probeFailed,
  probeStarted,
  runnerHeld,
  sameHold,
  sessionErrored,
  slotParked,
  startedHold,
  vendorHeld,
  vendorScopeOf,
} from '../src/index.ts';
import type { HoldPolicy, HoldRecord } from '../src/index.ts';

const NOW = Date.parse('2026-12-22T10:00:00Z');
const MINUTE = 60_000;
const POLICY: HoldPolicy = Object.freeze({ baseMs: MINUTE, maxMs: 30 * MINUTE });
const RUNNER = Object.freeze({ scope: 'runner', cause: 'tracker-down' } as const);

function started(
  holds: readonly HoldRecord[],
  patch: Partial<Parameters<typeof startedHold>[1]> = {},
): readonly HoldRecord[] {
  return startedHold(holds, { ...RUNNER, evidence: 'gh down', now: NOW, policy: POLICY, ...patch });
}

function only(holds: readonly HoldRecord[]): HoldRecord {
  const [first] = holds;
  assert.ok(first !== undefined && holds.length === 1);
  return first;
}

describe('hold record: unit tests generated from this BDD description: Given hold keys of a scope and a cause and a back-off policy, When a breaker starts, probes, fails and lifts a hold, Then the wait grows with a fixed jitter and stops at the cap, one record exists per key, a hold never ends for good, and the evidence keeps no token', () => {
  it('[ADHO-01] the wait doubles per attempt inside 20 percent of jitter and stops at the cap (valid)', () => {
    for (let attempt = 1; attempt <= 12; attempt += 1) {
      const plain = Math.min(POLICY.baseMs * 2 ** (attempt - 1), POLICY.maxMs);
      const wait = holdWaitMs(POLICY, attempt, 'runner');
      expect(wait).toBeGreaterThanOrEqual(Math.floor(plain * 0.8));
      expect(wait).toBeLessThanOrEqual(Math.ceil(plain * 1.2));
    }
    expect(holdWaitMs(POLICY, 1000, 'runner')).toBeLessThanOrEqual(POLICY.maxMs * 1.2);
  });

  it('[ADHO-02] the jitter is fixed per scope and attempt and differs between scopes (valid)', () => {
    const attempts = [1, 2, 3, 4, 5, 6];
    const a = attempts.map((attempt) => holdWaitMs(POLICY, attempt, 'slot:worker-1'));
    const again = attempts.map((attempt) => holdWaitMs(POLICY, attempt, 'slot:worker-1'));
    const b = attempts.map((attempt) => holdWaitMs(POLICY, attempt, 'slot:worker-2'));
    expect(again).toStrictEqual(a);
    expect(b).not.toStrictEqual(a);
  });

  it('[ADHO-03] a negative attempt, a zero attempt, a zero base and a not-a-number attempt give the floor of 1000 ms (invalid)', () => {
    expect(holdWaitMs(POLICY, -3, 'runner')).toBe(1000);
    expect(holdWaitMs(POLICY, 0, 'runner')).toBe(1000);
    expect(holdWaitMs({ baseMs: 0, maxMs: POLICY.maxMs }, 4, 'runner')).toBe(1000);
    expect(holdWaitMs(POLICY, Number.NaN, 'runner')).toBe(1000);
  });

  it('[ADHO-04] a cap under one second still gives the floor of 1000 ms and never less (exceptional)', () => {
    expect(holdWaitMs({ baseMs: 100, maxMs: 500 }, 5, 'vendor:openai')).toBe(1000);
  });

  it('[ADHO-05] a new key starts at attempt 1 with the time, the bounded evidence and no probe (valid)', () => {
    const record = only(started([]));
    expect(record).toStrictEqual({
      scope: 'runner',
      cause: 'tracker-down',
      since: isoOf(NOW),
      attempt: 1,
      nextProbeAt: isoOf(NOW + holdWaitMs(POLICY, 1, 'runner')),
      probing: false,
      evidence: 'gh down',
      escalatedAt: null,
    });
  });

  it('[ADHO-06] notBefore later than the wait sets the next probe, and an earlier notBefore changes nothing (valid)', () => {
    const later = NOW + 3 * 60 * MINUTE;
    expect(only(started([], { notBefore: later })).nextProbeAt).toBe(isoOf(later));
    expect(only(started([], { notBefore: NOW - MINUTE })).nextProbeAt).toBe(
      isoOf(NOW + holdWaitMs(POLICY, 1, 'runner')),
    );
  });

  it('[ADHO-07] one record exists per key, a second start keeps the times and takes the new evidence, another scope or cause adds a record (valid)', () => {
    const first = started([]);
    const second = started(first, { evidence: 'still down', now: NOW + 10 * MINUTE });
    expect(second).toHaveLength(1);
    expect(only(second)).toStrictEqual({ ...only(first), evidence: 'still down' });
    const other = started(second, { cause: 'credentials' });
    const vendor = started(other, { scope: 'vendor:openai', cause: 'provider-limited' });
    expect(vendor.map((record) => `${record.scope}/${record.cause}`)).toStrictEqual([
      'runner/tracker-down',
      'runner/credentials',
      'vendor:openai/provider-limited',
    ]);
    expect(sameHold(RUNNER, { scope: 'runner', cause: 'tracker-down' })).toBe(true);
    expect(sameHold(RUNNER, { scope: 'runner', cause: 'credentials' })).toBe(false);
    expect(sameHold(RUNNER, { scope: 'slot:a', cause: 'tracker-down' })).toBe(false);
  });

  it('[ADHO-08] a probe starts, fails with a longer wait and new evidence, a start of a probing record counts one attempt, and a lift removes the record (valid)', () => {
    const first = started([]);
    const probing = probeStarted(first, RUNNER);
    expect(only(probing).probing).toBe(true);
    const failed = probeFailed(probing, {
      ...RUNNER,
      evidence: 'probe: 502',
      now: NOW + 2 * MINUTE,
      policy: POLICY,
    });
    expect(only(failed)).toStrictEqual({
      ...only(first),
      attempt: 2,
      probing: false,
      evidence: 'probe: 502',
      nextProbeAt: isoOf(NOW + 2 * MINUTE + holdWaitMs(POLICY, 2, 'runner')),
    });
    const restarted = started(probeStarted(first, RUNNER), { now: NOW + 5 * MINUTE });
    expect(only(restarted).attempt).toBe(2);
    expect(only(restarted).probing).toBe(false);
    expect(holdLifted(failed, RUNNER)).toStrictEqual([]);
  });

  it('[ADHO-09] a probe or a lift of a key that has no record returns the same list (invalid)', () => {
    const holds = started([]);
    const other = { scope: 'runner', cause: 'credentials' } as const;
    expect(probeStarted(holds, other)).toBe(holds);
    expect(holdLifted(holds, other)).toBe(holds);
    expect(probeFailed(holds, { ...other, evidence: 'x', now: NOW, policy: POLICY })).toBe(holds);
  });

  it('[ADHO-10] a record is due when its time came and it is not probing, and a time far ahead after a clock jump back is due too (exceptional)', () => {
    const holds = started([]);
    const at = Date.parse(only(holds).nextProbeAt);
    const policyOf = (): HoldPolicy => POLICY;
    expect(dueHolds(holds, at - 1, policyOf)).toStrictEqual([]);
    expect(dueHolds(holds, at, policyOf)).toStrictEqual(holds);
    expect(dueHolds(probeStarted(holds, RUNNER), at, policyOf)).toStrictEqual([]);
    const far = POLICY.maxMs * 1.2 + MINUTE;
    expect(dueHolds(holds, at - far, policyOf)).toStrictEqual(holds);
    const broken = [{ ...only(holds), nextProbeAt: 'not a time' }];
    expect(dueHolds(broken, NOW, policyOf)).toStrictEqual(broken);
  });

  it('[ADHO-11] runner, slot and vendor holds stay apart, and a probe of a half-open cause lets one claim through while any other probe does not (valid)', () => {
    const park = started([], { scope: 'slot:worker-1', cause: 'model-failures' });
    const vendor = started(park, { scope: 'vendor:openai', cause: 'provider-limited' });
    expect(runnerHeld(vendor)).toBe(false);
    expect(slotParked(vendor, 'worker-1')).toBe(true);
    expect(slotParked(vendor, 'worker-2')).toBe(false);
    expect(vendorHeld(vendor, 'openai')).toBe(true);
    expect(vendorHeld(vendor, 'claude')).toBe(false);
    const half = probeStarted(vendor, { scope: 'slot:worker-1', cause: 'model-failures' });
    expect(slotParked(half, 'worker-1')).toBe(false);
    const closed = probeStarted(started([]), RUNNER);
    expect(runnerHeld(closed)).toBe(true);
    const open = probeStarted(started([], { cause: 'failed-runs' }), {
      scope: 'runner',
      cause: 'failed-runs',
    });
    expect(runnerHeld(open)).toBe(false);
    expect(HALF_OPEN_CAUSES).toStrictEqual([
      'failed-runs',
      'environment',
      'provider-limited',
      'model-failures',
      'run-defect',
      'session-pushed',
      'job-passes',
    ]);
    expect(RUNNER_HOLD_CAUSES).toHaveLength(14);
    expect(VENDOR_HOLD_CAUSES).toStrictEqual(['provider-limited', 'harness-screen']);
    expect(SLOT_PARK_CAUSES).toHaveLength(9);
  });

  it('[ADHO-12] the evidence loses control characters and tokens, is cut to 300 characters, and an escalation is due after its hours once (valid)', () => {
    const token = `ghp_${'a'.repeat(30)}`;
    const pat = `github_pat_${'B_'.repeat(15)}`;
    expect(boundedEvidence(`bad\u0000 line\u001b[31m with ${token} and ${pat}`)).toBe(
      'bad line[31m with [token] and [token]',
    );
    expect(boundedEvidence('x'.repeat(500))).toHaveLength(EVIDENCE_MAX);
    expect(EVIDENCE_MAX).toBe(300);
    const record = only(started([], { evidence: `token ${token}` }));
    expect(record.evidence).toBe('token [token]');
    const hours = 4 * 60 * MINUTE;
    expect(escalationDue(record, NOW + hours - 1, hours)).toBe(false);
    expect(escalationDue(record, NOW + hours, hours)).toBe(true);
    expect(
      escalationDue({ ...record, escalatedAt: isoOf(NOW + hours) }, NOW + 2 * hours, hours),
    ).toBe(false);
  });

  it('[ADHO-22] the evidence of a hold hides each shape that the log hides: a model key, a bearer value, the password of a url, the token of an app and a named secret in JSON (invalid)', () => {
    const app = `ghs_1234567_eyJ${'f'.repeat(20)}.eyJ${'g'.repeat(20)}.${'h'.repeat(20)}`;
    const text = `key sk-ant-${'b'.repeat(40)} and Bearer ${'d'.repeat(24)} for https://x:${'c'.repeat(24)}@github.com/o/r with ${app} {"GH_TOKEN":"${'i'.repeat(12)}"}`;
    expect(boundedEvidence(text)).toBe(
      'key [token] and Bearer [token] for https://x:[token]@github.com/o/r with [token] {"GH_TOKEN":"[token]"}',
    );
    expect(boundedEvidence(String.raw`{"GH_TOKEN":"before\"after","issue":7}`)).toBe(
      '{"GH_TOKEN":"[token]","issue":7}',
    );
  });

  it('[ADHO-17] the vendor scope is the lower-case slug of the vendor name that models.md gives, so the scope fits the state schema (valid)', () => {
    expect(vendorScopeOf('Anthropic')).toBe('vendor:anthropic');
    expect(vendorScopeOf('OpenAI')).toBe('vendor:openai');
    expect(vendorScopeOf('xAI')).toBe('vendor:xai');
    expect(vendorScopeOf('Z.ai')).toBe('vendor:z-ai');
    expect(vendorScopeOf('claude')).toBe('vendor:claude');
  });

  it('[ADHO-18] a vendor name with no usable character gets the fallback and a long name is cut to 40 characters (invalid, exceptional)', () => {
    expect(vendorScopeOf('')).toBe('vendor:unknown');
    expect(vendorScopeOf('...')).toBe('vendor:unknown');
    expect(vendorScopeOf(' Zhipu AI / GLM ')).toBe('vendor:zhipu-ai-glm');
    expect(vendorScopeOf('A'.repeat(90))).toBe(`vendor:${'a'.repeat(40)}`);
    expect(vendorScopeOf('x; rm -rf /')).toBe('vendor:x-rm-rf');
  });

  it('[ADHO-19] vendorHeld finds a hold by the vendor name in any letter case and does not mix vendors (valid)', () => {
    const held = started([], { scope: vendorScopeOf('Anthropic'), cause: 'provider-limited' });
    expect(vendorHeld(held, 'Anthropic')).toBe(true);
    expect(vendorHeld(held, 'anthropic')).toBe(true);
    expect(vendorHeld(held, 'OpenAI')).toBe(false);
  });

  it('[ADHO-20] the evidence keeps no installation token of the long form with dots (exceptional)', () => {
    const token = ['ghs', `11_eyJhbGciOi.${'aB-9'.repeat(8)}.${'c_D-'.repeat(8)}`].join('_');
    const kept = boundedEvidence(`refused ${token} here`);
    expect(kept).toContain('refused ');
    for (const piece of token.split('.')) expect(kept).not.toContain(piece);
  });

  it('[ADHO-21] sessionErrored is true only for a run with the time of its error (valid, invalid, exceptional)', () => {
    expect(sessionErrored({ lastWorkingAt: '2026-12-22T10:00:00.000Z' })).toBe(true);
    expect(sessionErrored({ lastWorkingAt: null })).toBe(false);
    expect(sessionErrored(null)).toBe(false);
  });
});
