import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { trackerPort } from '../src/index.ts';

const row = (over: object = {}) => ({
  number: 7,
  title: 'Issue 7',
  body: 'text',
  state: 'open',
  user: { login: 'octo' },
  author_association: 'MEMBER',
  ...over,
});

async function standingOf(issue: object, actsFor: Readonly<Record<string, string>> = {}) {
  const port = trackerPort({
    repository: 'octo/repo',
    trustedLogins: [],
    actsFor,
    command: ['gh'],
    remoteRefs: () => async () => Promise.resolve(ok([])),
    bodyFolder: '/bodies',
    exec: () => async () =>
      Promise.resolve(ok({ code: 0, stdout: JSON.stringify(issue), stderr: '' })),
  });
  return port.issueStanding(7)({});
}

const read = async (issue: object, actsFor?: Readonly<Record<string, string>>) => {
  const done = await standingOf(issue, actsFor);
  return done.kind === 'ok' ? done.value : undefined;
};

const bot = row({ user: { login: 'ze-factory[bot]' }, author_association: 'NONE' });

describe('issue standing: unit tests generated from this BDD description: Given the answer of gh for one issue, When the adapter reads how it stands, Then it says whether it is open or reopened and whether its author is trusted', () => {
  it('[ADTG-5265-1] a member, a collaborator and an owner are trusted (valid)', async () => {
    for (const association of ['MEMBER', 'COLLABORATOR', 'OWNER']) {
      expect(await read(row({ author_association: association }))).toStrictEqual({
        open: true,
        reopened: false,
        author: 'octo',
        trusted: true,
      });
    }
  });

  it('[ADTG-5265-2] a bot with the association NONE is trusted through actsFor, and not without that entry (valid, invalid)', async () => {
    expect((await read(bot, { 'ze-factory[bot]': 'octo' }))?.trusted).toBe(true);
    expect((await read(bot))?.trusted).toBe(false);
  });

  it('[ADTG-5265-3] NONE and CONTRIBUTOR with another login are not trusted (invalid)', async () => {
    for (const association of ['NONE', 'CONTRIBUTOR']) {
      expect((await read(row({ author_association: association })))?.trusted).toBe(false);
    }
  });

  it('[ADTG-5265-4] a row with no user is unreadable (exceptional)', async () => {
    const done = await standingOf(row({ user: null }));
    expect(done.kind).toBe('failure');
  });

  it('[ADTG-5265-5] state_reason reopened gives reopened, and null, completed and a missing field do not (valid, invalid)', async () => {
    expect((await read(row({ state_reason: 'reopened' })))?.reopened).toBe(true);
    for (const state_reason of [null, 'completed', undefined]) {
      expect((await read(row({ state_reason })))?.reopened).toBe(false);
    }
  });
});
