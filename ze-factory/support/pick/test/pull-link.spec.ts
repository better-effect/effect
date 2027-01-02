import { describe, expect, it } from '@rstest/core';
import { pullLinkOf } from '../src/pull-link.ts';
import { NO_TRUSTED_LOGINS } from '../src/acting-login.ts';
import { PULL_FIELDS, toPull } from '../src/tracker-rows.ts';

const OPEN = new Set([7, 5274]);
const isOpen = (issue: number): boolean => OPEN.has(issue);

const row = {
  number: 9,
  draft: false,
  branch: 'issue-7',
  sha: 'a',
  body: 'Closes #7',
  labels: [],
  updated_at: '2026-12-21T10:00:00Z',
  login: 'octo',
  author_association: 'OWNER',
  head_repo: 'o/r',
};

describe('how a PR is linked to its issue: unit tests generated from this BDD description: Given the body of a PR and the open issues, When the link is read, Then a closing line gives the issue as open or closed, another form of a closing word gives other-form, and no closing word outside of code gives no-issue, and a row of the board holds the base of the PR', () => {
  it('[PLK-01] Closes #7 gives linked for an open issue and not-open for a closed one (valid)', () => {
    expect(pullLinkOf('Closes #7', isOpen)).toStrictEqual({ kind: 'linked', issue: 7 });
    expect(pullLinkOf('Closes #2910', isOpen)).toStrictEqual({ kind: 'not-open', issue: 2910 });
  });

  it('[PLK-02] a closing word in another form gives other-form with the numbers (invalid)', () => {
    expect(pullLinkOf('Closes #5274. Refs #5273.', isOpen)).toStrictEqual({
      kind: 'other-form',
      issues: [5274],
    });
    expect(pullLinkOf('Text\nCloses #5\nCloses #6', isOpen)).toStrictEqual({
      kind: 'other-form',
      issues: [5, 6],
    });
    expect(pullLinkOf('Closes: #12', isOpen)).toStrictEqual({
      kind: 'other-form',
      issues: [12],
    });
    const words = [
      'close',
      'closed',
      'fix',
      'fixes',
      'fixed',
      'resolve',
      'resolves',
      'resolved',
      'Resolves',
    ];
    for (const word of words) {
      expect(pullLinkOf(`${word} #7`, isOpen)).toStrictEqual({
        kind: 'other-form',
        issues: [7],
      });
    }
    const listed = pullLinkOf('fixes #3 and #4', isOpen);
    expect(listed.kind).toBe('other-form');
    expect(listed.kind === 'other-form' ? listed.issues[0] : undefined).toBe(3);
  });

  it('[PLK-03] See #7, a closing line in a code block and an empty body give no-issue (invalid)', () => {
    for (const body of ['See #7', 'Text\n```\nCloses #7\n```\n', '']) {
      expect(pullLinkOf(body, isOpen)).toStrictEqual({ kind: 'no-issue' });
    }
  });

  it('[PLK-04] toPull gives baseBranch for a row with a base and leaves it out for a row with none (valid, exceptional)', () => {
    expect(toPull({ ...row, base: 'release' }, NO_TRUSTED_LOGINS, 'o/r').baseBranch).toBe(
      'release',
    );
    expect('baseBranch' in toPull(row, NO_TRUSTED_LOGINS, 'o/r')).toBe(false);
    expect('baseBranch' in toPull({ ...row, base: '' }, NO_TRUSTED_LOGINS, 'o/r')).toBe(false);
  });

  it('[PLK-05] the board asks GitHub for the base of each PR (valid)', () => {
    expect(PULL_FIELDS).toContain('base: .base.ref');
  });
});

describe('pull request links written in prose', () => {
  it('[PLK-06] [regression] references in alternative closing forms identify the same issue (valid)', () => {
    const url = 'https://github.com/better-effect/effect/issues/7';
    for (const body of [
      'Closes better-effect/effect#7',
      `Closes ${url}`,
      'Closes GH-7',
      `Closes [#7](${url})`,
      '**Closes** #7',
      'Closes issue #7',
      '- Closes #7',
      'Closes #7.',
      `Closes [issue](${url})`,
      'Closes [#7](#8)',
      'Closes**:__ #7',
      'Closes [[#7](#8)',
      'Closes _____/repo#7',
      'Closes GH-8/name#7',
    ]) {
      expect(pullLinkOf(body, isOpen)).toStrictEqual({ kind: 'other-form', issues: [7] });
    }
    for (const body of [
      'See #7',
      'Part of #7',
      'It encloses #7',
      'prefix #7',
      '',
      '```\nCloses #7\n```',
    ]) {
      expect(pullLinkOf(body, isOpen)).toStrictEqual({ kind: 'no-issue' });
    }
    expect(pullLinkOf('Closes #7, #8 and #9 & #7', isOpen)).toStrictEqual({
      kind: 'other-form',
      issues: [7, 8, 9],
    });
  });
  it('[PLK-07] long unfinished markup is read in a single pass (exceptional)', () => {
    for (const pattern of ['*', '[', '[](', ' ', 'Closes ', 'word ', '_']) {
      const prefix =
        new Map([
          ['*', 'Closes'],
          ['_', 'Closes '],
        ]).get(pattern) ?? '';
      const body = (prefix + pattern.repeat(Math.ceil(64000 / pattern.length))).slice(0, 64000);
      const start = performance.now();
      const link = pullLinkOf(body, isOpen);
      const elapsed = performance.now() - start;
      expect(link).toStrictEqual({ kind: 'no-issue' });
      expect(elapsed, pattern).toBeLessThan(200);
    }
  });
});
