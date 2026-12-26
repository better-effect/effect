import { describe, expect, it } from '@rstest/core';
import { toComment, toCreatedIssue, toPull, toReview } from '../src/airlocks/tracker-decode.ts';

const TRUST = Object.freeze({ trustedLogins: Object.freeze(['Bot-One']) });
const NOBODY = Object.freeze({ trustedLogins: Object.freeze([]) });

function commentRow(login: string | undefined, association: string | undefined): unknown {
  return {
    id: 5,
    html_url: 'https://github.test/c/5',
    ...(login === undefined ? {} : { user: { login } }),
    ...(association === undefined ? {} : { author_association: association }),
    created_at: '2026-12-18T10:00:00Z',
    updated_at: '2026-12-18T10:05:00Z',
    body: 'CLAIM',
  };
}

function wholeComment(author: string, trusted: boolean, association: string): unknown {
  return {
    id: 5,
    url: 'https://github.test/c/5',
    author,
    createdAt: '2026-12-18T10:00:00Z',
    updatedAt: '2026-12-18T10:05:00Z',
    body: 'CLAIM',
    trusted,
    association,
  };
}

function pullRow(extra: Readonly<Record<string, unknown>>): unknown {
  return {
    number: 9,
    title: 'T',
    html_url: 'https://github.test/pull/9',
    body: 'Closes #7',
    draft: false,
    state: 'open',
    merged: false,
    mergeable: true,
    mergeable_state: 'clean',
    head: { ref: 'issue-7', sha: 'a'.repeat(40), repo: { full_name: 'octo/repo' } },
    ...extra,
  };
}

describe('author-decode: unit tests generated from this BDD description: Given the rows of a comment, a review and a pull request from GitHub and the trusted logins of the config, When the adapter decodes them, Then each record says whether its author is trusted by the association OWNER, MEMBER or COLLABORATOR or by a listed login in any case, an author with no user or no association is untrusted, and a pull names its head repository', () => {
  it('[ADTG-30] toComment sets trusted for OWNER, MEMBER and COLLABORATOR and for a login of trustedLogins in another case (valid)', () => {
    expect(toComment(commentRow('alice', 'OWNER'), NOBODY)).toStrictEqual(
      wholeComment('alice', true, 'OWNER'),
    );
    expect(toComment(commentRow('bob', 'MEMBER'), NOBODY)).toStrictEqual(
      wholeComment('bob', true, 'MEMBER'),
    );
    expect(toComment(commentRow('carol', 'COLLABORATOR'), NOBODY)).toStrictEqual(
      wholeComment('carol', true, 'COLLABORATOR'),
    );
    expect(toComment(commentRow('bot-one', 'NONE'), TRUST)).toStrictEqual(
      wholeComment('bot-one', true, 'NONE'),
    );
  });

  it('[ADTG-31] toComment sets trusted false for NONE, CONTRIBUTOR, FIRST_TIME_CONTRIBUTOR and a missing association (invalid)', () => {
    for (const association of ['NONE', 'CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', undefined]) {
      expect(toComment(commentRow('mallory', association), TRUST)).toStrictEqual(
        wholeComment('mallory', false, association ?? 'NONE'),
      );
    }
  });

  it('[ADTG-32] toReview and toPull set trusted by the same rule, and toPull names the head repository (valid)', () => {
    const review = {
      id: 3,
      user: { login: 'alice' },
      author_association: 'MEMBER',
      state: 'APPROVED',
      commit_id: 'abc',
      body: 'ok',
      submitted_at: '2026-12-18T11:00:00Z',
      html_url: 'https://github.test/r/3',
    };
    const wholeReview = {
      id: 3,
      author: 'alice',
      state: 'APPROVED',
      commitId: 'abc',
      body: 'ok',
      submittedAt: '2026-12-18T11:00:00Z',
      url: 'https://github.test/r/3',
    };
    expect(toReview(review, NOBODY)).toStrictEqual({
      ...wholeReview,
      trusted: true,
      association: 'MEMBER',
    });
    expect(toReview({ ...review, author_association: 'NONE' }, NOBODY)).toStrictEqual({
      ...wholeReview,
      trusted: false,
      association: 'NONE',
    });
    expect(
      toPull(pullRow({ user: { login: 'bot-one' }, author_association: 'NONE' }), TRUST),
    ).toStrictEqual({
      number: 9,
      title: 'T',
      url: 'https://github.test/pull/9',
      body: 'Closes #7',
      draft: false,
      state: 'open',
      mergeable: 'true',
      mergeState: 'clean',
      branch: 'issue-7',
      headSha: 'a'.repeat(40),
      headRepository: 'octo/repo',
      trusted: true,
    });
    expect(
      toPull(pullRow({ user: { login: 'eve' }, author_association: 'NONE' }), TRUST)?.trusted,
    ).toBe(false);
  });

  it('[ADTG-33] a row with no user is untrusted with an empty author, and a pull with no head repository names an empty one (exceptional)', () => {
    expect(toComment(commentRow(undefined, 'OWNER'), TRUST)).toStrictEqual(
      wholeComment('', false, 'OWNER'),
    );
    expect(toReview({ id: 4, author_association: 'OWNER' }, TRUST)?.trusted).toBe(false);
    const forkless = pullRow({
      user: { login: 'alice' },
      author_association: 'OWNER',
      head: { ref: 'issue-7', sha: 'b'.repeat(40), repo: null },
    });
    expect(toPull(forkless, NOBODY)?.headRepository).toBe('');
    expect(toPull(forkless, NOBODY)?.trusted).toBe(true);
    expect(toPull(pullRow({ head: { ref: 'x', sha: 'c'.repeat(40) } }), NOBODY)).toStrictEqual(
      expect.objectContaining({ headRepository: '', trusted: false }),
    );
  });

  it('[ADTG-34] toPull carries mergedAt of a merged pull, and leaves it out for an open pull and for a null time (valid, exceptional)', () => {
    const merged = toPull(
      pullRow({
        merged: true,
        state: 'closed',
        merged_at: '2026-12-22T10:00:00Z',
        closed_at: '2026-12-22T10:00:00Z',
      }),
      NOBODY,
    );
    expect(merged?.state).toBe('merged');
    expect(merged?.mergedAt).toBe('2026-12-22T10:00:00Z');
    expect(merged?.closedAt).toBe('2026-12-22T10:00:00Z');
    expect(toPull(pullRow({}), NOBODY)).not.toHaveProperty('closedAt');
    expect(toPull(pullRow({}), NOBODY)).not.toHaveProperty('mergedAt');
    expect(toPull(pullRow({ merged_at: null }), NOBODY)).not.toHaveProperty('mergedAt');
  });

  it('[ADTG-35] toCreatedIssue keeps the number, title, state, body and creation time, and a row with no time or number is no issue (valid, invalid)', () => {
    const row = {
      number: 5,
      title: 'T',
      state: 'closed',
      body: 'The body.',
      created_at: '2026-12-18T10:00:00Z',
    };
    expect(toCreatedIssue(row)).toStrictEqual({
      number: 5,
      title: 'T',
      state: 'closed',
      body: 'The body.',
      createdAt: '2026-12-18T10:00:00Z',
    });
    expect(toCreatedIssue({ ...row, state: 'open' })?.state).toBe('open');
    expect(toCreatedIssue({ ...row, body: null })?.body).toBe('');
    expect(toCreatedIssue({ number: 5, title: 'T' })).toBeUndefined();
    expect(toCreatedIssue({ title: 'T', created_at: row.created_at })).toBeUndefined();
    expect(toCreatedIssue('text')).toBeUndefined();
  });
});
