import { describe, expect, it } from '@rstest/core';
import { TEAM_SLOT, teamSlotPattern } from '../src/cost.ts';

describe('team slot of the cost report: unit tests generated from this BDD description: Given the slot name of a session, When the cost report sorts the usage, Then the slot of each single job (sweep, watch, polish, heal, triage) and of the desk is a team slot with or without a machine prefix, and a worker slot, a name that only holds a job word, and an unknown job are no team slot', () => {
  it('[TSL-01] each job slot and the desk, with or without a prefix, is a team slot (valid)', () => {
    for (const job of ['sweep', 'watch', 'polish', 'heal', 'triage', 'desk']) {
      expect(TEAM_SLOT.test(job)).toBe(true);
      expect(TEAM_SLOT.test(`mbp-${job}`)).toBe(true);
      expect(TEAM_SLOT.test(`mbp2-${job}`)).toBe(true);
    }
  });

  it('[TSL-02] a worker slot, a name with the job word inside, a double prefix and an unknown job are no team slot (invalid)', () => {
    for (const name of [
      'mbp-worker-1',
      'mbp-triage-2',
      'mbp-triaged',
      'a-b-triage',
      'mbp-sort',
      'triages',
      '',
    ]) {
      expect(TEAM_SLOT.test(name)).toBe(false);
    }
  });

  it('[TSL-03] an upper case name and a name with a space are no team slot (exceptional)', () => {
    for (const name of ['MBP-triage', 'mbp-Triage', 'mbp triage', 'mbp-triage ']) {
      expect(TEAM_SLOT.test(name)).toBe(false);
    }
  });

  it('[TSL-5378-1] a registered job that holds the worker word has a team slot, and a real worker slot is none (valid, invalid)', () => {
    const pattern = teamSlotPattern(['worker-1', 'worker-12', 'worker-1a', 'my-worker-1']);
    const sorted = (names: readonly string[]) => names.map((name) => [name, pattern.test(name)]);
    expect(
      sorted([
        'worker-1',
        'mbp-worker_1',
        'mbp-worker_12',
        'mbp-worker-1a',
        'mbp-my-worker-1',
        'my-worker-1',
        'mbp-worker-1',
        'mbp-worker-12',
      ]),
    ).toStrictEqual([
      ['worker-1', true],
      ['mbp-worker_1', true],
      ['mbp-worker_12', true],
      ['mbp-worker-1a', true],
      ['mbp-my-worker-1', true],
      ['my-worker-1', false],
      ['mbp-worker-1', false],
      ['mbp-worker-12', false],
    ]);
  });
});
