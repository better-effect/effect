import { describe, expect, it } from '@rstest/core';
import { err, ok, run as runOp } from '@better-effect/kernel';
import type { Clock } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import { githubIssues } from '../src/index.ts';
import type { GhRun } from '../src/index.ts';
import {
  QUESTION_MARGIN_MS,
  QUESTION_PAGES_AT_ONCE,
  QUESTION_TTL_MS,
  QUESTION_WINDOW_MS,
} from '../src/newest-question.ts';

const START = Date.parse('2026-12-20T10:00:00Z');
const COMMENT = (id: number, body: string, association = 'OWNER'): string =>
  `${JSON.stringify({
    id,
    body,
    user: { login: 'alice' },
    author_association: association,
    created_at: '2026-12-18T10:00:00Z',
  })}\n`;
const PLAIN = COMMENT(900, 'a plain comment');
const FULL_PAGE = PLAIN.repeat(100);
const isoOf = (ms: number): string => new Date(ms).toISOString().replace(/\.\d+Z$/u, 'Z');

interface Rig {
  readonly port: ReturnType<typeof githubIssues>;
  readonly seen: (readonly string[])[];
  readonly clock: { now: number };
  readonly state: {
    queue: string;
    titles: string;
    comments: string;
    commentsFail: boolean;
    pages: readonly string[];
    failPage: number;
  };
}

function rigOf(): Rig {
  const seen: (readonly string[])[] = [];
  const clock = { now: START };
  const state: Rig['state'] = {
    queue: '- Q7 waits\n',
    titles: 'Q9: a name\n',
    comments: '',
    commentsFail: false,
    pages: [],
    failPage: 0,
  };
  const pageOf = (path: string): number => Number(/&page=(\d+)/u.exec(path)?.[1] ?? '1');
  const run: GhRun = (args) => {
    seen.push(args);
    if (args[0] === 'issue' && args[1] === 'view')
      return async () => Promise.resolve(ok(state.queue));
    if (args[0] === 'issue' && args[1] === 'list')
      return async () => Promise.resolve(ok(state.titles));
    const page = pageOf(args[1] ?? '');
    if (state.commentsFail || page === state.failPage) {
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
    const text = state.pages.length === 0 ? state.comments : (state.pages[page - 1] ?? '');
    return async () => Promise.resolve(ok(text));
  };
  const port = githubIssues({ run, repository: 'octo/repo', trust: NO_TRUSTED_LOGINS });
  return { port, seen, clock, state };
}

async function ask(rig: Rig, queue = 730): Promise<number | string> {
  const time: Clock = { now: () => rig.clock.now, sleep: async () => Promise.resolve() };
  const result = await runOp(rig.port.newestQuestion(queue), {}, { clock: time });
  return result.kind === 'ok'
    ? result.value
    : `${result.kind}:${result.kind === 'failure' ? result.error.class : ''}`;
}

const sinceOf = (call: readonly string[] | undefined): string =>
  /since=([^&]+)/u.exec(call?.[1] ?? '')?.[1] ?? '';

describe('newest question with a memory: unit tests generated from this BDD description: Given a tracker port that is built once and shared, When the newest question number is read again and again, Then the first read scans the comments of the last three days, a later read scans only the comments changed since the last scan, the queue and the decision titles are read again only after the time to live, a failed read keeps the memory as it was, a window of many pages is read page by page until a short page, and a scan that stops half way goes on from the page it reached', () => {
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

  it('[ADTG-116] a window of many full pages is read page by page until a short page, and a question on a late page is found (valid)', async () => {
    const rig = rigOf();
    rig.state.pages = [
      ...Array.from({ length: 9 }, () => FULL_PAGE),
      `${PLAIN}${COMMENT(2, 'QUESTION Q77 text')}`,
    ];
    expect(await ask(rig)).toBe(77);
    const calls = rig.seen.filter((call) => call[0] === 'api');
    expect(calls.every((call) => !call.includes('--paginate'))).toBe(true);
    expect(calls).toHaveLength(1 + 2 * QUESTION_PAGES_AT_ONCE);
  });

  it('[ADTG-117] a scan that fails on a late page keeps the pages it read, and the next read goes on from there with the same window (exceptional)', async () => {
    const rig = rigOf();
    rig.state.pages = [
      `${COMMENT(1, 'QUESTION Q88 text')}${PLAIN.repeat(99)}`,
      ...Array.from({ length: 8 }, () => FULL_PAGE),
    ];
    rig.state.failPage = 9;
    expect(await ask(rig)).toBe('failure:outage');
    const before = rig.seen.length;
    rig.state.failPage = 0;
    rig.clock.now = START + 5000;
    expect(await ask(rig)).toBe(88);
    const calls = rig.seen.slice(before).filter((call) => call[0] === 'api');
    expect(calls).toHaveLength(QUESTION_PAGES_AT_ONCE);
    expect(calls[0]?.[1]).toContain(`&page=${String(2 + QUESTION_PAGES_AT_ONCE)}`);
    expect(sinceOf(calls[0])).toBe(isoOf(START - QUESTION_WINDOW_MS));
  });

  it('[ADTG-118] a comment with no text or another start is not decoded and does not fail the read (invalid)', async () => {
    const rig = rigOf();
    rig.state.comments = `${JSON.stringify({ id: 3, body: null })}\n${COMMENT(4, 'see QUESTION Q500')}`;
    expect(await ask(rig)).toBe(9);
  });
});
