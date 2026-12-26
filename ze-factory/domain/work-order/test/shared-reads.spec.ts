import { fakeClock, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { TrackerMethods } from '@better-effect/zf-ports';
import {
  fakeTracker,
  sampleIssue,
  sampleSnapshot,
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import { check, pullOf, valueOf } from '@better-effect/zf-process-rules/testkit';
import { gatherIssue, gatherPull } from '../src/gather-reads.ts';
import { linkedIssuesText } from '../src/linked-issues.ts';
import { readSnapshot } from '../src/snapshot.ts';
import type { SnapshotInput } from '../src/snapshot.ts';

function viewed(failing?: 'issue' | 'pull') {
  const fake = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [sampleIssue({ number: 12 }), sampleIssue({ number: 30 })],
      comments: {},
    },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
  const seen: string[] = [];
  const marked = <A>(name: string, made: () => A): A => {
    seen.push(name);
    if (name === failing) fake.failNext(failing, 'outage');
    return made();
  };
  const shared: TrackerMethods = {
    ...fake,
    issue: (n) => marked('issue', () => fake.issue(n)),
    comments: (n, since) => marked('comments', () => fake.comments(n, since)),
    dependencies: (n) => marked('dependencies', () => fake.dependencies(n)),
    pull: (n) => marked('pull', () => fake.pull(n)),
    pullComments: (n) => marked('pullComments', () => fake.pullComments(n)),
  };
  return { tracker: { ...fake, shared }, seen };
}

const INPUT: SnapshotInput = {
  issue: 12,
  pull: undefined,
  state: 'green',
  claimRefs: [],
  now: SAMPLE_TIME,
};

describe('the shared view of the work order reads: unit tests generated from this BDD description: Given a tracker port that carries a shared view, When the work order reads its snapshot, its linked issues and the issues and pulls of an input request, Then each of these reads goes through the shared view, and a failed shared read is recorded as before', () => {
  it('[SHR-11] the snapshot of the order reads the issue, its comments and its dependencies through the shared view (valid)', async () => {
    const { tracker, seen } = viewed();
    valueOf(await run(readSnapshot(tracker, INPUT)));
    expect(seen.toSorted()).toStrictEqual(['comments', 'dependencies', 'issue']);
  });

  it('[SHR-12] the linked issues and an issue request read through the shared view (valid)', async () => {
    const { tracker, seen } = viewed();
    const snapshot = sampleSnapshot({ issue: sampleIssue({ number: 12, body: 'See #30.' }) });
    const text = valueOf(await run(linkedIssuesText(tracker, [], snapshot)));
    expect(text).toContain('30');
    await run(gatherIssue({ tracker }, { kind: 'issue', number: 30 }, ['a.md', 'b.md']));
    expect(seen.filter((name) => name === 'issue')).toHaveLength(2);
  });

  it('[SHR-13] a failed issue read of the shared view is asked again in the answer, and a pull request reads through it (exceptional)', async () => {
    const { tracker, seen } = viewed('issue');
    const gathered = valueOf(
      await run(gatherIssue({ tracker }, { kind: 'issue', number: 30 }, ['a.md', 'b.md'])),
    );
    expect(gathered.failed).not.toHaveLength(0);
    await run(gatherPull({ tracker }, { kind: 'pr', number: 41 }, ['p.md']));
    expect(seen).toContain('pull');
  });

  it('[SHR-90] the checks file of a pull request holds the run id of each check, or null (valid, exceptional)', async () => {
    const fake = fakeTracker(
      {
        repository: SAMPLE_REPOSITORY,
        login: 'octo',
        issues: [],
        pulls: [pullOf({ number: 41, checks: [check('a', 'failure', 9), check('b', 'success')] })],
      },
      fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
    );
    const names = ['p.md', 'c.json', 'r.json', 'i.json', 'checks.json'];
    const { files } = valueOf(
      await run(gatherPull({ tracker: fake }, { kind: 'pr', number: 41 }, names)),
    );
    const checks: unknown = JSON.parse(files.at(-1)?.text ?? '[]');
    expect(checks).toMatchObject([
      { name: 'a', runId: 9 },
      { name: 'b', runId: null },
    ]);
  });
});
