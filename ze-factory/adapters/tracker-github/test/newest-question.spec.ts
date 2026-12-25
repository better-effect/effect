import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { Clock } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import { githubIssues } from '../src/index.ts';
import type { GhRun } from '../src/index.ts';
import { QUESTION_MARGIN_MS, QUESTION_TTL_MS, QUESTION_WINDOW_MS } from '../src/newest-question.ts';

const START = Date.parse('2026-12-20T10:00:00Z');
const COMMENT = (id: number, body: string, association = 'OWNER'): string =>
  `${JSON.stringify({
    id,
    body,
    user: { login: 'alice' },
    author_association: association,
    created_at: '2026-12-18T10:00:00Z',
  })}\n`;
const isoOf = (ms: number): string => new Date(ms).toISOString().replace(/\.\d+Z$/u, 'Z');

interface Rig {
  readonly port: ReturnType<typeof githubIssues>;
  readonly seen: (readonly string[])[];
  readonly clock: { now: number };
  readonly state: { queue: string; titles: string; comments: string; commentsFail: boolean };
}

function rigOf(): Rig {
  const seen: (readonly string[])[] = [];
  const clock = { now: START };
  const state = {
    queue: '- Q7 waits\n',
    titles: 'Q9: a name\n',
    comments: '',
    commentsFail: false,
  };
  const run: GhRun = (args) => {
    seen.push(args);
    if (args[0] === 'issue' && args[1] === 'view')
      return async () => Promise.resolve(ok(state.queue));
    if (args[0] === 'issue' && args[1] === 'list')
      return async () => Promise.resolve(ok(state.titles));
    if (state.commentsFail) {
      return async () =>
        Promise.resolve(
          err(
            new TrackerError({
              message: 'gh: HTTP 502',
              class: 'outage',
              status: 502,
              write: false,
            }),
          ),
        );
    }
    return async () => Promise.resolve(ok(state.comments));
  };
  const port = githubIssues({ run, repository: 'octo/repo', trust: NO_TRUSTED_LOGINS });
  return { port, seen, clock, state };
}

async function ask(rig: Rig, queue = 730): Promise<number | string> {
  const time: Clock = { now: () => rig.clock.now, sleep: async () => Promise.resolve() };
  const result = await rig.port.newestQuestion(queue)({}, { clock: time });
  return result.kind === 'ok'
    ? result.value
    : `${result.kind}:${result.kind === 'failure' ? result.error.class : ''}`;
}

const sinceOf = (call: readonly string[] | undefined): string =>
  /since=([^&]+)/u.exec(call?.[2] ?? '')?.[1] ?? '';

describe('newest question with a memory: unit tests generated from this BDD description: Given a tracker port that is built once and shared, When the newest question number is read again and again, Then the first read scans the comments of the last three days, a later read scans only the comments changed since the last scan, the queue and the decision titles are read again only after the time to live, and a failed read keeps the memory as it was', () => {
  it('[ADTG-91] the first read runs the three reads with the three-day window, and the second read inside the time to live scans only the new comments (valid)', async () => {
    const rig = rigOf();
    rig.state.comments = COMMENT(1, 'QUESTION Q15 text');
    expect(await ask(rig)).toBe(15);
    expect(rig.seen.map((call) => call[0])).toStrictEqual(['issue', 'issue', 'api']);
    expect(sinceOf(rig.seen[2])).toBe(isoOf(START - QUESTION_WINDOW_MS));
    rig.clock.now = START + 5000;
    rig.state.comments = COMMENT(2, '## Q21: a later one');
    expect(await ask(rig)).toBe(21);
    expect(rig.seen).toHaveLength(4);
    expect(sinceOf(rig.seen[3])).toBe(isoOf(START - QUESTION_MARGIN_MS));
  });

  it('[ADTG-92] a later read with no new comment still answers the highest number seen before, and a lower new number never lowers it (valid)', async () => {
    const rig = rigOf();
    rig.state.comments = COMMENT(1, 'QUESTION Q40 text');
    expect(await ask(rig)).toBe(40);
    rig.clock.now = START + 1000;
    rig.state.comments = '';
    expect(await ask(rig)).toBe(40);
    rig.clock.now = START + 2000;
    rig.state.comments = COMMENT(2, 'QUESTION Q3 text');
    expect(await ask(rig)).toBe(40);
  });

  it('[ADTG-93] after the time to live the queue and the decision titles are read again, and a number that they now hold is taken (valid)', async () => {
    const rig = rigOf();
    expect(await ask(rig)).toBe(9);
    rig.clock.now = START + QUESTION_TTL_MS - 1;
    rig.state.queue = '- Q50 waits\n';
    expect(await ask(rig)).toBe(9);
    expect(rig.seen.filter((call) => call[0] === 'issue')).toHaveLength(2);
    rig.clock.now = START + QUESTION_TTL_MS;
    expect(await ask(rig)).toBe(50);
    expect(rig.seen.filter((call) => call[0] === 'issue')).toHaveLength(4);
  });

  it('[ADTG-94] a comment of an author who is no member is never counted and never kept for later reads (invalid)', async () => {
    const rig = rigOf();
    rig.state.comments = COMMENT(1, 'QUESTION Q999 text', 'NONE');
    expect(await ask(rig)).toBe(9);
    rig.clock.now = START + 1000;
    rig.state.comments = '';
    expect(await ask(rig)).toBe(9);
  });

  it('[ADTG-95] a failed comment read fails with its class and the next read scans again from the last good scan (exceptional)', async () => {
    const rig = rigOf();
    expect(await ask(rig)).toBe(9);
    rig.clock.now = START + 1000;
    rig.state.commentsFail = true;
    expect(await ask(rig)).toBe('failure:outage');
    rig.clock.now = START + 2000;
    rig.state.commentsFail = false;
    rig.state.comments = COMMENT(5, 'QUESTION Q30 text');
    expect(await ask(rig)).toBe(30);
    expect(sinceOf(rig.seen.at(-1))).toBe(isoOf(START - QUESTION_MARGIN_MS));
  });

  it('[ADTG-96] a read after more than the window never starts the scan before the window, and another queue number starts with a full read (exceptional)', async () => {
    const rig = rigOf();
    await ask(rig);
    rig.clock.now = START + QUESTION_WINDOW_MS + 1000;
    await ask(rig);
    expect(sinceOf(rig.seen.at(-1))).toBe(isoOf(rig.clock.now - QUESTION_WINDOW_MS));
    const before = rig.seen.length;
    rig.clock.now += 1000;
    await ask(rig, 731);
    expect(rig.seen.slice(before).map((call) => call[0])).toStrictEqual(['issue', 'issue', 'api']);
    expect(sinceOf(rig.seen.at(-1))).toBe(isoOf(rig.clock.now - QUESTION_WINDOW_MS));
  });
});
