import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { trackerPort } from '../src/index.ts';

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);

function portOf(rows: readonly object[]) {
  const seen: string[] = [];
  const port = trackerPort({
    repository: 'octo/repo',
    trustedLogins: [],
    command: ['gh'],
    remoteRefs: () => async () => Promise.resolve(ok([])),
    bodyFolder: '/bodies',
    exec: ({ args }) => {
      seen.push(args.join(' '));
      const stdout = rows.map((row) => `${JSON.stringify(row)}\n`).join('');
      return async () => Promise.resolve(ok({ code: 0, stdout, stderr: '' }));
    },
  });
  return { port, seen };
}

const row = (over: object = {}) => ({
  id: 1,
  head_branch: `gh-readonly-queue/main/pr-12-${BASE}`,
  head_sha: HEAD,
  status: 'completed',
  conclusion: 'failure',
  created_at: '2026-12-27T08:00:00Z',
  updated_at: '2026-12-27T08:10:00Z',
  ...over,
});

const SINCE = '2026-12-26T00:00:00Z';

describe('runs of the merge groups: unit tests generated from this BDD description: Given an in-memory gh that answers the run list, When the adapter reads the runs since a time, Then each run of a queue branch gives its pull request, its base and its state', () => {
  it('[ADTG-5264-1] rows decode to pull requests, bases and states (valid)', async () => {
    const rows = [
      row(),
      row({ id: 2, conclusion: 'success' }),
      row({ id: 3, status: 'in_progress', conclusion: null }),
      row({ id: 4, conclusion: 'timed_out' }),
      row({ id: 5, conclusion: 'cancelled' }),
    ];
    const { port, seen } = portOf(rows);
    const done = await port.mergeGroupRuns(SINCE)({});
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain('--paginate');
    expect(seen[0]).toMatch(
      /repos\/octo\/repo\/actions\/runs\?event=merge_group&per_page=100&created=%3E%3D2026-12-26T00(?::|%3A)00(?::|%3A)00Z( |$)/u,
    );
    const runs = done.kind === 'ok' ? done.value : [];
    expect(runs.map(({ state }) => state)).toStrictEqual([
      'failed',
      'passed',
      'running',
      'failed',
      'cancelled',
    ]);
    expect(runs[0]).toStrictEqual({
      id: 1,
      pull: 12,
      baseSha: BASE,
      headSha: HEAD,
      state: 'failed',
      startedAt: '2026-12-27T08:00:00Z',
      endedAt: '2026-12-27T08:10:00Z',
    });
  });

  it('[ADTG-5264-2] a text that is no time makes no call (invalid)', async () => {
    const { port, seen } = portOf([]);
    const done = await port.mergeGroupRuns('yesterday & all')({});
    expect([done.kind, seen]).toStrictEqual(['failure', []]);
  });

  it('[ADTG-5264-3] a branch of another form is left out (invalid)', async () => {
    const done = await portOf([row({ head_branch: 'main' })]).port.mergeGroupRuns(SINCE)({});
    expect(done.kind === 'ok' ? done.value : done.kind).toStrictEqual([]);
  });

  it('[ADTG-5264-4] a row with no head is unreadable (invalid)', async () => {
    const done = await portOf([row({ head_sha: undefined })]).port.mergeGroupRuns(SINCE)({});
    expect(done.kind === 'failure' ? done.error.class : done.kind).toBe('unrecognized');
  });

  it('[ADTG-5264-5] [regression] groupRuns sends the same call as before (valid)', async () => {
    const { port, seen } = portOf([]);
    await port.groupRuns(12, '2026-12-27T08:00:00Z')({});
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain(
      'api repos/octo/repo/actions/runs?event=merge_group&per_page=100&created=%3C%3D2026-12-27T08%3A00%3A00Z --jq',
    );
  });
});
