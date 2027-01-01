import { REPORT } from './support/queue-world.ts';
import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { boardIssue, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { BoardIssue, IssueSnapshot, TrackerComment } from '@better-effect/zf-model';
import { SAMPLE_REPOSITORY, SAMPLE_TIME, fakeTracker } from '@better-effect/zf-testkit';
import { questionsJob } from '../src/job.ts';
import { plainText } from '../src/queue-body.ts';
import { said } from './support/real-waits.ts';

const HOUR = 3_600_000;
const QUEUE = 730;
const GITHUB_MAX = 65_536;
const LINE = '- [ ] [#';
const iso = (ms: number) => new Date(ms).toISOString();
const ASKED = iso(SAMPLE_TIME - 9 * HOUR);
const WAIT = 'wait:owner';
const FREE = 'take-wait-off';
const SETTLED = 'take-settled-wait-off';

interface Edge {
  readonly issues: readonly BoardIssue[];
  readonly comments?: Readonly<Record<number, readonly TrackerComment[]>>;
  readonly rights?: readonly string[];
  readonly stored?: unknown;
  readonly body?: string;
}

const waiting = (number: number, over: Partial<BoardIssue> = {}): BoardIssue =>
  boardIssue(number, [WAIT, ...(over.labels ?? [])], {
    updatedAt: ASKED,
    ...over,
    labels: [WAIT, ...(over.labels ?? [])],
  });

const asked = (id: number): TrackerComment => said(id, ASKED, `## Q${String(id)}: which one?`);
const replied = (id: number, hours: number, head: string): TrackerComment =>
  said(id + 1, iso(SAMPLE_TIME - hours * HOUR), `${head}. \`wait:owner\` is removed.`);

async function value<A, E>(source: Op<A, E>): Promise<A> {
  const done = await source({});
  return done.kind === 'ok' ? done.value : panic(done);
}

function edge({ issues, comments = {}, rights = [], stored, body = '' }: Edge) {
  const kit = jobPortsKit({ job: 'questions', rights, stored });
  kit.board.issues = issues;
  const snapshot = ({ number, labels, title, body: own }: BoardIssue): IssueSnapshot => ({
    number,
    restId: number,
    title,
    url: '',
    state: 'open',
    body: number === QUEUE ? body : own,
    labels,
    createdAt: ASKED,
    assignees: [],
  });
  const others = issues.filter(({ number }) => number !== QUEUE);
  const queue = issues.find(({ number }) => number === QUEUE) ?? boardIssue(QUEUE, []);
  const labelTimes = Object.fromEntries(
    others.map(({ number }) => [number, { [WAIT]: { on: ASKED, off: undefined } }]),
  );
  const seed = {
    repository: SAMPLE_REPOSITORY,
    login: 'octo',
    comments: { [QUEUE]: [REPORT], ...comments },
    labelTimes,
  };
  const tracker = fakeTracker({ ...seed, issues: [...others, queue].map(snapshot) }, kit.clock);
  const pass = { ...kit.pass, mayGoOn: () => true };
  const calls = (method: string) =>
    tracker.calls.filter(
      (call) => call.method === method && (method !== 'comments' || call.args[0] !== QUEUE),
    ).length;
  return {
    kit,
    calls,
    pass: async (): Promise<string> => {
      const plan = await value(questionsJob.prepare({ ...kit.ports, tracker }, pass));
      return plan.kind === 'done' ? plan.summary : panic(plan);
    },
    queue: async () => (await value(tracker.issue(QUEUE))).body,
    labels: async (number: number) => (await value(tracker.issue(number))).labels,
  };
}

const shown = (body: string): readonly number[] =>
  body
    .split('\n')
    .filter((line) => line.startsWith(LINE))
    .map((line) => Number.parseInt(line.slice(LINE.length), 10));

describe('the edges of the owner queue', () => {
  it('[QEG-01] [regression] the lines stand in pick order: priority, stage, what the issue blocks, age, and an issue with no stage last (valid)', async () => {
    const p1 = (stage: string) => ['priority:P1', stage];
    const at = (day: number) => `2026-12-0${String(day)}T00:00:00Z`;
    const issues = [
      waiting(11, { labels: ['priority:P2', 'stage:merge'], blocking: 9 }),
      waiting(12, { labels: ['priority:P1'], blocking: 5, createdAt: at(1) }),
      waiting(13, { labels: p1('stage:green'), blocking: 1, createdAt: at(3) }),
      waiting(14, { labels: p1('stage:plan'), blocking: 7, createdAt: at(1) }),
      waiting(15, { labels: p1('stage:green'), blocking: 1, createdAt: at(2) }),
      waiting(16, { labels: p1('stage:green'), blocking: 3, createdAt: at(4) }),
    ];
    const comments = Object.fromEntries(issues.map(({ number }) => [number, [asked(number)]]));
    const world = edge({ issues, comments });
    await world.pass();
    expect(shown(await world.queue())).toStrictEqual([16, 15, 13, 14, 12, 11]);
  });

  it('[QEG-02] [regression] an issue whose reply is new is judged again right when its 2 hours end, with no change on it (valid)', async () => {
    const comments = { 1: [asked(46), replied(46, 1, 'ANSWER (Q46, owner, 24 Dec): A')] };
    const world = edge({ issues: [waiting(1)], comments, rights: [FREE] });
    await world.pass();
    await world.kit.clock.advance(HOUR - 1);
    await world.pass();
    expect(await world.labels(1)).toStrictEqual([WAIT]);
    expect(world.calls('comments')).toBe(1);
    await world.kit.clock.advance(1);
    await world.pass();
    expect(await world.labels(1)).toStrictEqual([]);
  });

  it('[QEG-03] [regression] a settled issue is judged again when the right goes on, and is not read again before (valid, invalid)', async () => {
    const issues = [waiting(1)];
    const comments = { 1: [asked(46), replied(46, 5, 'SETTLED by DL-9: Q46 is done')] };
    const before = edge({ issues, comments, rights: [FREE] });
    await before.pass();
    await before.pass();
    expect(before.calls('comments')).toBe(1);
    const stored = before.kit.stored.value;
    const after = edge({ issues, comments, rights: [FREE, SETTLED], stored });
    await after.pass();
    expect(await after.labels(1)).toStrictEqual([]);
  });

  it('[QEG-04] [regression] an issue that the pass freed does not stand in the queue of that pass (valid)', async () => {
    const comments = {
      1: [asked(46), replied(46, 5, 'ANSWER (Q46, owner, 24 Dec): A')],
      2: [asked(48)],
    };
    const world = edge({ issues: [waiting(1), waiting(2)], comments, rights: [FREE] });
    expect(await world.pass()).toContain('1 wait: 1 questions, 0 acts, 0 merges; 1 freed');
    expect(shown(await world.queue())).toStrictEqual([2]);
  });

  it('[QEG-05] [regression] the queue issue does not list itself, also when it has the label (invalid)', async () => {
    const world = edge({ issues: [waiting(QUEUE), waiting(2)], comments: { 2: [asked(48)] } });
    await world.pass();
    expect(shown(await world.queue())).toStrictEqual([2]);
  });

  it('[QEG-06] [regression] an entry of a store of another version is not used (exceptional)', async () => {
    const lineOf = async (version: number) => {
      const facts = {
        part: 'Questions',
        said: 'the kept line',
        replies: { settled: [] },
        model: { questions: [], hasAsk: false, needsPerson: false },
        more: [],
        title: '',
        again: 'never',
      };
      const stored = { version, waits: { 1: { u: ASKED, facts } } };
      const world = edge({ issues: [waiting(1)], comments: { 1: [asked(46)] }, stored });
      await world.pass();
      return (await world.queue()).includes('the kept line');
    };
    expect([await lineOf(1), await lineOf(2)]).toStrictEqual([true, false]);
  });

  it('[QEG-07] [regression] a heading "What a person …" of each level puts an open question under the acts of a person, and an answered one keeps its label (valid, invalid)', async () => {
    for (const [mark, part] of [
      ['#', 'A person acts'],
      ['######', 'A person acts'],
      ['#######', 'Questions'],
    ] as const) {
      const issues = [waiting(1, { body: `Why.\n\n${mark} What a person does\n\nPush.` })];
      const world = edge({ issues, comments: { 1: [asked(46)] } });
      await world.pass();
      expect(await world.queue()).toContain(`\n## ${part}\n\n${LINE}1]`);
      const comments = { 1: [asked(46), replied(46, 5, 'ANSWER (Q46, owner, 24 Dec): A')] };
      const answered = edge({ issues, comments, rights: [FREE] });
      await answered.pass();
      expect(await answered.labels(1)).toStrictEqual(part === 'Questions' ? [] : [WAIT]);
    }
  });

  it('[QEG-08] a line is never cut inside an emoji (invalid)', () => {
    for (const before of [238, 239, 240]) {
      const text = plainText(`${'a'.repeat(before)}😀 and more`, 240);
      expect([text.length, text.isWellFormed()]).toStrictEqual([240, true]);
    }
  });

  it('[QEG-09] a queue that GitHub would refuse is not written, the summary says so and the facts are kept (exceptional, valid)', async () => {
    const issues = [waiting(1)];
    const comments = { 1: [asked(46)] };
    const world = (length: number) => edge({ issues, comments, body: 'x'.repeat(length) });
    const long = world(62_000);
    await long.pass();
    const longest = GITHUB_MAX - (await long.queue()).length + 62_000;
    const fits = world(longest);
    expect(await fits.pass()).toContain('queue written');
    expect(await fits.queue()).toHaveLength(GITHUB_MAX);
    const tooLong = world(longest + 1);
    expect(await tooLong.pass()).toContain('queue not written');
    expect(tooLong.calls('editIssueBody')).toBe(0);
    expect(tooLong.kit.stored.value).toMatchObject({ waits: { 1: { u: ASKED } } });
  });
});
