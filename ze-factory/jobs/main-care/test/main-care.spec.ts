import type { CiJob } from '@better-effect/zf-ports';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isoOf } from '@better-effect/zf-model';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { boardIssue } from '@better-effect/zf-job-contract/testkit';
import { mainCareJob } from '../src/job.ts';
import {
  HOUR,
  THREE,
  filedIn,
  groupRun,
  issueOf,
  mainCareKit,
  postedIn,
  pullOf,
  sha,
  value,
} from './support/main-care-rig.ts';
import type { MainCareKit } from './support/main-care-rig.ts';

const GATE = [
  '##[group]❌ > nx run demo:lint',
  'src/own.ts:4:2 local/example missing name',
  '##[endgroup]',
].join('\n');

function job(run: number, id: number, name: string, conclusion = 'failure'): CiJob {
  return {
    id,
    headSha: sha(run),
    started: true,
    done: true,
    steps: [{ name, done: true, conclusion }],
  };
}

const pass = async (rig: MainCareKit, mayGoOn = rig.pass.mayGoOn): Promise<string> => {
  const plan = await value(mainCareJob.prepare(rig.ports, { ...rig.pass, mayGoOn }));
  return plan.kind === 'done' ? plan.summary : plan.kind;
};

const methods = (rig: MainCareKit): readonly string[] => [
  ...new Set(rig.tracker.calls.map(({ method }) => method)),
];

describe('a pass of the main-care job', () => {
  it('[QFJ-01] no failed run is done with no write and no log read (valid)', async () => {
    const rig = mainCareKit({ runs: [groupRun(1, 11, { state: 'passed' })] });
    expect(await pass(rig)).toBe('no failed queue run');
    expect(rig.logReads).toStrictEqual([]);
    expect(methods(rig)).toStrictEqual(['mergeGroupRuns']);
    expect(rig.kit.stored.value).toBeUndefined();
  });

  it('[QFJ-02] three pull requests with HVQ-206 give one issue, one comment and both counts (valid)', async () => {
    const rig = mainCareKit();
    expect(await pass(rig)).toBe(
      'read 3 failed queue runs; 3 outside their pull request; filed #14',
    );
    expect(filedIn(rig.tracker)).toHaveLength(1);
    expect(postedIn(rig.tracker)).toHaveLength(1);
  });

  it('[QFJ-03] the same pass again reads no log a second time and writes nothing (valid)', async () => {
    const rig = mainCareKit();
    await pass(rig);
    const stored = rig.kit.stored.value;
    expect(await pass(rig)).toContain('already on #14');
    expect(rig.logReads).toStrictEqual([1, 2, 3]);
    expect(rig.kit.stored.value).toBe(stored);
    expect(postedIn(rig.tracker)).toHaveLength(1);
  });

  it('[QFJ-04] an empty, an unreadable and an unknown version of the store read the logs again (exceptional)', async () => {
    for (const stored of [undefined, 'no list', { version: 2, notes: [] }]) {
      const rig = mainCareKit({ stored });
      await pass(rig);
      expect(rig.logReads).toStrictEqual([1, 2, 3]);
      expect(filedIn(rig.tracker)).toHaveLength(1);
    }
  });

  it('[QFJ-05] a pass whose time ends after the first run keeps one note and files nothing (exceptional)', async () => {
    const rig = mainCareKit();
    let asked = 0;
    const summary = await pass(rig, () => (asked += 1) === 1);
    expect(summary).toContain('the time of the pass is over');
    expect(rig.logReads).toStrictEqual([1]);
    expect(filedIn(rig.tracker)).toStrictEqual([]);
    await pass(rig);
    expect(rig.logReads).toStrictEqual([1, 2, 3]);
    expect(filedIn(rig.tracker)).toHaveLength(1);
  });

  it('[QFJ-06] one log that cannot be read is skipped with no note and read by the next pass (exceptional)', async () => {
    const rig = mainCareKit();
    rig.broken.add(2);
    expect(await pass(rig)).toContain('read 2 failed queue runs');
    rig.broken.clear();
    expect(await pass(rig)).toContain('read 3 failed queue runs');
    expect(rig.logReads).toStrictEqual([1, 3, 2]);
  });

  it('[QFJ-07] a failed list of the runs fails the pass with its class (exceptional)', async () => {
    const rig = mainCareKit();
    rig.tracker.failNext('mergeGroupRuns', 'outage');
    const done = await mainCareJob.prepare(rig.ports, rig.pass)({});
    expect(done.kind === 'failure' && 'class' in done.error ? done.error.class : done.kind).toBe(
      'outage',
    );
  });

  it('[QFJ-08] the plugin has no model and a pass never asks one (valid)', async () => {
    expect(mainCareJob.model).toBeUndefined();
    const plan = await value(mainCareJob.prepare(mainCareKit().ports, mainCareKit().pass));
    expect(plan.kind).toBe('done');
  });

  it('[QFJ-09] a pass calls only the reads of the plan, the filing and the comment (valid)', async () => {
    const rig = mainCareKit();
    await pass(rig);
    const allowed = [
      'mergeGroupRuns',
      'issuesWithLabel',
      'comments',
      'endedPullOf',
      'pull',
      'fileIssue',
      'postComment',
      'queueState',
      'claimRefs',
      'dependencies',
      'issue',
      'unresolvedThreads',
      'reviewDecision',
      'queuePull',
      'enqueuePull',
    ];
    expect(methods(rig).filter((method) => !allowed.includes(method))).toStrictEqual([]);
  });

  it('[QFJ-10] a head that is no sha never reaches git (invalid)', async () => {
    const pulls = THREE.map((run) => pullOf(run.pull, { headSha: '--output=x' }));
    const rig = mainCareKit({ seed: { pulls } });
    await pass(rig);
    expect(rig.ranges).toStrictEqual([]);
    expect(filedIn(rig.tracker)).toStrictEqual([]);
  });

  it('[QFJ-11] a tracker with no CI runs says so and files nothing (exceptional)', async () => {
    const rig = mainCareKit({ noCi: true });
    expect(await pass(rig)).toContain('no CI runs');
    expect(filedIn(rig.tracker)).toStrictEqual([]);
  });

  it('[QFJ-12] the 21st unread run waits for the next pass, oldest first (valid)', async () => {
    const runs = Array.from({ length: 21 }, (_, at) =>
      groupRun(at + 1, at + 11, { startedAt: isoOf(SAMPLE_TIME - HOUR + at) }),
    );
    const rig = mainCareKit({ runs: runs.toReversed() });
    await pass(rig);
    expect(rig.logReads).toStrictEqual(runs.slice(0, 20).map(({ id }) => id));
    await pass(rig);
    expect(rig.logReads.at(-1)).toBe(21);
  });

  it('[QFJ-13] [regression] the registry holds the job with no model, so that only its own line starts it (valid)', () => {
    const list = path.resolve(import.meta.dirname, '../../../apps/registry/src/jobs.ts');
    expect(readFileSync(list, 'utf8')).toMatch(/^ {2}mainCareJob,$/mu);
    expect([mainCareJob.name, mainCareJob.model]).toStrictEqual(['main-care', undefined]);
  });

  it('[QFJ-14] with no right to file, three pull requests give no issue and no comment, and the summary names them (invalid)', async () => {
    const rig = mainCareKit({ rights: [] });
    expect(await pass(rig)).toContain(
      'no right file-p0 for `test zf-heavy-queue:test HVQ-206` (#11, #12, #13)',
    );
    expect(filedIn(rig.tracker)).toStrictEqual([]);
    expect(postedIn(rig.tracker)).toStrictEqual([]);

    const known = issueOf(5131, { title: 'HVQ-206 times out' });
    const held = mainCareKit({ rights: [], seed: { issues: [known] } });
    expect(await pass(held)).toContain('no right file-p0 for `test zf-heavy-queue:test HVQ-206`');
    expect(filedIn(held.tracker)).toStrictEqual([]);
    expect(postedIn(held.tracker)).toStrictEqual([]);
  });

  it('[QFJ-15] pull requests that fail a gate on their own file, named after 900 others, or whose head has a pending check, share no cause (invalid)', async () => {
    const old = Array.from({ length: 900 }, (_, at) => ` - src/old-${String(at)}.ts [5:1 - 13:4]`);
    const log = (own: string) =>
      [
        '##[group]❌ > nx run tools:jscpd',
        ...old,
        ` - src/${own}.ts [5:1 - 13:4]`,
        '##[endgroup]',
      ].join('\n');
    const rig = mainCareKit({
      logs: { 1: log('a'), 2: log('b'), 3: log('c') },
      files: { 11: ['packages/src/a.ts'], 12: ['packages/src/b.ts'], 13: ['packages/src/c.ts'] },
    });
    expect(await pass(rig)).toBe(
      'read 3 failed queue runs; 0 outside their pull request; no shared cause',
    );

    const red = THREE.map((run) =>
      pullOf(run.pull, { checks: [{ name: 'unit', status: 'pending', link: '', runId: null }] }),
    );
    const waiting = mainCareKit({ seed: { pulls: red } });
    expect(await pass(waiting)).toBe(
      'read 3 failed queue runs; 0 outside their pull request; no shared cause',
    );
  });

  it('[QFJ-16] an issue that is filed from the stored notes names the open issue of the spec file (valid)', async () => {
    const first = mainCareKit({ rights: [] });
    await pass(first);
    const rig = mainCareKit({ stored: first.kit.stored.value });
    const body = 'Where: test/stop-replay.spec.ts';
    rig.kit.board.issues = [boardIssue(4108, ['priority:P2'], { body })];
    await pass(rig);
    expect(rig.logReads).toStrictEqual([]);
    expect(rig.tracker.issueOf(14)?.body).toContain('Related: #4108');
  });

  it('[QFJ-17] a run behind a parent that failed on its own file does not count, also when the parent started more than 24 hours ago (invalid)', async () => {
    const at = (hours: number) => ({ startedAt: isoOf(SAMPLE_TIME - hours * HOUR) });
    for (const age of [23.9, 24.1]) {
      const child = groupRun(2, 12, { ...at(23.5), baseSha: sha(1) });
      const rig = mainCareKit({
        runs: [groupRun(1, 11, at(age)), child, groupRun(3, 13), groupRun(4, 14)],
        files: { 11: ['test/stop-replay.spec.ts'] },
      });
      expect(await pass(rig)).toContain('no shared cause');
    }
  });

  it('[QFJ-18] 20 runs whose logs cannot be read do not keep a newer run from being read, and they are tried again after it (exceptional)', async () => {
    const old = Array.from({ length: 20 }, (_, at) =>
      groupRun(at + 100, at + 200, { startedAt: isoOf(SAMPLE_TIME - 5 * HOUR + at) }),
    );
    const rig = mainCareKit({ runs: [...old, ...THREE] });
    for (const { id } of old) rig.broken.add(id);
    expect(await pass(rig)).toContain('read 0 failed queue runs');
    expect(await pass(rig)).toContain('read 3 failed queue runs');
    expect(filedIn(rig.tracker)).toHaveLength(1);
    expect(rig.logReads).toStrictEqual([1, 2, 3]);
    rig.broken.clear();
    expect(await pass(rig)).toContain('read 23 failed queue runs');

    const again = mainCareKit({ runs: [...old, ...THREE] });
    for (const { id } of [...old, ...THREE]) again.broken.add(id);
    await pass(again);
    await pass(again);
    for (const { id } of THREE) again.broken.delete(id);
    expect(await pass(again)).toContain('read 3 failed queue runs');
    expect(filedIn(again.tracker)).toHaveLength(1);
  });

  it('[QFJ-19] [regression] a passed job and the aggregate failure leave one shared test issue', async () => {
    const rig = mainCareKit({
      jobs: (run) => [
        job(run, run + 10, 'Build', 'success'),
        job(run, run, 'Unit tests'),
        job(run, run + 20, 'Every job succeeded'),
      ],
    });
    await pass(rig);
    expect(filedIn(rig.tracker)).toHaveLength(1);
    expect(rig.tracker.issueOf(14)?.title).toBe(
      'fix(zf-heavy-queue): HVQ-206 fails the merge queue',
    );
    expect(rig.logReads.filter((id) => id >= 11 && id <= 13)).toStrictEqual([]);
    expect(rig.logReads.filter((id) => id <= 3)).toStrictEqual([1, 2, 3]);
  });

  it('[QFJ-20] [regression] a second failed job touching the pull request excludes the entire run', async () => {
    const rig = mainCareKit({
      jobs: (run) => [job(run, run, 'Unit tests'), job(run, run + 10, 'Lint')],
      logs: { 11: GATE, 12: GATE, 13: GATE },
      files: { 11: ['src/own.ts'] },
    });
    expect(await pass(rig)).toBe(
      'read 3 failed queue runs; 2 outside their pull request; no shared cause',
    );
    expect(filedIn(rig.tracker)).toStrictEqual([]);
    expect(postedIn(rig.tracker)).toStrictEqual([]);
  });

  it('[QFJ-21] [regression] a shared gate failure files one issue with its task and error', async () => {
    const rig = mainCareKit({ logs: { 1: GATE, 2: GATE, 3: GATE } });
    await pass(rig);
    expect(filedIn(rig.tracker)).toHaveLength(1);
    const issue = rig.tracker.issueOf(14);
    expect(issue?.title).toBe('fix(demo): demo:lint fails the merge queue');
    expect(issue?.body.split('\n')).toContain(
      'queue-cause: `gate demo:lint src/own.ts local/example missing name`',
    );
  });

  it('[QFJ-22] [regression] the queue comparison asks git for names only on every pull request', async () => {
    const rig = mainCareKit();
    await pass(rig);
    expect(rig.namesOnly).toStrictEqual([true, true, true]);
  });
});
