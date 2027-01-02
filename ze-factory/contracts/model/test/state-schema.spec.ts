import { describe, expect, it } from '@rstest/core';
import { vendorScopeOf } from '../src/hold-record.ts';
import { isDirectorState, withoutBadHolds } from '../src/state-schema.ts';

const HOLD = {
  scope: 'slot:mbp-worker-1',
  cause: 'start-screen',
  since: '2026-12-22T10:00:00.000Z',
  attempt: 1,
  nextProbeAt: '2026-12-22T10:30:00.000Z',
  probing: false,
  evidence: 'a screen',
  escalatedAt: null,
};

const BASE = {
  version: 4,
  repository: 'o/r',
  mainClone: '/m',
  baseRef: 'main',
  login: 'l',
  machine: 'mac',
  prefix: 'p',
  startId: 's',
  startedAt: '2026-12-21T10:00:00Z',
  startSha: 'a',
  coreId: null,
  caps: { only: null, maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
  counters: { runs: 0, prsOpened: 0, failedAt: [] },
  cooldowns: [],
  hold: null,
  sweepLog: { issue: 0, startCommentId: null, endCommentId: null },
  slots: [],
};

const SLOT = {
  slot: 'mbp-worker-1',
  agentId: 'octo/mbp/mbp-worker-1',
  role: 'worker',
  harness: 'claude',
  model: 'claude-opus-5',
  vendor: 'Anthropic',
  terminal: null,
  session: { state: 'cleared', clearedAt: null, startedIn: null, lastTryAt: null },
  phase: 'free',
  run: null,
  nextPickAt: null,
  runsDone: 0,
  failedInRow: 0,
  stuckInRow: 0,
};

function stateWith(holds: readonly unknown[]): unknown {
  return { ...BASE, holds };
}

describe('state schema: unit tests generated from this BDD description: Given a state file with hold records, When the runner reads it back after a restart, Then the scope that the runner writes for a vendor hold is always valid, a hold record that is broken is dropped and named so that the rest of the state stays readable, and a value that is no state is left as it is', () => {
  it('[ADSV-01] the vendor scope that the runner writes for each vendor of models.md passes the schema (valid)', () => {
    for (const vendor of ['Anthropic', 'OpenAI', 'xAI', 'Z.ai', 'claude', '']) {
      const state = stateWith([
        { ...HOLD, scope: vendorScopeOf(vendor), cause: 'provider-limited' },
      ]);
      expect([vendor, isDirectorState(state)]).toStrictEqual([vendor, true]);
    }
  });

  it('[ADSV-02] a scope with a capital letter or a dot after vendor: still reads, so a file of an older start is not refused (valid)', () => {
    for (const scope of ['vendor:Anthropic', 'vendor:Z.ai']) {
      const state = stateWith([{ ...HOLD, scope, cause: 'provider-limited' }]);
      expect([scope, isDirectorState(state)]).toStrictEqual([scope, true]);
    }
  });

  it('[ADSV-03] an empty vendor, a vendor with a space or a slash and a vendor of 41 characters do not pass (invalid)', () => {
    for (const scope of ['vendor:', 'vendor:a b', 'vendor:a/b', `vendor:${'a'.repeat(41)}`]) {
      const state = stateWith([{ ...HOLD, scope, cause: 'provider-limited' }]);
      expect([scope, isDirectorState(state)]).toStrictEqual([scope, false]);
    }
  });

  it('[ADSV-04] a hold record that is broken is dropped with its place and its problem, and the good records stay (valid, invalid)', () => {
    const good = { ...HOLD, scope: 'runner', cause: 'tracker-down' };
    const repaired = withoutBadHolds(
      stateWith([good, { ...HOLD, scope: 'machine' }, { ...HOLD, attempt: 'two' }, 7, good]),
    );
    expect(repaired.dropped).toHaveLength(3);
    expect(repaired.dropped.map((line) => line.slice(0, 8))).toStrictEqual([
      'holds/1:',
      'holds/2:',
      'holds/3:',
    ]);
    expect(isDirectorState(repaired.value)).toBe(true);
    expect(isDirectorState(stateWith([good, { ...HOLD, scope: 'machine' }]))).toBe(false);
  });

  it('[ADSV-05] a state whose holds are all valid comes back as the same object with nothing dropped (valid)', () => {
    const state = stateWith([HOLD]);
    const repaired = withoutBadHolds(state);
    expect(repaired.value).toBe(state);
    expect(repaired.dropped).toStrictEqual([]);
  });

  it('[ADSV-06] a value that is no state, or has no hold list, is left as it is and the other fields still decide (exceptional)', () => {
    for (const value of [
      undefined,
      null,
      'text',
      4,
      [],
      [1, 2],
      {},
      { holds: 'x' },
      { holds: null },
    ]) {
      const repaired = withoutBadHolds(value);
      expect(repaired.value).toBe(value);
      expect(repaired.dropped).toStrictEqual([]);
    }
    const broken = withoutBadHolds({ ...BASE, runs: 1, holds: [{ nope: true }], slots: 'x' });
    expect(broken.dropped).toHaveLength(1);
    expect(isDirectorState(broken.value)).toBe(false);
  });

  it('[ADSV-07] a slot with and without the causes of its failed runs reads, and a cause that is no text does not (valid, invalid)', () => {
    const withSlot = (patch: object): unknown => ({ ...BASE, slots: [{ ...SLOT, ...patch }] });
    expect(isDirectorState(withSlot({}))).toBe(true);
    expect(isDirectorState(withSlot({ failedCauses: ['a'], repeatedCause: 'a' }))).toBe(true);
    expect(isDirectorState(withSlot({ failedCauses: [], repeatedCause: null }))).toBe(true);
    expect(isDirectorState(withSlot({ failedCauses: [3] }))).toBe(false);
  });

  it('[ADSV-08] a slot reads with the role of any well-formed job, also of a job that this build does not know, and not with a malformed role (valid, invalid)', () => {
    const withRole = (role: unknown): unknown => ({ ...BASE, slots: [{ ...SLOT, role }] });
    for (const role of ['worker', 'triage', 'main-care', 'gone-job']) {
      expect(isDirectorState(withRole(role))).toBe(true);
    }
    for (const role of ['', 'Triage', 'a b', '-a', 'a'.repeat(21), 7, null]) {
      expect(isDirectorState(withRole(role))).toBe(false);
    }
  });
});
