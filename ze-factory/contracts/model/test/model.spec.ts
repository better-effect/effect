import { describe, expect, it } from '@rstest/core';
import {
  agentIDOf,
  endedText,
  homeOf,
  leaseUntilOf,
  instanceIDOf,
  isRunID,
  jobFolderOf,
  jobsRootOf,
  privateFolderOf,
  privateRootOf,
  runFolderOf,
  runIDOfFolder,
  runIDOf,
  stampOf,
  startIDOf,
} from '../src/model.ts';
import { HOME_FOLDER, HOME_VARIABLE, SLOT_NAME_PATTERN } from '../src/constants.ts';
import { INDEPENDENCE_LEVELS, isIndependence } from '../src/independence.ts';
import { isDirectorState } from '../src/state-schema.ts';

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

  it('[ADM-03c] the job folder of a run is below the job root of the home, and an empty run id gives the root (valid, invalid)', () => {
    expect(jobsRootOf('/home/octo/ad')).toBe('/home/octo/ad/jobs');
    expect(jobFolderOf('/home/octo/ad', 'octo/mbp/w@20261218T100000Z')).toBe(
      '/home/octo/ad/jobs/octo/mbp/w@20261218T100000Z',
    );
    expect(jobFolderOf('/home/octo/ad', '')).toBe('/home/octo/ad/jobs');
  });

  it('[ADM-03b] the ended text has the run id on its first line and the time on its second line, and a blank time stays a line (valid)', () => {
    expect(endedText('octo/mbp/w@20261218T100000Z', '2026-12-18T10:00:00Z')).toBe(
      'octo/mbp/w@20261218T100000Z\n2026-12-18T10:00:00Z\n',
    );
    expect(endedText('', '')).toBe('\n\n');
  });

  it('[ADM-04] the home variable wins when it holds a value', () => {
    expect(homeOf({ [HOME_VARIABLE]: '/data/director' }, '/home/octo')).toBe('/data/director');
  });

  it('[ADM-05] a blank home variable counts as unset', () => {
    expect(homeOf({ [HOME_VARIABLE]: '   ' }, '/home/octo')).toBe(`/home/octo/${HOME_FOLDER}`);
    expect(homeOf({}, '/home/octo')).toBe(`/home/octo/${HOME_FOLDER}`);
  });

  it('[RSM-56] the private folder of a run is under the home folder and splits the run id at each slash (valid)', () => {
    expect(privateRootOf('/home/octo/ad')).toBe('/home/octo/ad/runs-private');
    expect(privateFolderOf('/home/octo/ad', 'octo/mbp/w@20261218T100000Z')).toBe(
      '/home/octo/ad/runs-private/octo/mbp/w@20261218T100000Z',
    );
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

  it('[ADM-06] the runner instance id is 16 hex digits, the same for the same home path and different for another home path (valid)', () => {
    const mine = instanceIDOf('/home/octo/.agent-director');
    expect(mine).toMatch(/^[0-9a-f]{16}$/u);
    expect(instanceIDOf('/home/octo/.agent-director')).toBe(mine);
    expect(instanceIDOf('/data/director')).not.toBe(mine);
    expect(instanceIDOf('/home/octo/.agent-director/')).not.toBe(mine);
  });

  it('[ADM-07] an empty home path still gives a well formed instance id (exceptional)', () => {
    expect(instanceIDOf('')).toMatch(/^[0-9a-f]{16}$/u);
  });

  it('[ADM-09] a run id is <login>/<machine>/<slot>@<YYYYMMDDTHHMMSSZ>, and a text with a dot segment, a missing part, a wrong stamp or another character is not one (valid, invalid)', () => {
    expect(isRunID('octo/mbp/mbp-worker-1@20261218T100000Z')).toBe(true);
    expect(isRunID(runIDOf(agentIDOf('Octo_cat-1', 'mbp', 'mbp-sweep'), TEN_OCLOCK))).toBe(true);
    for (const text of [
      '',
      '../mbp/w@20261218T100000Z',
      'octo/../w@20261218T100000Z',
      'octo/mbp/../../x@20261218T100000Z',
      'octo/mbp/w@2026121T100000Z',
      'octo/mbp/w@20261218T100000',
      'octo/mbp@20261218T100000Z',
      'octo/mbp/w/x@20261218T100000Z',
      '/octo/mbp/w@20261218T100000Z',
      'octo/mbp/w@20261218T100000Z/',
      'octo/mbp/w@20261218T100000Z\n',
      'octo/Mbp/w@20261218T100000Z',
      'octo/mbp/w x@20261218T100000Z',
    ]) {
      expect(isRunID(text)).toBe(false);
    }
  });

  it('[ADM-10] the run id of a run folder is its last three names, and a folder that does not end with a run id has none (valid, exceptional)', () => {
    expect(runIDOfFolder('/r/.git/scratch/octo/mbp/mbp-worker-1@20261218T100000Z')).toBe(
      'octo/mbp/mbp-worker-1@20261218T100000Z',
    );
    expect(runIDOfFolder('/r/scratch/octo/mbp/w@20261218T100000Z/')).toBe(
      'octo/mbp/w@20261218T100000Z',
    );
    expect(runIDOfFolder('/r/scratch/other')).toBeUndefined();
    expect(runIDOfFolder('')).toBeUndefined();
  });

  it('[ADM-20] isIndependence accepts the four levels, waived included (valid)', () => {
    expect(INDEPENDENCE_LEVELS).toEqual(['cross-vendor', 'same-vendor', 'granted', 'waived']);
    for (const level of INDEPENDENCE_LEVELS) expect(isIndependence(level)).toBe(true);
    expect(isIndependence('waived')).toBe(true);
  });

  it('[ADM-21] isIndependence refuses an unknown word, an empty text and undefined (invalid)', () => {
    expect(isIndependence('none')).toBe(false);
    expect(isIndependence('Waived')).toBe(false);
    expect(isIndependence('')).toBe(false);
    expect(isIndependence(undefined)).toBe(false);
  });

  it('[ADM-22] a state file with no holds, with holds, with environment ends and with a gate fault issue validates, and a bad scope or cause does not (valid, invalid)', () => {
    const base = {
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
    const record = {
      scope: 'slot:mbp-worker-1',
      cause: 'start-screen',
      since: '2026-12-22T10:00:00.000Z',
      attempt: 2,
      nextProbeAt: '2026-12-22T10:30:00.000Z',
      probing: false,
      evidence: 'a screen',
      escalatedAt: null,
    };
    const counters = {
      ...base.counters,
      environmentEnds: [{ at: '2026-12-22T10:00:00.000Z', cause: 'outage' }],
      gateFaultIssue: 7,
    };
    const states = [
      base,
      { ...base, holds: [] },
      { ...base, holds: [record, { ...record, scope: 'runner', cause: 'tracker-down' }] },
      { ...base, holds: [{ ...record, scope: 'vendor:openai', cause: 'provider-limited' }] },
      { ...base, counters },
    ];
    expect(states.map((state) => isDirectorState(state))).toStrictEqual(states.map(() => true));
    const bad = [
      { ...base, holds: [{ ...record, scope: 'Slot:A' }] },
      { ...base, holds: [{ ...record, scope: 'machine' }] },
      { ...base, holds: [{ ...record, cause: 'tired' }] },
      { ...base, holds: [{ ...record, attempt: 'two' }] },
      { ...base, counters: { ...counters, environmentEnds: [{ at: 1, cause: 'x' }] } },
    ];
    expect(bad.map((state) => isDirectorState(state))).toStrictEqual(bad.map(() => false));
  });
});
