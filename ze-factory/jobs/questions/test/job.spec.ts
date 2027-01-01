import { REPORT } from './support/queue-world.ts';
import { describe, expect, it } from '@rstest/core';
import { ok, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { boardIssue, boardPull, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { BoardIssue, BoardPull, PullSnapshot, TrackerComment } from '@better-effect/zf-model';
import { markerKeyOfLine } from '@better-effect/zf-process-rules';
import {
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  fakeTracker,
  sampleIssue,
  samplePull,
} from '@better-effect/zf-testkit';
import type { FakeTracker } from '@better-effect/zf-testkit';
import { questionsJob } from '../src/job.ts';
import { said } from './support/real-waits.ts';
const QUEUE = 730;
const HOUR = 3600000;
const WAIT = 'wait:owner';
const FREE = 'take-wait-off';
const SETTLED = 'take-settled-wait-off';
const GONE = '`wait:owner` is removed.';
const HEAD = 'a'.repeat(40);
const iso = (ms: number) => new Date(ms).toISOString();
const ON = iso(SAMPLE_TIME - 9 * HOUR);
const REPLY = iso(SAMPLE_TIME - 7 * HOUR);
const question = said(1, ON, '## Q46: which?');
const answered = (id: string) => [
  said(1, ON, `## Q${id}: which?`),
  said(2, REPLY, `ANSWER Q${id} (owner, x): A. ${GONE}`),
];
const settled = [question, said(2, REPLY, `SETTLED by DL-9: Q46 needs no reply. ${GONE}`)];
const down = (tracker: FakeTracker, method: Parameters<FakeTracker['failNext']>[0]) => {
  tracker.failNext(method, 'ambiguous-write');
};
const writesOf = (tracker: FakeTracker) =>
  tracker.calls
    .map((c) => c.method)
    .filter((m) => ['removeLabel', 'postComment', 'editIssueBody'].includes(m));
async function value<A, E>(source: Op<A, E>): Promise<A> {
  const result = await source({});
  return result.kind === 'ok' ? result.value : panic(result);
}
interface Setup {
  readonly waits?: Readonly<Record<number, readonly TrackerComment[]>>;
  readonly rights?: readonly string[];
  readonly stored?: unknown;
  readonly old?: string;
  readonly updatedAt?: string;
  readonly off?: string;
  readonly board?: Partial<BoardIssue>;
  readonly own?: Partial<BoardPull>;
  readonly pull?: Partial<PullSnapshot>;
  readonly held?: readonly TrackerComment[];
}
function worldOf(rest: Setup = {}) {
  const { waits = { 1: answered('46') }, rights = [FREE] } = rest;
  const kit = jobPortsKit({ job: 'questions', rights, stored: rest.stored });
  const numbers = Object.keys(waits).map(Number);
  const labels = [WAIT];
  kit.board.issues = numbers.map((n) =>
    boardIssue(n, labels, {
      ...rest.board,
      ...(rest.updatedAt === undefined ? {} : { updatedAt: rest.updatedAt }),
    }),
  );
  const issues = [
    sampleIssue({ number: QUEUE, body: rest.old ?? '' }),
    ...kit.board.issues.map((i) => sampleIssue({ ...i, assignees: [] })),
  ];
  const labelTimes = Object.fromEntries(
    numbers.map((n) => [n, { [WAIT]: { on: ON, off: rest.off } }]),
  );
  const pulls =
    rest.pull === undefined
      ? []
      : [samplePull(50, { branch: 'issue-1', headSha: HEAD, mergeable: 'true', ...rest.pull })];
  const tracker = fakeTracker(
    {
      login: 'octo',
      repository: SAMPLE_REPOSITORY,
      comments: { [QUEUE]: [REPORT], ...waits },
      issues,
      labelTimes,
      pulls,
    },
    kit.clock,
  );
  if (rest.pull !== undefined) kit.board.pulls = [{ ...boardPull(50, 1), ...rest.own }];
  const { held } = rest;
  const cached = { ...tracker, comments: () => async () => Promise.resolve(ok(held ?? [])) };
  const ports = {
    ...kit.ports,
    tracker: held === undefined ? tracker : { ...tracker, may: cached },
  };
  const prepare = (mayGoOn = kit.pass.mayGoOn) =>
    questionsJob.prepare(ports, { ...kit.pass, mayGoOn });
  return {
    tracker,
    kit,
    prepare,
    queue: async () => (await value(tracker.issue(QUEUE))).body,
    run: async () => {
      const result = await value(prepare());
      return result.kind === 'done' ? result.summary : panic(result);
    },
  };
}
describe('questions pass', () => {
  it('[QJB-01] records evidence before removing a wait', async () => {
    const w = worldOf();
    await w.run();
    expect(writesOf(w.tracker)).toEqual(['postComment', 'removeLabel', 'editIssueBody']);
    expect(w.tracker.commentsOf(1).at(-1)?.body).toContain(
      'Q46 has its reply: https://github.com/o/r/issues/1#issuecomment-2',
    );
  });
  it('[QJB-02] with no right, only the queue changes', async () => {
    const w = worldOf({ rights: [] });
    await w.run();
    expect(writesOf(w.tracker)).toEqual(['editIssueBody']);
    expect(await w.queue()).toContain('ready to be freed');
  });
  it('[QJB-03] second pass writes nothing', async () => {
    const w = worldOf({ rights: [], updatedAt: ON });
    await w.run();
    await w.run();
    expect(writesOf(w.tracker)).toEqual(['editIssueBody']);
  });
  it('[QJB-04] recovers a failed removal', async () => {
    const w = worldOf();
    down(w.tracker, 'removeLabel');
    await w.run();
    await w.run();
    expect(w.tracker.commentsOf(1)).toHaveLength(3);
    expect(w.tracker.labelsOf(1)).not.toContain(WAIT);
  });
  it('[QJB-05] rejects changes in questions, label times, or open state', async () => {
    for (const mode of ['question', 'label', 'state']) {
      const w = worldOf();
      const { tracker } = w;
      tracker.before('issue', async () => {
        if (mode === 'question') tracker.addComment(1, said(5, REPLY, '## Q88: new?'));
        if (mode === 'state') await value(tracker.closeIssue(1, 'completed'));
        if (mode === 'label') {
          await value(tracker.removeLabel(1, WAIT));
          await value(tracker.addLabel(1, WAIT));
        }
      });
      await w.run();
      expect(tracker.commentsOf(1).some((c) => c.body.startsWith('Q46 has'))).toBe(false);
      expect(tracker.labelsOf(1)).toContain(WAIT);
    }
  });
  it('[QJB-06] an unavailable issue remains visible', async () => {
    const w = worldOf({ waits: { 1: [question], 2: [question] } });
    down(w.tracker, 'comments');
    await w.run();
    expect(await w.queue()).toContain('not read');
    expect(await w.queue()).toContain('[#2]');
  });
  it('[QJB-07] label history unavailable', async () => {
    const w = worldOf();
    down(w.tracker, 'labelTimes');
    await w.run();
    expect(w.tracker.labelsOf(1)).toContain(WAIT);
    expect(await w.queue()).toContain('not read');
  });
  it('[QJB-08] a board failure aborts', async () => {
    const w = worldOf();
    w.kit.board.failure = 'offline';
    expect((await w.prepare()({})).kind).toBe('failure');
    expect(writesOf(w.tracker)).toEqual([]);
  });
  it('[QJB-09] incomplete input saves the cache without a short queue', async () => {
    const w = worldOf({ waits: { 1: [question], 2: [question] }, updatedAt: ON });
    await value(w.prepare(() => w.tracker.calls.every((c) => c.method !== 'labelTimes')));
    expect(writesOf(w.tracker)).toEqual([]);
    expect(w.kit.stored.value).toMatchObject({ waits: { 1: { u: ON } } });
    await w.run();
    expect(await w.queue()).toContain('[#2]');
  });
  it('[QJB-10] a corrupt or unsupported store falls back to fresh reads', async () => {
    for (const stored of [
      undefined,
      42,
      { version: 2, waits: {} },
      { version: 1, waits: { 1: { u: ON, facts: 3 } } },
    ]) {
      const w = worldOf({ stored, updatedAt: ON });
      await w.run();
      expect(writesOf(w.tracker)).toEqual(['postComment', 'removeLabel', 'editIssueBody']);
    }
  });
  it('[QJB-11] no marker is posted', async () => {
    const w = worldOf();
    await w.run();
    for (const line of [await w.queue(), w.tracker.commentsOf(1).at(-1)?.body ?? ''])
      expect(markerKeyOfLine(line.split('\n')[0] ?? '')).toBeUndefined();
  });
  it('[QJB-12] zero waits', async () => {
    const w = worldOf({ waits: {} });
    expect(await w.run()).toContain('0 wait');
    expect(await w.queue()).toContain('from the 0 open');
  });
  it('[QJB-13] a failed queue edit can be retried', async () => {
    const w = worldOf({ waits: { 1: [question] }, updatedAt: ON });
    down(w.tracker, 'editIssueBody');
    expect((await w.prepare()({})).kind).toBe('failure');
    expect(w.kit.stored.value).toMatchObject({ waits: { 1: { u: ON } } });
    await w.run();
    expect(await w.queue()).toContain('Q46');
  });
  it('[QJB-14] [regression] optional model job with a 15 minute interval', () => {
    expect(questionsJob.name).toBe('questions');
    expect(questionsJob.fallbackMinutes).toBe(15);
    expect(questionsJob.model).toEqual({ phrase: 'route the open questions' });
  });
  it('[QJB-15] independently gates removal and model settlement', async () => {
    for (const rights of [[], [FREE], [SETTLED], [FREE, SETTLED]]) {
      const w = worldOf({ waits: { 1: answered('46'), 2: settled }, rights });
      await w.run();
      expect(w.tracker.labelsOf(1).includes(WAIT)).toBe(!rights.includes(FREE));
      expect(w.tracker.labelsOf(2).includes(WAIT)).toBe(rights.length !== 2);
      if (!rights.includes(SETTLED)) expect(await w.queue()).toContain('DL-9');
    }
  });
  it('[QJB-16] refreshes the exact PR head, state and failed checks even on a cache hit', async () => {
    const lineOf = async (pull: Partial<PullSnapshot>) => {
      const w = worldOf({
        waits: { 1: [said(1, ON, `READY FOR OWNER MERGE sha=${HEAD}`)] },
        pull,
        updatedAt: ON,
      });
      await w.run();
      await w.run();
      expect(w.tracker.calls.filter((c) => c.method === 'pull')).toHaveLength(2);
      return w.queue();
    };
    expect(await lineOf({})).toContain('PR #50 is ready for your merge');
    expect(await lineOf({ headSha: 'b'.repeat(40), mergeState: 'dirty' })).toContain(
      'it has a newer head, it conflicts with main',
    );
    expect(await lineOf({ mergeable: 'false' })).toContain('it conflicts with main');
    expect(await lineOf({ mergeable: 'unknown' })).toContain('is not known yet');
    expect(await lineOf({ state: 'merged' })).toContain('not ready');
    for (const mergeState of ['blocked', 'unstable', 'behind', '', 'later'])
      expect(
        await lineOf({
          mergeState,
          checks: [{ name: 'CI', status: 'failure', link: '', runId: null }],
        }),
      ).toContain('CI');
  });
  it('[QJB-17] older numbered and unnamed questions remain until answered', async () => {
    const old = said(1, iso(SAMPLE_TIME - 30 * HOUR), '## Q46: earlier?');
    const off = iso(SAMPLE_TIME - 14 * HOUR);
    const w = worldOf({ waits: { 1: [old, said(2, ON, 'QUESTION: next?')] }, off });
    await w.run();
    expect(await w.queue()).toContain('earlier?');
    expect(await w.queue()).toContain('also open: next?');
    const done = worldOf({
      waits: {
        1: [{ ...old, body: 'QUESTION: why?' }, said(2, iso(SAMPLE_TIME - 18 * HOUR), 'ANSWER: A')],
      },
      off,
    });
    await done.run();
    expect(await done.queue()).toContain('the label came back');
  });
  it('[QJB-18] refused writes require a person', async () => {
    const w = worldOf({
      waits: { 1: [said(1, ON, 'QUESTION: the tracker refused a write of run foo here')] },
    });
    await w.run();
    expect(await w.queue()).toContain('## A person acts');
  });
  it('[QJB-19] another machine can resume after the comment', async () => {
    const w = worldOf();
    down(w.tracker, 'removeLabel');
    await w.run();
    const next = worldOf({ waits: { 1: w.tracker.commentsOf(1) } });
    await next.run();
    expect(writesOf(next.tracker)).toEqual(['removeLabel', 'editIssueBody']);
  });
  it('[QJB-20] the comment recognizes possible remaining work', async () => {
    const w = worldOf();
    await w.run();
    expect(w.tracker.commentsOf(1).at(-1)?.body).toContain('When an act of a person is still left');
  });
  it('[QJB-21] ticks and notes survive the next pass', async () => {
    const w = worldOf({ rights: [] });
    await w.run();
    const old = `${(await w.queue()).replace('- [ ] [#1]', '- [x] [#1]')}My note.`;
    const next = worldOf({ rights: [], old });
    await next.run();
    await next.run();
    expect(await next.queue()).toContain('- [x] [#1]');
    expect(await next.queue()).toContain('My note.');
    expect(writesOf(next.tracker)).toEqual([]);
  });
  it('[QJB-22] each unanswered heading remains visible', async () => {
    const lines = ['## Q347: x', '## Q348: y', '## Q349: z'];
    for (const forms of [lines, [lines.join('\n')]]) {
      const w = worldOf({
        waits: {
          1: [
            ...forms.map((s, i) => said(i, ON, s)),
            said(4, REPLY, `ANSWER Q347 (owner): A. ${GONE}`),
          ],
        },
      });
      await w.run();
      expect(await w.queue()).toContain('Q348');
      expect(await w.queue()).toContain('Q349');
      expect(w.tracker.labelsOf(1)).toContain(WAIT);
    }
  });
  it('[QJB-23] one comment links all ids', async () => {
    const w = worldOf({ waits: { 1: [...answered('46'), ...answered('48')] } });
    await w.run();
    expect(w.tracker.commentsOf(1).at(-1)?.body).toMatch(/^Q46, Q48 have their reply: /u);
  });
  it('[QJB-24] a failed read keeps the known line and the tick, and the next pass reads the issue again (exceptional)', async () => {
    const world = worldOf({ waits: { 1: [said(1, ON, '## Q46: may we?')] }, updatedAt: ON });
    await world.run();
    const ticked = (await world.queue()).replace('- [ ] [#1]', '- [x] [#1]');
    await value(world.tracker.editIssueBody(QUEUE, ticked));
    const [issue] = world.kit.board.issues;
    world.kit.board.issues = [{ ...boardIssue(1, ['wait:owner']), ...issue, updatedAt: REPLY }];
    world.tracker.addComment(1, said(2, REPLY, '## Q47: and this?'));
    const failedRun = async (): Promise<string> => {
      down(world.tracker, 'comments');
      return world.run();
    };
    for (const pass of [failedRun, failedRun]) {
      await pass();
      expect(await world.queue()).toContain(') Q46: may we? (not read in this pass); it blocks');
      expect(await world.queue()).toContain('- [x] [#1]');
    }
    await world.run();
    expect(await world.queue()).toContain(
      ') Q46: may we?; it blocks 0 issues.\n  - also open: Q47',
    );
    expect(await world.queue()).toContain('- [x] [#1]');
  });

  it('[QJB-25] a decision issue with no question comment asks with its title, and an answer ends it (valid)', async () => {
    const title = 'Q535: one package or four? (#4054, P2)';
    const board = { title, labels: ['wait:owner', 'kind:decision'] };
    const open = worldOf({ waits: { 1: [] }, board });
    expect(await open.run()).toContain('1 questions');
    expect(await open.queue()).toContain(
      `## Questions\n\n- [ ] [#1](https://github.com/better-effect/effect/issues/1) ${title};`,
    );
    const reply = said(2, REPLY, 'ANSWER Q535 (owner, 24 Dec): four.');
    const done = worldOf({ waits: { 1: [reply] }, board });
    await done.run();
    expect(await done.queue()).toContain('## Answered, and the label stays');
    const other = worldOf({ waits: { 1: [] }, board: { title } });
    await other.run();
    expect(await other.queue()).toContain('## No question on the issue');
  });

  it('[QJB-26] a note that names a question of another issue shows the state of that question in each pass (valid, exceptional)', async () => {
    const note = said(1, ON, 'NEEDS-HUMAN: this item waits for Q46 on #9.');
    const world = worldOf({
      waits: { 1: [note], 9: [said(2, ON, '## Q46: may we?')] },
      updatedAt: ON,
    });
    const lineOf = async () =>
      (await world.queue()).split('\n').find((line) => line.includes('[#1]')) ?? '';
    expect(await world.run()).toContain('2 questions, 0 acts');
    expect(await lineOf()).toContain(') waits for Q46 on #9; it blocks');
    down(world.tracker, 'comments');
    await world.run();
    expect(await lineOf()).toContain('waits for Q46 on #9, which was not read in this pass');
    world.tracker.addComment(9, said(3, REPLY, 'ANSWER Q46 (owner, 24 Dec): A'));
    await world.run();
    expect(await lineOf()).toContain(') Q46 on #9 is answered; it blocks');
    const none = worldOf({ waits: { 1: [note], 9: [] } });
    await none.run();
    expect(await none.queue()).toContain('waits for Q46 on #9, where no such question stands');
  });

  it('[QJB-27] a line of an escalation has the title of the issue, cut at 80 characters (valid)', async () => {
    const text = 'NEEDS-HUMAN escalation stage=red rounds=5';
    const waits = { 1: [said(1, ON, text)] };
    const world = worldOf({ waits, board: { title: 'feat: a queue' } });
    await world.run();
    expect(await world.queue()).toContain(`) feat: a queue: ${text}; it blocks`);
    const long = worldOf({ waits, board: { title: 'x'.repeat(90) } });
    await long.run();
    expect(await long.queue()).toContain(`) ${'x'.repeat(77)}...: ${text};`);
  });

  it('[QJB-28] an open question beside a merge line stands below it (valid)', async () => {
    const waits = {
      1: [said(1, ON, '## Q46: may we?'), said(2, ON, `READY FOR OWNER MERGE sha=${HEAD}`)],
    };
    const world = worldOf({ waits, pull: {} });
    await world.run();
    expect(await world.queue()).toContain(
      'PR #50 is ready for your merge; it blocks 0 issues.\n  - also open: Q46: may we?',
    );
  });

  it('[QJB-29] a pull request of a stranger, of a fork, a draft and a marker with no sha are never ready for a merge (invalid)', async () => {
    const lineOf = async (setup: Setup, marker = `READY FOR OWNER MERGE sha=${HEAD}`) => {
      const world = worldOf({ waits: { 1: [said(1, ON, marker)] }, pull: {}, ...setup });
      await world.run();
      return world.queue();
    };
    expect(await lineOf({})).toContain('PR #50 is ready for your merge');
    for (const own of [{ trusted: false }, { sameRepository: false }]) {
      expect(await lineOf({ own })).toContain('it has no open pull request');
    }
    expect(await lineOf({ pull: { draft: true } })).toContain(
      'not ready for your merge: it is a draft',
    );
    expect(await lineOf({}, 'READY FOR OWNER MERGE sha=x')).toContain('not ready for your merge');
  });

  it('[QJB-30] the read before the write does not come from the cache (exceptional)', async () => {
    const waits = { 1: [...answered('46'), said(5, iso(SAMPLE_TIME - 4 * HOUR), 'Sorry, stop.')] };
    const world = worldOf({ waits, held: answered('46') });
    await world.run();
    expect(writesOf(world.tracker)).toStrictEqual(['editIssueBody']);
  });
  it('[QJB-31] links the latest trusted explanation around the label and ignores run lines', async () => {
    const comment = (id: number, offset: number, body: string) =>
      said(id, iso(Date.parse(ON) + offset), body);
    const reason = comment(3, 1000, 'Blocked here.');
    const ignored = [
      comment(4, 1001, 'Too late.'),
      comment(5, -600001, 'Too early.'),
      { ...comment(6, 0, 'Stranger.'), trusted: false },
      comment(7, 0, 'CLAIM stage=red worker=a'),
      comment(8, 0, 'TRACE worker=a outcome=done'),
      comment(9, 0, 'RELEASED stage=red reason=blocked'),
    ];
    for (const extra of [[], [reason, comment(2, -1000, 'Older.')]]) {
      const w = worldOf({ waits: { 1: [...extra, ...ignored] } });
      await w.run();
      expect((await w.queue()).includes(reason.url)).toBe(extra.length > 0);
      for (const c of ignored) expect(await w.queue()).not.toContain(c.url);
      expect(w.tracker.labelsOf(1)).toContain(WAIT);
    }
  });
  it('[QJB-32] links the reason when a label returns after an answer but no fresh ask', async () => {
    const old = said(1, iso(Date.parse(ON) - 4 * HOUR), '## Q46: which?');
    const answer = said(2, iso(Date.parse(ON) - 3 * HOUR), 'ANSWER (owner): Q46 A.');
    const reason = said(3, iso(Date.parse(ON) - 600_000), 'Please wait.');
    const off = iso(Date.parse(ON) - 2 * HOUR);
    const w = worldOf({ waits: { 1: [old, answer, reason] }, off });
    await w.run();
    expect(await w.queue()).toContain(`with no question: ${reason.url}`);
    const next = worldOf({ waits: { 1: [reason, question] }, off });
    await next.run();
    expect(await next.queue()).not.toContain(reason.url);
  });
  it('[QJB-33] interruption after the evidence comment stops all further tracker writes', async () => {
    const w = worldOf();
    let running = true;
    w.tracker.before('postComment', () => {
      running = false;
    });
    await value(w.prepare(() => running));
    expect(writesOf(w.tracker)).toEqual(['postComment']);
    expect(w.tracker.labelsOf(1)).toContain(WAIT);
    await w.run();
    expect(writesOf(w.tracker)).toEqual(['postComment', 'removeLabel', 'editIssueBody']);
  });
  it('[QJB-34] a failed final read retains the tick and last known text and is retried', async () => {
    const previous = worldOf({ rights: [] });
    await previous.run();
    const old = (await previous.queue()).replace('- [ ] [#1]', '- [x] [#1]');
    const w = worldOf({ old, updatedAt: ON });
    w.tracker.before('postComment', () => {
      down(w.tracker, 'labelTimes');
    });
    await w.run();
    const queue = await w.queue();
    expect(queue).toContain('not read in this pass');
    expect(queue).toContain('- [x] [#1]');
    expect(queue).toContain('ready to be freed (not read in this pass)');
    down(w.tracker, 'comments');
    await w.run();
    expect(await w.queue()).toContain('ready to be freed (not read in this pass)');
    expect(await w.queue()).toContain('- [x] [#1]');
    expect(w.tracker.labelsOf(1)).toContain(WAIT);
    await w.run();
    expect(w.tracker.labelsOf(1)).not.toContain(WAIT);
  });
});
