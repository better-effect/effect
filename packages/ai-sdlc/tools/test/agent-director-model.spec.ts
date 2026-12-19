import { describe, expect, it } from '@rstest/core';
import {
  agentIDOf,
  HERDR_TESTED_VERSION,
  homeOf,
  HOME_FOLDER,
  HOME_VARIABLE,
  leaseUntilOf,
  runFolderOf,
  runIDOf,
  SLOT_NAME_PATTERN,
  stampOf,
  startIDOf,
} from '../agent-director/src/model.ts';

const TEN_OCLOCK = Date.UTC(2026, 11, 18, 10, 0, 0);

describe('model: unit tests generated from this BDD description: Given a login, a machine, a slot and a time, When the ids, the lease and the home are made, Then they have the forms of §A9 and #3565, and the home variable wins only when it is not blank', () => {
  it('[ADM-01] the run id is the agent id, an at sign and the UTC stamp', () => {
    const agent = agentIDOf('octo', 'mbp', 'mbp-worker-1');
    expect(runIDOf(agent, TEN_OCLOCK)).toBe('octo/mbp/mbp-worker-1@20261218T100000Z');
  });

  it('[ADM-02] the start id has the login, the machine and the stamp', () => {
    expect(startIDOf('octo', 'mbp', TEN_OCLOCK)).toBe('octo/mbp@20261218T100000Z');
  });

  it('[ADM-03] the run folder splits the run id at each slash', () => {
    const folder = runFolderOf('/repo/.git', 'scratch', 'octo/mbp/mbp-worker-1@20261218T100000Z');
    expect(folder).toBe('/repo/.git/scratch/octo/mbp/mbp-worker-1@20261218T100000Z');
  });

  it('[ADM-04] the home variable wins when it holds a value', () => {
    expect(homeOf({ [HOME_VARIABLE]: '/data/director' }, '/home/octo')).toBe('/data/director');
  });

  it('[ADM-05] a blank home variable counts as unset', () => {
    expect(homeOf({ [HOME_VARIABLE]: '   ' }, '/home/octo')).toBe(`/home/octo/${HOME_FOLDER}`);
    expect(homeOf({}, '/home/octo')).toBe(`/home/octo/${HOME_FOLDER}`);
  });

  it('[ADM-06] a time with milliseconds is cut in the stamp and the lease', () => {
    expect(stampOf(TEN_OCLOCK + 987)).toBe('20261218T100000Z');
    expect(leaseUntilOf(TEN_OCLOCK + 987, 0)).toBe('2026-12-18T10:00:00Z');
  });

  it('[ADM-07] the slot name pattern refuses a capital letter and 33 characters', () => {
    expect(SLOT_NAME_PATTERN.test('mbp-worker_1')).toBe(true);
    expect(SLOT_NAME_PATTERN.test('Team_1')).toBe(false);
    expect(SLOT_NAME_PATTERN.test(`a${'b'.repeat(32)}`)).toBe(false);
    expect(SLOT_NAME_PATTERN.test(`a${'b'.repeat(31)}`)).toBe(true);
  });

  it('[ADM-08] the lease ends the lease time after the given time, in UTC without milliseconds', () => {
    expect(leaseUntilOf(TEN_OCLOCK, 1_800_000)).toBe('2026-12-18T10:30:00Z');
  });

  it('[ADM-20] the tested Herdr version is the 0.9.5 that the live check of phase 3a ran against', () => {
    expect(HERDR_TESTED_VERSION).toBe('0.9.5');
  });
});
