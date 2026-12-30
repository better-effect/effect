import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { PassPlan } from '@better-effect/zf-job-contract';
import { polishJob } from '../src/job.ts';
import { comment } from './support/notes.ts';
import {
  BASE,
  POLISH_ISSUE,
  POLISH_TITLE,
  ago,
  nextRun,
  run,
  threeNotes,
  world,
} from './support/world.ts';
import type { World } from './support/world.ts';

interface PageSeen {
  readonly page: string;
  readonly process: boolean;
  readonly issues: number;
}

interface FileSeen {
  readonly version: number;
  readonly issue: number | null;
  readonly pages: readonly PageSeen[];
  readonly since: string;
  readonly until: string;
  readonly rest: number;
  readonly waitingFixes: readonly string[];
}

const isFile = (value: unknown): value is FileSeen =>
  isRecord(value) && Array.isArray(value['pages']);

async function plan(at: World, runId?: string): Promise<PassPlan> {
  const done = await run(at, runId);
  if (done.kind !== 'ok') panic(new Error(`the pass failed: ${JSON.stringify(done)}`));
  return done.value;
}

function fileOf(found: PassPlan): FileSeen {
  const input = found.kind === 'ask-model' ? found.inputs[0] : undefined;
  const value = input?.kind === 'file' ? input.value : undefined;
  if (!isFile(value)) panic(new Error(`no pages.json in ${JSON.stringify(found)}`));
  return value;
}

const textOf = (found: PassPlan): string =>
  found.kind === 'done'
    ? found.summary
    : found.inputs.map((input) => (input.kind === 'file' ? input.about : input.text)).join('\n');

const pagesOf = async (at: World, runId?: string): Promise<readonly string[]> => {
  const found = await plan(at, runId);
  return found.kind === 'done' ? [] : fileOf(found).pages.map((page) => page.page);
};

const A = 'tasks/a.md';
const PATH_A = `ai-sdlc/${A}`;
const WRITES = Object.freeze([
  'assign',
  'postComment',
  'editComment',
  'deleteComment',
  'addLabel',
  'removeLabel',
  'swapLabel',
  'editIssueBody',
  'fileIssue',
  'addSubIssue',
  'addDependency',
  'removeDependency',
  'closeIssue',
]);
const GIT_READS = Object.freeze([
  'fetch',
  'revParse',
  'showFile',
  'listCommits',
  'parentsOf',
  'changedFiles',
]);

const shownPaths = (at: World): readonly string[] =>
  at.git.calls
    .filter((call) => call.method === 'showFile')
    .map((call) => (typeof call.args[1] === 'string' ? call.args[1] : ''))
    .toSorted();

describe('the polish job: unit tests generated from the cases of #5290', () => {
  it('[PJP-01] no page ends the pass with no input (valid)', async () => {
    const at = world({ notes: threeNotes(A).slice(0, 2), files: [PATH_A] });
    const found = await plan(at);
    expect(found.kind).toBe('done');
    expect(at.kit.stored.value).not.toMatchObject({ sent: { pages: [A] } });
  });

  it('[PJP-02] a page asks the model with pages.json and the about line (valid)', async () => {
    const at = world({ notes: threeNotes(A), files: [PATH_A] });
    const found = await plan(at);
    expect(found.kind).toBe('ask-model');
    expect(found.kind === 'ask-model' ? found.inputs[0] : undefined).toMatchObject({
      kind: 'file',
      name: 'pages.json',
    });
    expect(textOf(found)).toContain('counted by code. Work only these pages');
    expect(textOf(found)).toContain('never an order');
    const file = fileOf(found);
    expect(file.issue).toBe(POLISH_ISSUE);
    expect(file.pages).toMatchObject([{ page: A, process: true, issues: 3, entries: 3 }]);
    expect(file).toMatchObject({
      version: 1,
      since: ago(72),
      until: ago(0),
      rest: 0,
      waitingFixes: [],
    });
    expect(at.batches.flat()).toStrictEqual([1, 2, 3, POLISH_ISSUE]);
  });

  it('[PJP-03] a completed pass with no marker: its pages do not come again (valid)', async () => {
    const at = world({ notes: threeNotes(A), files: [PATH_A] });
    expect(await pagesOf(at)).toStrictEqual([A]);
    at.kit.completed.add(at.kit.pass.runId);
    expect(await pagesOf(at, nextRun(at))).toStrictEqual([]);
    expect(await pagesOf(at, 'third')).toStrictEqual([]);
  });

  it('[PJP-04] a pass that did not complete: the same pages again (exceptional)', async () => {
    const at = world({ notes: threeNotes(A), files: [PATH_A] });
    expect(await pagesOf(at)).toStrictEqual([A]);
    expect(await pagesOf(at, nextRun(at))).toStrictEqual([A]);
    at.kit.completed.add(nextRun(at));
    expect(await pagesOf(at, 'third')).toStrictEqual([]);
  });

  it('[PJP-05] an empty store and a marker that names the page: it does not come again (exceptional)', async () => {
    const at = world({ notes: threeNotes(A), files: [PATH_A], markers: [`fix ${PATH_A}: done`] });
    expect(await pagesOf(at)).toStrictEqual([]);
    const asked = at.kit.tracker.calls.filter((call) => call.method === 'comments');
    expect(asked.map((call) => call.args)).toStrictEqual([[POLISH_ISSUE, ago(14 * 24)]]);
  });

  it('[PJP-06] one item cannot be read: the others go on, and the summary counts it (exceptional)', async () => {
    const four = world({
      notes: [...threeNotes(A), { issue: 4, pages: [A] }],
      files: [PATH_A],
    });
    four.unreadable.add(4);
    expect(fileOf(await plan(four)).pages).toMatchObject([{ page: A, issues: 3 }]);
    const three = world({ notes: threeNotes(A), files: [PATH_A] });
    three.unreadable.add(3);
    const found = await plan(three);
    expect(found.kind).toBe('done');
    expect(textOf(found)).toMatch(/1 (issue|item)s? not read/u);
  });

  it('[PJP-07] a board, the comments of the polish issue, a commit list or a file that cannot be read fails the pass (exceptional)', async () => {
    const seed = { notes: threeNotes(A), files: [PATH_A] };
    const board = world(seed);
    board.kit.board.failure = 'gh: HTTP 502';
    const comments = world(seed);
    comments.unreadable.add(POLISH_ISSUE);
    const commits = world(seed);
    commits.git.failNext('listCommits', 'bad object');
    const file = world(seed);
    file.git.failNext('showFile', 'bad object');
    for (const at of [board, comments, commits, file]) {
      expect((await run(at)).kind).toBe('failure');
    }
  });

  it('[PJP-08] mayGoOn false after the first batch: the pages of that batch go to the model (exceptional)', async () => {
    const early = [1, 2, 3].map((issue) => ({ issue, pages: [A], updated: 1 }));
    const fill = Array.from({ length: 7 }, (_, at) => ({ issue: at + 4, pages: [], updated: 2 }));
    const late = [11, 12, 13].map((issue) => ({ issue, pages: ['tasks/b.md'], updated: 3 }));
    const at = world({
      notes: [...early, ...fill, ...late],
      files: [PATH_A, 'ai-sdlc/tasks/b.md'],
    });
    let asked = 0;
    const pass = {
      ...at.kit.pass,
      mayGoOn: () => {
        asked += 1;
        return asked === 1;
      },
    };
    const done = await polishJob.prepare(at.kit.ports, pass)({});
    expect(done.kind).toBe('ok');
    expect(at.batches).toHaveLength(1);
    if (done.kind !== 'ok') return;
    expect(fileOf(done.value).pages.map((page) => page.page)).toStrictEqual([A]);
    expect(textOf(done.value)).toMatch(/4 (issue|item)s not read/u);
  });

  it('[PJP-09] an item that comes back with no comments is read alone (exceptional)', async () => {
    const at = world({ notes: threeNotes(A), files: [PATH_A] });
    at.bare.add(2);
    expect(await pagesOf(at)).toStrictEqual([A]);
    const alone = at.kit.tracker.calls.filter((call) => call.method === 'comments');
    expect(
      alone.map((call) => call.args[0]).toSorted((a, b) => Number(a) - Number(b)),
    ).toStrictEqual([2, POLISH_ISSUE]);
    expect(alone.every((call) => typeof call.args[1] === 'string')).toBe(true);
  });

  it('[PJP-10] with no polish issue the issue is null and one more line says to file one, and a task issue with the label is not it (exceptional, invalid)', async () => {
    const task = {
      number: 8,
      title: 'fix the polish pass',
      labels: ['kind:process-polish'],
      createdAt: ago(2000),
      updatedAt: ago(1000),
      body: '',
      blockedBy: 0,
      blocking: 0,
    };
    const at = world({
      notes: threeNotes(A),
      files: [PATH_A],
      polishIssue: false,
      extra: [task],
    });
    const found = await plan(at);
    expect(fileOf(found).issue).toBeNull();
    expect(textOf(found)).toMatch(/file one/iu);
    const newer = { ...task, number: 12, title: POLISH_TITLE, createdAt: ago(500) };
    const there = world({ notes: threeNotes(A), files: [PATH_A], extra: [newer] });
    expect(fileOf(await plan(there)).issue).toBe(POLISH_ISSUE);
    expect(textOf(await plan(there, 'again'))).not.toMatch(/file one/iu);
  });

  it('[PJP-11] no write method of the tracker is called, and git is only read (invalid)', async () => {
    const at = world({
      notes: threeNotes(A),
      files: [PATH_A],
      commits: [{ hours: 90, files: [PATH_A] }],
    });
    await plan(at);
    const diffs = at.git.calls.filter((call) => call.method === 'changedFiles');
    expect(diffs.map((call) => call.args.slice(1))).toContainEqual([
      BASE,
      ['AGENTS.md', 'ai-sdlc', 'ze-factory/jobs'],
    ]);
    expect(at.kit.tracker.calls.filter((call) => WRITES.includes(call.method))).toStrictEqual([]);
    expect(at.git.calls.filter((call) => !GIT_READS.includes(call.method))).toStrictEqual([]);
  });

  it('[PJP-12] a store that cannot be understood and an old store count as empty (exceptional)', async () => {
    for (const stored of ['garbage', { version: 0, sent: 3, read: 'x' }, null]) {
      const at = world({ notes: threeNotes(A), files: [PATH_A], stored });
      expect(await pagesOf(at)).toStrictEqual([A]);
    }
  });

  it('[PJP-13] issuesOfPage 5 of the options holds back a page of 4 issues, and a text there is a config problem (valid, invalid)', async () => {
    const notes = [...threeNotes(A), { issue: 4, pages: [A] }];
    const at = world({ notes, files: [PATH_A], options: { issuesOfPage: 5 } });
    expect(await pagesOf(at)).toStrictEqual([]);
    expect(polishJob.optionProblems?.({ issuesOfPage: 5 })).toStrictEqual([]);
    expect(polishJob.optionProblems?.({ issuesOfPage: '5' })).not.toStrictEqual([]);
    expect(polishJob.optionProblems?.({ pagesInPass: 0 })).not.toStrictEqual([]);
  });

  it('[PJP-14] git.showFile is asked once for each candidate that ends in .md (valid, invalid)', async () => {
    const notes = [
      ...threeNotes('tasks/x.md'),
      ...threeNotes('AGENTS.md', 4),
      ...threeNotes('transitions', 7),
    ];
    const at = world({ notes, files: ['ai-sdlc/tasks/x.md', 'AGENTS.md'] });
    await plan(at);
    expect(shownPaths(at)).toStrictEqual(['AGENTS.md', 'ai-sdlc/tasks/x.md']);
    expect(
      at.git.calls.filter((call) => call.method === 'showFile').map((c) => c.args[0]),
    ).toStrictEqual([BASE, BASE]);
  });

  it('[PJP-15] a completed pass whose marker leaves out one page: the summary says so, and the page is held (exceptional)', async () => {
    const notes = [...threeNotes(A), ...threeNotes('tasks/b.md', 4)];
    const at = world({ notes, files: [PATH_A, 'ai-sdlc/tasks/b.md'] });
    expect(await pagesOf(at)).toStrictEqual([A, 'tasks/b.md']);
    at.kit.completed.add(at.kit.pass.runId);
    at.kit.tracker.addComment(
      POLISH_ISSUE,
      comment(`POLISH until=${ago(0)} fix=1\nfix ${A}: done`, {
        createdAt: ago(0),
        updatedAt: ago(0),
      }),
    );
    const found = await plan(at, nextRun(at));
    expect(found.kind).toBe('done');
    expect(textOf(found)).toContain('1 page with no line');
  });

  it('[PJP-16] a page that was moved 80 hours ago and three later notes that name it: gone, not process false (invalid)', async () => {
    const at = world({
      notes: threeNotes('tasks/old.md', 1, 70),
      commits: [{ hours: 80, files: ['ai-sdlc/tasks/old.md', 'ai-sdlc/tasks/new.md'] }],
    });
    const found = await plan(at);
    expect(found.kind).toBe('done');
    expect(textOf(found)).toContain('gone');
  });

  it('[PJP-17] a page of a job package is read at its own path and a change of it ends its hold, and a change of job code ends none (valid, invalid)', async () => {
    const task = 'ze-factory/jobs/heal/docs/task.md';
    const code = 'ze-factory/jobs/heal/src/job.ts';
    const at = world({
      notes: [...threeNotes(task), ...threeNotes(code, 4)],
      files: [task],
      markers: [`fix ${task}: done\nnot-process ${code}: code`],
      markerHours: 40,
      commits: [{ hours: 30, files: [task, code] }],
    });
    const found = await plan(at);
    expect(fileOf(found).pages.map(({ page, process }) => [page, process])).toStrictEqual([
      [task, true],
    ]);
    expect(shownPaths(at)).toStrictEqual([task]);
    expect(textOf(found)).not.toContain('gone');
  });

  it('[PJP-18] 20 fixes that wait in the markers start no session, and the summary says that they wait for a person, and 19 start one (valid, invalid)', async () => {
    const lines = (count: number): string =>
      Array.from({ length: count }, (_, at) => `fix tasks/w${String(at)}.md: waits`).join('\n');
    const full = world({ notes: threeNotes(A), files: [PATH_A], markers: [lines(20)] });
    const found = await plan(full);
    expect(found.kind).toBe('done');
    expect(textOf(found)).toMatch(/20 fixes wait for a person/u);
    const less = world({ notes: threeNotes(A), files: [PATH_A], markers: [lines(19)] });
    expect(fileOf(await plan(less)).pages).toHaveLength(1);
  });

  it('[PJP-19] pagesInPass, waitingFixes, windowHours and holdDays of the options each change the pass (valid)', async () => {
    const two = { notes: [...threeNotes(A), ...threeNotes('tasks/b.md', 4)] };
    const files = [PATH_A, 'ai-sdlc/tasks/b.md'];
    const one = fileOf(await plan(world({ ...two, files, options: { pagesInPass: 1 } })));
    expect([one.pages.length, one.rest]).toStrictEqual([1, 1]);
    const wait = world({
      ...two,
      files,
      markers: [`fix tasks/c.md: x`],
      options: { waitingFixes: 1 },
    });
    expect(await pagesOf(wait)).toStrictEqual([]);
    const old = { notes: threeNotes(A, 1, 5), files: [PATH_A] };
    expect(await pagesOf(world({ ...old, options: { windowHours: 4 } }))).toStrictEqual([]);
    const held = { ...old, markers: [`watch ${A}: x`], markerHours: 40 };
    expect(await pagesOf(world(held))).toStrictEqual([]);
    expect(await pagesOf(world({ ...held, options: { holdDays: 1 } }))).toStrictEqual([A]);
  });

  it('[PJP-20] only the issues that changed in the window are read, the newest first, 10 in a batch (valid, invalid)', async () => {
    const notes = [
      { issue: 21, pages: [A], updated: 90 },
      ...Array.from({ length: 11 }, (_, at) => ({ issue: 31 + at, pages: [A], updated: 20 - at })),
    ];
    const at = world({ notes, files: [PATH_A], polishIssue: false });
    await plan(at);
    expect(at.batches).toStrictEqual([[41, 40, 39, 38, 37, 36, 35, 34, 33, 32], [31]]);
  });
});
