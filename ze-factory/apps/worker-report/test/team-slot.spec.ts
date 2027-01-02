import { describe, expect, it } from '@rstest/core';
import { TEAM_SLOT, teamSlotPattern } from '../src/cost.ts';

describe('team slot of the cost report: unit tests generated from this BDD description: Given the slot name of a session, When the cost report sorts the usage, Then the slot of each single job (polish, heal, triage) and of the desk is a team slot with or without a machine prefix, and a worker slot, a name that only holds a job word, and an unknown job are no team slot', () => {
  it('[TSL-01] each job slot and the desk, with or without a prefix, is a team slot (valid)', () => {
    for (const job of ['polish', 'heal', 'triage', 'desk']) {
      expect(TEAM_SLOT.test(job)).toBe(true);
      expect(TEAM_SLOT.test(`mbp-${job}`)).toBe(true);
      expect(TEAM_SLOT.test(`mbp2-${job}`)).toBe(true);
    }
  });

  it('[TSL-02] a worker slot, a name with the job word inside, a double prefix and an unknown job are no team slot (invalid)', () => {
    for (const name of [
      'mbp-worker-1',
      'mbp-sweep',
      'mbp-watch',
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
});

it('escapes only the whole numeric worker name in a job slot', () => {
  const pattern = teamSlotPattern(['worker-1', 'worker-12', 'worker-1a', 'my-worker-1']);
  for (const name of [
    'worker-1',
    'mbp-worker_1',
    'mbp-worker_12',
    'mbp-worker-1a',
    'mbp-my-worker-1',
  ])
    expect(pattern.test(name), name).toBe(true);
  expect(pattern.test('my-worker-1')).toBe(false);
  expect(pattern.test('mbp-worker-1')).toBe(false);
  expect(pattern.test('mbp-worker-12')).toBe(false);
});
