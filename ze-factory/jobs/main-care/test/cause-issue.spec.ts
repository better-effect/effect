import { describe, expect, it } from '@rstest/core';
import { isoOf } from '@better-effect/zf-model';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { boardIssue } from '@better-effect/zf-job-contract/testkit';
import { fileCause } from '../src/cause-issue.ts';
import { mainCareJob } from '../src/job.ts';
import {
  THREE,
  HOUR,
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
const TITLE = 'fix(zf-heavy-queue): HVQ-206 fails the merge queue';
const LOWER = ['priority:P1', 'scope:tools', 'scope:test'];
const SPEC = 'test/stop-replay.spec.ts';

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
  main: { key: KEY, kind: 'test', task: 'zf-heavy-queue:test', id: 'HVQ-206', spec: SPEC },
  keys: [{ key: KEY, kind: 'test', task: 'zf-heavy-queue:test', id: 'HVQ-206', spec: SPEC }],
  runs: [1, 2, 3],
  pulls: [11, 12, 13],
} as const;

const logOf = (file: string, ...titles: readonly string[]): string =>
  [
    '##[group]❌ > nx run a:test',
    ...titles.map((title) => ` FAIL  ${file} > ${title}`),
    '##[endgroup]',
  ].join('\n');

const three = (log: string): Readonly<Record<number, string>> => ({ 1: log, 2: log, 3: log });

describe('the issue of a cause', () => {
  it('[QFI-01] the new issue has the title, three labels, no stage label, the key line, the runs and the pull requests (valid)', async () => {
    const rig = await ran();
    const issue = rig.tracker.issueOf(14);
    expect(issue?.title).toBe('fix(zf-heavy-queue): HVQ-206 fails the merge queue');
    expect(issue?.labels).toStrictEqual(['priority:P0', 'scope:tools', 'scope:test']);
    expect(issue?.body).toContain(LINE);
    for (const run of [1, 2, 3]) expect(issue?.body).toContain(`actions/runs/${String(run)}`);
    expect(issue?.body).toContain('the test stays on and still proves its property');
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
    const said = rig.tracker.commentsOf(5131)[0]?.body.split(/\s+/u) ?? [];
    for (const run of [1, 2, 3]) {
      expect(said).toContain(
        `https://github.com/${rig.ports.setup.repository}/actions/runs/${String(run)}`,
      );
    }
    expect(said).toStrictEqual(expect.arrayContaining(['#11', '#12', '#13']));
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
    expect(await pass(rig)).toContain('already on #5');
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
    const late = mainCareKit();
    late.tracker.failNext('issuesWithLabel', 'outage');
    const done = await fileCause(late.ports, cause)({});
    expect(done.kind === 'failure' && 'class' in done.error ? done.error.class : done.kind).toBe(
      'outage',
    );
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
    const seedWith = (pulls: readonly ReturnType<typeof pullOf>[]): RigOver => ({
      seed: {
        issues: [closed],
        closedAt: { 5: merged },
        pulls: [...THREE.map((run) => pullOf(run.pull)), ...pulls],
      },
    });
    for (const pulls of [[repair], []]) {
      const rig = await ran(seedWith(pulls));
      expect(filedIn(rig.tracker)).toStrictEqual([]);
      expect(postedIn(rig.tracker)).toStrictEqual([]);
    }
    const before = isoOf(SAMPLE_TIME - 2 * HOUR);
    const early = pullOf(50, { branch: 'issue-5', state: 'merged', mergedAt: before });
    const later = await ran(seedWith([early]));
    expect(filedIn(later.tracker)).toHaveLength(1);
  });

  it('[QFI-15] an issue of a stranger, and a trusted lower issue that has no key line, are not the issue of the cause (invalid)', async () => {
    const issues = [
      issueOf(5, { body: LINE }),
      issueOf(6, { body: LINE, labels: LOWER }),
      issueOf(7, { title: 'HVQ-206 is slow', body: 'the case HVQ-206', labels: LOWER }),
    ];
    const rig = await ran({
      seed: { issues, authors: { 5: 'eve', 6: 'eve' }, untrustedAuthors: ['eve'] },
    });
    expect(filedIn(rig.tracker)).toHaveLength(1);
    expect([5, 6, 7].flatMap((number) => rig.tracker.commentsOf(number))).toStrictEqual([]);
  });

  it('[QFI-16] later pull requests that fail only on the third key of an issue file none and report on it (valid)', async () => {
    const lines = ['AB-1', 'AB-2', 'AB-3'].map((id) => `queue-cause: \`test a:test ${id}\``);
    const log = ['##[group]❌ > nx run a:test', ' FAIL  test/a.spec.ts > [AB-3] x', '##[endgroup]'];
    const rig = await ran(
      seeded(issueOf(5, { body: lines.join('\n') }), { logs: three(log.join('\n')) }),
    );
    expect(filedIn(rig.tracker)).toStrictEqual([]);
    expect(rig.tracker.commentsOf(5)).toHaveLength(1);
  });

  it('[QFI-17] a title with a blank at the cut and a path with a backtick give one issue over three passes (invalid)', async () => {
    const cut = 'a'.repeat(79);
    const logs = [
      logOf('test/a.spec.ts', `${cut} and more`),
      logOf('test/a.spec.ts', `${cut}\u00A0and more`),
      logOf('test/a`b.spec.ts', 'reads a file'),
    ];
    for (const log of logs) {
      const rig = await ran({ logs: three(log) });
      await pass(rig);
      await pass(rig);
      expect(filedIn(rig.tracker)).toHaveLength(1);
      expect(postedIn(rig.tracker)).toHaveLength(1);
    }
  });

  it('[QFI-18] an issue of the cause that a person lowered to P1 stays its issue, by its line, its title or its comment (valid)', async () => {
    const said = { seed: { comments: { 5: [commentOf(1, LINE)] } } };
    const lowered: readonly RigOver[] = [
      seeded(issueOf(5, { title: 'a new title', body: LINE, labels: LOWER })),
      seeded(issueOf(5, { title: TITLE, body: 'a plan', labels: LOWER })),
      seeded(issueOf(5, { title: 'HVQ-206 is slow', body: 'a plan', labels: LOWER }), said),
    ];
    for (const over of lowered) {
      const rig = await ran(over);
      await pass(rig);
      expect(filedIn(rig.tracker)).toStrictEqual([]);
      expect(rig.tracker.commentsOf(5)).toHaveLength(1);
    }
  });

  it('[QFI-19] a lowered issue with no test label is found over the board by its comment (exceptional)', async () => {
    const low = issueOf(5, { title: 'HVQ-206 is slow', labels: ['priority:P1'] });
    const rig = mainCareKit(seeded(low, { seed: { comments: { 5: [commentOf(1, LINE)] } } }));
    rig.kit.board.issues = [boardIssue(5, ['priority:P1'], { title: low.title })];
    await pass(rig);
    expect(filedIn(rig.tracker)).toStrictEqual([]);
    expect(rig.tracker.commentsOf(5)).toHaveLength(1);
  });

  it('[QFI-20] a repair of a lowered issue, or of one that only its comment names, ends the old runs (exceptional)', async () => {
    const merged = isoOf(SAMPLE_TIME - 60_000);
    const repair = pullOf(50, { branch: 'issue-5', state: 'merged', mergedAt: merged });
    const closed = [
      issueOf(5, { state: 'closed', title: TITLE, body: 'a plan', labels: LOWER }),
      issueOf(5, { state: 'closed', title: 'a plan', body: 'a plan' }),
    ];
    for (const issue of closed) {
      const rig = await ran({
        seed: {
          issues: [issue],
          comments: { 5: [commentOf(1, LINE)] },
          closedAt: { 5: merged },
          pulls: [...THREE.map((run) => pullOf(run.pull)), repair],
        },
      });
      expect([...filedIn(rig.tracker), ...postedIn(rig.tracker)]).toStrictEqual([]);
    }
  });

  it('[QFI-21] a test that a comment names only beside a known cause counts alone and gets its own issue (valid)', async () => {
    const known = issueOf(5, { title: 'AA-1 fails' });
    const both = logOf('test/a.spec.ts', '[AA-1] x', '[BB-1] y');
    const first = await ran(
      seeded(known, { logs: { ...three(logOf('test/a.spec.ts', '[AA-1] x')), 1: both } }),
    );
    const said = first.tracker.commentsOf(5)[0]?.body ?? '';
    expect(said.split('\n').slice(0, 2)).toStrictEqual([
      'queue-cause: `test a:test AA-1`',
      'Also failed: `test a:test BB-1`',
    ]);
    const later = await ran(
      seeded(known, {
        logs: three(logOf('test/a.spec.ts', '[BB-1] y')),
        seed: { comments: { 5: [commentOf(1, said)] } },
      }),
    );
    expect(later.tracker.issueOf(14)?.title).toBe('fix(a): BB-1 fails the merge queue');
  });

  it('[QFI-22] the comment on a new issue holds a key line for each test of the cause (valid)', async () => {
    const rig = await ran({ logs: three(logOf('test/a.spec.ts', '[AA-1] x', '[BB-1] y')) });
    expect(rig.tracker.commentsOf(14)[0]?.body.split('\n').slice(0, 2)).toStrictEqual([
      'queue-cause: `test a:test AA-1`',
      'queue-cause: `test a:test BB-1`',
    ]);
  });

  it('[QFI-23] a new issue names the lower issues with the test in the title, then its spec file, then the test in the text (valid)', async () => {
    const low = (number: number, title: string, body = '') =>
      boardIssue(number, ['priority:P2'], { title, body });
    const rig = mainCareKit();
    rig.kit.board.issues = [
      low(1, 'a slow test', 'it is HVQ-206'),
      low(2, 'a slow spec', `Where: \`ze-factory/domain/heavy-queue/${SPEC}\``),
      low(3, 'HVQ-206 is slow'),
      low(4, 'HVQ-2060 is slow', 'test/stop-replay.spec.tsx and test/no-stop-replay.spec.ts'),
    ];
    await pass(rig);
    expect(rig.tracker.issueOf(14)?.body.split('\n')).toContain('Related: #3 #2 #1');

    const many = mainCareKit();
    many.kit.board.issues = [1, 2, 3, 4, 5, 6, 7].map((number) => low(number, 'HVQ-206 is slow'));
    await pass(many);
    expect(many.tracker.issueOf(14)?.body.split('\n')).toContain('Related: #1 #2 #3 #4 #5');
  });

  it('[QFI-24] a P0 issue goes before a lower one with a smaller number when both hold the line (valid)', async () => {
    const rig = await ran({
      seed: { issues: [issueOf(5, { body: LINE, labels: LOWER }), issueOf(6, { body: LINE })] },
    });
    expect([5, 6].map((number) => rig.tracker.commentsOf(number).length)).toStrictEqual([0, 1]);
  });

  it('[QFI-25] runs with two tests go to the P0 issue of the one, and not to a lower issue of the other with a smaller number (valid)', async () => {
    const low = issueOf(5, { title: 'fix(a): BB-1 fails the merge queue', labels: LOWER });
    const urgent = issueOf(6, { title: 'AA-1 fails' });
    const rig = await ran({
      logs: three(logOf('test/a.spec.ts', '[AA-1] x', '[BB-1] y')),
      seed: { issues: [low, urgent] },
    });
    expect([5, 6].map((number) => rig.tracker.commentsOf(number).length)).toStrictEqual([0, 1]);
  });

  it('[QFI-26] [regression] a board outage cannot duplicate a lowered issue without a test label', async () => {
    const low = issueOf(5, { title: 'HVQ-206 is slow', labels: ['priority:P1'] });
    const rig = mainCareKit(seeded(low, { seed: { comments: { 5: [commentOf(1, LINE)] } } }));
    rig.kit.board.issues = [boardIssue(5, low.labels, { title: low.title })];
    rig.kit.board.failure = 'outage';
    expect((await mainCareJob.prepare(rig.ports, rig.pass)({})).kind).toBe('failure');
    expect(filedIn(rig.tracker)).toStrictEqual([]);
    expect(postedIn(rig.tracker)).toStrictEqual([]);
    rig.kit.board.failure = undefined;
    expect(await pass(rig)).toContain('already on #5');
    expect(filedIn(rig.tracker)).toStrictEqual([]);
    expect(rig.tracker.commentsOf(5)).toHaveLength(1);
  });

  it('[QFI-27] [regression] after a board outage the next pass files once without reading logs again', async () => {
    const rig = mainCareKit();
    rig.kit.board.failure = 'outage';
    expect((await mainCareJob.prepare(rig.ports, rig.pass)({})).kind).toBe('failure');
    expect(filedIn(rig.tracker)).toStrictEqual([]);
    expect(postedIn(rig.tracker)).toStrictEqual([]);
    expect(rig.logReads).toStrictEqual([1, 2, 3]);
    rig.kit.board.failure = undefined;
    expect(await pass(rig)).toContain('filed #14');
    expect(filedIn(rig.tracker)).toHaveLength(1);
    expect(rig.logReads).toStrictEqual([1, 2, 3]);
  });
});
