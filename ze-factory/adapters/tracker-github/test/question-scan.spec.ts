import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import type { Clock } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import { githubIssues } from '../src/index.ts';
import type { GhRun } from '../src/index.ts';
import { QUESTION_WINDOW_MS } from '../src/newest-question.ts';
import { createdPath, loadMark, oldestOf, saveMark } from '../src/question-scan.ts';

const START = Date.parse('2026-12-20T10:00:00Z');
const HOUR_MS = 3_600_000;
const QUEUE = 730;
const DOWN = new TrackerError({
  message: 'gh: HTTP 502',
  class: 'outage',
  status: 502,
  write: false,
});

interface Row {
  readonly at: number;
  readonly body: string;
  readonly association?: string;
}

interface Rig {
  readonly rows: Row[];
  readonly pages: string[];
  readonly state: { now: number; failPage: number };
  readonly ask: () => Promise<number | string>;
}

function rigOf(file: string | undefined, rows: Row[] = []): Rig {
  const pages: string[] = [];
  const state = { now: START, failPage: 0 };
  const run_: GhRun = (args) => async () => {
    if (args[0] === 'issue') return Promise.resolve(ok('Q5 waits\n'));
    const asked = args[1] ?? '';
    pages.push(asked);
    const page = Number(/&page=(\d+)/u.exec(asked)?.[1] ?? '1');
    if (page === state.failPage) return Promise.resolve(err(DOWN));
    const newest = rows.toSorted((one, two) => two.at - one.at);
    const lines = newest.slice((page - 1) * 100, page * 100).map((row, id) =>
      JSON.stringify({
        id: id + 1,
        body: row.body,
        user: { login: 'alice' },
        author_association: row.association ?? 'OWNER',
        created_at: new Date(row.at).toISOString(),
      }),
    );
    return Promise.resolve(ok(lines.join('\n')));
  };
  const port = githubIssues({
    run: run_,
    repository: 'octo/repo',
    trust: NO_TRUSTED_LOGINS,
    questionScan: file === undefined ? {} : { file },
  });
  const ask = async (): Promise<number | string> => {
    const clock: Clock = { now: () => state.now, sleep: async () => Promise.resolve() };
    const got = await run(port.newestQuestion(QUEUE), {}, { clock });
    return got.kind === 'ok' ? got.value : got.kind;
  };
  return { rows, pages, state, ask };
}

const plain = (count: number, from: number, stepMs: number): Row[] =>
  Array.from({ length: count }, (_, at) => ({ at: from - at * stepMs, body: 'note' }));

describe('question scan by creation time: unit tests generated from this BDD description: Given a repository whose comments are listed from the newest and a file that keeps the last scan, When the newest question number is asked, Then the first scan reads back to the start of the window (QSC-01), a later scan reads one page with a path that never changes (QSC-02), a new process goes on from the file (QSC-03), a question of a person who is no member does not count (QSC-04), a file that is broken, old, from the future or of another queue is not used (QSC-05), a failed page keeps the pages before it (QSC-06), and a file that cannot be written does not fail the read (QSC-07)', () => {
  let folder = '';
  let file = '';
  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'zf-question-scan-'));
    file = path.join(folder, 'question-scan.json');
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[QSC-01] the first scan goes back page by page until a page holds a comment from before the window (valid)', async () => {
    const rows = plain(2000, START, HOUR_MS / 4);
    rows.push({ at: START - QUESTION_WINDOW_MS + 1000, body: 'QUESTION Q41 text' });
    rows.push({ at: START - QUESTION_WINDOW_MS - HOUR_MS * 200, body: 'QUESTION Q99 text' });
    const rig = rigOf(file, rows);
    expect(await rig.ask()).toBe(41);
    expect(rig.pages).toHaveLength(7);
  });

  it('[QSC-02] a later scan reads one page, always with the same path, and finds a new question (valid)', async () => {
    const rig = rigOf(file, plain(500, START, HOUR_MS));
    await rig.ask();
    rig.pages.splice(0);
    rig.state.now += HOUR_MS;
    rig.rows.push({ at: rig.state.now - 10, body: '## Q17: name' });
    expect(await rig.ask()).toBe(17);
    rig.state.now += HOUR_MS;
    expect(await rig.ask()).toBe(17);
    expect(rig.pages).toStrictEqual(Array(2).fill(createdPath('repos/octo/repo', 100)));
  });

  it('[QSC-03] a new process reads one page and keeps the highest number of the file (valid)', async () => {
    const rows = plain(900, START, HOUR_MS / 10);
    rows.push({ at: START - HOUR_MS * 40, body: 'ANSWER Q33 yes' });
    expect(await rigOf(file, rows).ask()).toBe(33);
    const next = rigOf(file, rows);
    next.state.now += 60_000;
    expect(await next.ask()).toBe(33);
    expect(next.pages).toHaveLength(1);
  });

  it('[QSC-04] a question of a person who is no member and a comment with no question start do not count (invalid)', async () => {
    const rig = rigOf(file, [
      { at: START, body: 'QUESTION Q80 text', association: 'NONE' },
      { at: START, body: 'see Q81' },
    ]);
    expect(await rig.ask()).toBe(5);
  });

  it('[QSC-05] a file that is broken, too old, from the future or of another queue gives no mark (invalid)', () => {
    const window = { now: START, ms: QUESTION_WINDOW_MS };
    const mark = { queue: QUEUE, commentsMax: 12, scannedAt: START - 1000 };
    expect(loadMark(undefined, QUEUE, window)).toBeUndefined();
    expect(loadMark(file, QUEUE, window)).toBeUndefined();
    expect(saveMark(file, mark)).toBe(true);
    expect(loadMark(file, QUEUE, window)).toStrictEqual(mark);
    expect(loadMark(file, 1, window)).toBeUndefined();
    expect(loadMark(file, QUEUE, { ...window, now: START - HOUR_MS })).toBeUndefined();
    expect(loadMark(file, QUEUE, { ...window, now: START * 2 })).toBeUndefined();
    for (const text of ['{', '[]', '{"version":2}', '{"version":1,"queue":730}']) {
      writeFileSync(file, text);
      expect(loadMark(file, QUEUE, window)).toBeUndefined();
    }
    expect(oldestOf([{ created_at: 'x' }])).toBeUndefined();
    expect(oldestOf([{}])).toBeUndefined();
  });

  it('[QSC-06] a page that fails fails the read, and the next read goes on after the pages that it has (exceptional)', async () => {
    const rig = rigOf(file, plain(2000, START, HOUR_MS / 20));
    rig.state.failPage = 9;
    expect(await rig.ask()).toBe('failure');
    rig.state.failPage = 0;
    rig.pages.splice(0);
    expect(await rig.ask()).toBe(5);
    expect(rig.pages[0]).toContain('&page=8');
    expect(readFileSync(file, 'utf8')).not.toContain('note');
  });

  it('[QSC-07] a file that cannot be written does not fail the read (exceptional)', async () => {
    const blocker = path.join(folder, 'plain');
    writeFileSync(blocker, '');
    const inside = path.join(blocker, 'mark.json');
    expect(saveMark(inside, { queue: 1, commentsMax: 1, scannedAt: 1 })).toBe(false);
    expect(saveMark(undefined, { queue: 1, commentsMax: 1, scannedAt: 1 })).toBe(false);
    expect(await rigOf(inside).ask()).toBe(5);
  });
});
