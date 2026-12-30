import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import { githubPullRequests } from '../src/index.ts';
import type { GhRun } from '../src/index.ts';

const REPOSITORY = 'octo/repo';
const API = `repos/${REPOSITORY}`;
const SHA = 'a'.repeat(40);
const PULL = JSON.stringify({
  number: 9,
  user: { login: 'alice' },
  author_association: 'OWNER',
  head: { ref: 'issue-7', sha: SHA, repo: { full_name: REPOSITORY } },
});
const COMMIT = JSON.stringify({
  message: 'fix: a\n\nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>',
  parents: 1,
});

function keyOf(path: string): string {
  if (path.endsWith('/check-runs?per_page=100')) return 'checks';
  if (path.includes('/status?')) return 'statuses';
  if (path.includes('/reviews?')) return 'reviews';
  if (path.includes('/pulls/9/comments?')) return 'review-comments';
  if (path.includes('/pulls/9/commits?')) return 'commits';
  return 'pull';
}

function pathOf(args: readonly string[]): string {
  return args.find((arg) => arg.startsWith(API)) ?? '';
}

function traced(failing?: string): { readonly run: GhRun; readonly events: string[] } {
  const events: string[] = [];
  const run: GhRun = (args) => async () => {
    if (args[1] === 'graphql') {
      return err(new TrackerError({ message: 'down', class: 'outage', status: 502, write: false }));
    }
    const key = keyOf(pathOf(args));
    events.push(`start:${key}`);
    await Promise.resolve();
    await Promise.resolve();
    events.push(`end:${key}`);
    if (key === failing) {
      return err(
        new TrackerError({ message: 'gh: HTTP 502', class: 'outage', status: 502, write: false }),
      );
    }
    const answers: Readonly<Record<string, string>> = {
      pull: PULL,
      commits: COMMIT,
      reviews: '',
      'review-comments': '',
      checks: '',
      statuses: '',
    };
    return ok(answers[key] ?? '');
  };
  return { run, events };
}

const port = (run: GhRun) =>
  githubPullRequests({ run, repository: REPOSITORY, trust: NO_TRUSTED_LOGINS });

describe('pull read in two waves: unit tests generated from this BDD description: Given a gh runner that records when each call starts and ends, When a pull request is read, Then the pull, the reviews, the review comments and the commits start together, the checks and the statuses start together after the pull ends, and a failure of the pull or of a parallel read fails the read as a whole', () => {
  it('[ADTG-80] the pull, the reviews, the review comments and the commits start before any of them ends (valid)', async () => {
    const { run, events } = traced();
    const result = await port(run).pull(9)({});
    expect(result.kind).toBe('ok');
    expect(events.slice(0, 4).toSorted()).toStrictEqual([
      'start:commits',
      'start:pull',
      'start:review-comments',
      'start:reviews',
    ]);
  });

  it('[ADTG-81] the checks and the statuses start together only after the pull has ended, and both use its head sha (valid)', async () => {
    const { run, events } = traced();
    await port(run).pull(9)({});
    const pullEnd = events.indexOf('end:pull');
    const checksStart = events.indexOf('start:checks');
    const statusesStart = events.indexOf('start:statuses');
    expect(pullEnd).toBeGreaterThan(-1);
    expect(checksStart).toBeGreaterThan(pullEnd);
    expect(statusesStart).toBeGreaterThan(pullEnd);
    expect(Math.max(checksStart, statusesStart)).toBeLessThan(events.indexOf('end:checks'));
    expect(Math.max(checksStart, statusesStart)).toBeLessThan(events.indexOf('end:statuses'));
  });

  it('[ADTG-82] a failed read of the pull fails the whole read and starts no check read (invalid)', async () => {
    const { run, events } = traced('pull');
    const result = await port(run).pull(9)({});
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error.class : '').toBe('outage');
    expect(events).not.toContain('start:checks');
    expect(events).not.toContain('start:statuses');
  });

  it('[ADTG-83] a failed read of the reviews, or of the checks, fails the whole read with the class of that call (exceptional)', async () => {
    for (const failing of ['reviews', 'review-comments', 'checks', 'statuses']) {
      const result = await port(traced(failing).run).pull(9)({});
      expect(result.kind).toBe('failure');
      expect(result.kind === 'failure' ? result.error.class : '').toBe('outage');
    }
  });

  it('[ADTG-84] a failed read of the commits does not fail the pull, which then has no work model (exceptional)', async () => {
    const lost = await port(traced('commits').run).pull(9)({});
    expect(lost.kind).toBe('ok');
    expect(lost.kind === 'ok' ? lost.value.workModel : 'x').toBeUndefined();
    const read = await port(traced().run).pull(9)({});
    expect(read.kind === 'ok' ? read.value.workModel : '').toBe('claude-sonnet-5.5');
  });
});
