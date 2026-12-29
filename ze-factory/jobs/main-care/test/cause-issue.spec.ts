import { describe, expect, it } from '@rstest/core';
import { isoOf } from '@better-effect/zf-model';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { boardIssue } from '@better-effect/zf-job-contract/testkit';
import { fileCause } from '../src/cause-issue.ts';
import { mainCareJob } from '../src/job.ts';
import {
  THREE,
  commentOf,
  filedIn,
  issueOf,
  mainCareKit,
  postedIn,
  pullOf,
  value,
} from './support/main-care-rig.ts';
import type { MainCareKit, RigOver } from './support/main-care-rig.ts';

const KEY = 'test zf-heavy-queue:test HVQ-206';
const LINE = `queue-cause: \`${KEY}\``;

const pass = async (rig: MainCareKit): Promise<string> => {
  const plan = await value(mainCareJob.prepare(rig.ports, rig.pass));
  return plan.kind === 'done' ? plan.summary : plan.kind;
};

const faultOf = async (rig: MainCareKit): Promise<string> => {
  const done = await mainCareJob.prepare(rig.ports, rig.pass)({});
  return done.kind === 'failure' && 'class' in done.error ? done.error.class : done.kind;
};

async function ran(over: RigOver = {}): Promise<MainCareKit> {
  const rig = mainCareKit(over);
  await pass(rig);
  return rig;
}

const seeded = (issue: ReturnType<typeof issueOf>, over: RigOver = {}): RigOver => ({
  ...over,
  seed: { issues: [issue], ...over.seed },
});

const cause = {
  issue: undefined,
  main: { key: KEY, kind: 'test', task: 'zf-heavy-queue:test', id: 'HVQ-206' },
  keys: [{ key: KEY, kind: 'test', task: 'zf-heavy-queue:test', id: 'HVQ-206' }],
  runs: [1, 2, 3],
  pulls: [11, 12, 13],
} as const;

describe('the issue of a cause: unit tests generated from this BDD description: Given a shared cause and the P0 issues of the tracker, When the job files or says, Then one issue stands for each cause and its evidence is posted once', () => {
  it('[QFI-01] the new issue has the title, three labels, no stage label, the key line, the runs and the pull requests (valid)', async () => {
    const rig = await ran();
    const issue = rig.tracker.issueOf(14);
    expect(issue?.title).toBe('fix(zf-heavy-queue): HVQ-206 fails the merge queue');
    expect(issue?.labels).toStrictEqual(['priority:P0', 'scope:tools', 'scope:test']);
    expect(issue?.body).toContain(LINE);
    expect(issue?.body).toContain('actions/runs/1');
    expect(issue?.body).toContain('#11 #12 #13');
    expect(rig.tracker.commentsOf(14)[0]?.body.startsWith(LINE)).toBe(true);
  });

  it('[QFI-02] a second pass files none and says nothing again (valid)', async () => {
    const rig = await ran();
    await pass(rig);
    expect(filedIn(rig.tracker)).toHaveLength(1);
    expect(postedIn(rig.tracker)).toHaveLength(1);
  });

  it('[QFI-03] an open issue that names the test in its title gets one comment and no second issue (valid)', async () => {
    const byHand = issueOf(5131, { title: 'HVQ-206 times out in the queue' });
    const rig = await ran(seeded(byHand));
    await pass(rig);
    expect(filedIn(rig.tracker)).toStrictEqual([]);
    expect(rig.tracker.commentsOf(5131)).toHaveLength(1);
  });

  it('[QFI-04] another id with the same start or end in a title is another test (invalid)', async () => {
    for (const title of ['HVQ-2060 fails', 'XHVQ-206 fails']) {
      const rig = await ran(seeded(issueOf(5, { title })));
      expect(filedIn(rig.tracker)).toHaveLength(1);
    }
  });

  it('[QFI-05] an open P2 issue with the id gives a new P0 issue that names it (valid)', async () => {
    const low = issueOf(4108, { title: 'HVQ-206 is slow', labels: ['priority:P2'] });
    const rig = mainCareKit(seeded(low));
    rig.kit.board.issues = [boardIssue(4108, ['priority:P2'], { title: low.title })];
    await pass(rig);
    expect(rig.tracker.issueOf(4109)?.body).toContain('Related: #4108');
  });

  it('[QFI-06] an issue whose body and title were replaced is found by its comment (exceptional)', async () => {
    const planned = issueOf(5, { title: 'plan of a repair', body: 'a plan' });
    const rig = await ran(seeded(planned, { seed: { comments: { 5: [commentOf(1, LINE)] } } }));
    expect(filedIn(rig.tracker)).toStrictEqual([]);
  });

  it('[QFI-07] a key comment of an author who is not trusted finds nothing (invalid)', async () => {
    const rig = await ran(
      seeded(issueOf(5), { seed: { comments: { 5: [commentOf(1, LINE, false)] } } }),
    );
    expect(filedIn(rig.tracker)).toHaveLength(1);
  });

  it('[QFI-08] a cut between the filing and the comment gives the comment in the next pass and no second issue (exceptional)', async () => {
    const rig = mainCareKit();
    rig.tracker.failNext('postComment', 'outage');
    await expect(pass(rig)).rejects.toThrow();
    await pass(rig);
    expect(filedIn(rig.tracker)).toHaveLength(1);
    expect(rig.tracker.commentsOf(14)).toHaveLength(1);
  });

  it('[QFI-09] a case title with a backtick, a mention, a number, a line end and a key line stays one code span (invalid)', async () => {
    const log = [
      '##[group]❌ > nx run a:test',
      ' FAIL  test/a.spec.ts > reads `x` @name #1 queue-cause: x',
      '##[endgroup]',
    ].join('\n');
    const rig = await ran({ logs: { 1: log, 2: log, 3: log } });
    const lines = rig.tracker.issueOf(14)?.body.split('\n') ?? [];
    const keyLines = lines.filter((line) => line.startsWith('queue-cause:'));
    expect(keyLines).toStrictEqual([
      "queue-cause: `test a:test test/a.spec.ts > reads 'x' @name #1 queue-cause: x`",
    ]);
  });

  it('[QFI-10] a failed list of the labelled issues files nothing and fails the pass (exceptional)', async () => {
    const rig = mainCareKit();
    rig.tracker.failNext('issuesWithLabel', 'outage');
    expect(await faultOf(rig)).toBe('outage');
    let reads = 0;
    const late = mainCareKit();
    late.tracker.before('issuesWithLabel', () => {
      reads += 1;
      if (reads === 1) late.tracker.failNext('issuesWithLabel', 'outage');
    });
    expect(await faultOf(late)).toBe('outage');
    expect([...filedIn(rig.tracker), ...filedIn(late.tracker)]).toStrictEqual([]);
  });

  it('[QFI-11] an issue whose filing had no answer is found in the next pass (exceptional)', async () => {
    const rig = mainCareKit();
    rig.tracker.failNext('fileIssue', 'ambiguous-write', { applied: true });
    await expect(pass(rig)).rejects.toThrow();
    await pass(rig);
    expect(filedIn(rig.tracker)).toHaveLength(1);
  });

  it('[QFI-12] an issue that another machine filed and the old board lacks stops a second filing (exceptional)', async () => {
    const other = issueOf(9, { body: LINE });
    const rig = await ran(seeded(other));
    expect(rig.kit.board.issues).toStrictEqual([]);
    expect(filedIn(rig.tracker)).toStrictEqual([]);
  });

  it('[QFI-13] another machine that files between the count and the filing is found by the second read (exceptional)', async () => {
    const rig = mainCareKit();
    await value(
      rig.ports.tracker.fileIssue({ title: 'other', body: LINE, labels: ['priority:P0'] }),
    );
    const found = await value(fileCause(rig.ports, cause));
    expect(found.kind).toBe('said');
    expect(filedIn(rig.tracker)).toHaveLength(1);
  });

  it('[QFI-14] a repair that landed a minute ago gives no new issue for the old runs (exceptional)', async () => {
    const merged = isoOf(SAMPLE_TIME - 60_000);
    const closed = issueOf(5, { state: 'closed', title: 'HVQ-206 times out' });
    const repair = pullOf(50, { branch: 'issue-5', state: 'merged', mergedAt: merged });
    const rig = await ran({
      seed: {
        issues: [closed],
        closedAt: { 5: merged },
        pulls: [...THREE.map((run) => pullOf(run.pull)), repair],
      },
    });
    expect(filedIn(rig.tracker)).toStrictEqual([]);
    expect(postedIn(rig.tracker)).toStrictEqual([]);
  });

  it('[QFI-15] an issue of a stranger, and a trusted issue with no P0 label, are not the issue of the cause (invalid)', async () => {
    const issues = [
      issueOf(5, { body: LINE }),
      issueOf(6, { body: LINE, labels: [] }),
      issueOf(7, { body: LINE, labels: ['priority:P2'] }),
    ];
    const rig = await ran({
      seed: { issues, authors: { 5: 'eve', 6: 'eve' }, untrustedAuthors: ['eve'] },
    });
    expect(filedIn(rig.tracker)).toHaveLength(1);
  });

  it('[QFI-16] a later pull request that fails only on the third key of an issue files none (valid)', async () => {
    const lines = ['AB-1', 'AB-2', 'AB-3'].map((id) => `queue-cause: \`test a:test ${id}\``);
    const log = ['##[group]❌ > nx run a:test', ' FAIL  test/a.spec.ts > [AB-3] x', '##[endgroup]'];
    const rig = await ran(
      seeded(issueOf(5, { body: lines.join('\n') }), {
        logs: { 1: log.join('\n') },
        runs: THREE.slice(0, 1),
      }),
    );
    expect(filedIn(rig.tracker)).toStrictEqual([]);
  });
});
