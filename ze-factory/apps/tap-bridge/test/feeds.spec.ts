import { describe, expect, it } from '@rstest/core';
import { feedOf, roomsOf } from '../src/feeds.ts';
import type { FeedInput } from '../src/feeds.ts';
import { RUNNERS_MS, STATUS_MS } from '../src/config.ts';
import {
  eventsOf,
  notesOf,
  rosterOf,
  runText,
  runnerText,
  sameRoster,
  statusText,
} from '../src/model/feeds.ts';
import type { RosterRow } from '../src/model/feeds.ts';
import { done, failed } from '../src/model/types.ts';
import type { ChatLists, Outcome } from '../src/model/types.ts';

const REPOSITORY = 'owner/name';

function event(id: number, name: string, label?: string, pull = false): unknown {
  return {
    id,
    event: name,
    ...(label === undefined ? {} : { label: { name: label } }),
    issue: {
      number: id + 100,
      title: `title ${String(id)}`,
      ...(pull ? { pull_request: {} } : {}),
    },
  };
}

function row(name: string, summary = 'free', model = 'm1', ended = false): RosterRow {
  return { name, where: `${name} ${model}`, summary, ended };
}

interface World {
  readonly input: FeedInput;
  readonly posts: { role: string; text: string; key: string }[];
  readonly clock: { now: number };
  readonly feeds: {
    events: Outcome<readonly unknown[]>;
    comments: Outcome<readonly unknown[]>;
    rows: Outcome<readonly RosterRow[]>;
  };
  readonly fail: { post: boolean };
}

function world(): World {
  const posts: World['posts'] = [];
  const clock = { now: 1000 };
  const feeds: World['feeds'] = { events: done([]), comments: done([]), rows: done([]) };
  const fail = { post: false };
  const input: FeedInput = {
    repository: REPOSITORY,
    owner: 'owner',
    events: async () => Promise.resolve(feeds.events),
    comments: async () => Promise.resolve(feeds.comments),
    rows: async () => Promise.resolve(feeds.rows),
    post: async (role, text, key) => {
      if (fail.post) return Promise.resolve(failed('offline'));
      posts.push({ role, text, key });
      return Promise.resolve(done(undefined));
    },
    now: () => clock.now,
    keyOf: (reply, part) => `${reply}#${String(part)}`,
    code: 'c1',
  };
  return { input, posts, clock, feeds, fail };
}

function lists(pages: Readonly<Record<string, Outcome<readonly unknown[]>>>): ChatLists {
  return {
    list: async (tool, args) =>
      Promise.resolve(pages[`${tool}:${JSON.stringify(args)}`] ?? done([])),
    make: async () => Promise.resolve(failed('not used')),
  };
}

describe('channel feeds: unit tests generated from this BDD description: Given the events of the repository and the terminals of this computer, When the bridge makes a pass, Then the status channel gets one line for each change of a stage, a wait or a state, the runners channel gets one line for each terminal or model that connects or disconnects, the first pass tells where each feed starts, and a failed read or a failed post is told and tried again', () => {
  it('[FD-01] the events of the tracker are decoded, and an entry with no id, name or issue is dropped (valid, invalid)', () => {
    const events = eventsOf([event(1, 'labeled', 'stage:red', true), { id: 2 }, 'x', undefined]);
    expect(events).toEqual([
      { id: 1, event: 'labeled', label: 'stage:red', number: 101, title: 'title 1', pull: true },
    ]);
  });

  it('[FD-02] the first read gives no line and the newest id, and no event at all gives no id (valid, exceptional)', () => {
    const events = eventsOf([event(7, 'closed'), event(5, 'labeled', 'stage:red')]);
    expect(statusText(events, undefined, REPOSITORY)).toEqual({ text: '', after: 7 });
    expect(statusText([], undefined, REPOSITORY)).toEqual({ text: '', after: undefined });
  });

  it('[FD-03] the newer changes of one issue are one line with a link, oldest issue first (valid)', () => {
    const events = eventsOf([
      event(9, 'merged', undefined, true),
      event(8, 'unlabeled', 'wait:owner'),
      event(7, 'labeled', 'stage:green'),
      event(6, 'closed'),
      {
        id: 10,
        event: 'unlabeled',
        label: { name: 'stage:red' },
        issue: { number: 107, title: 'title 7' },
      },
    ]);
    expect(statusText(events, 6, REPOSITORY)).toEqual({
      text: [
        '- [**#107**](https://github.com/owner/name/issues/107) red → **green**: a worker writes the code — title 7',
        '- [**#108**](https://github.com/owner/name/issues/108) no longer waits for the owner — title 8',
        '- [**PR #109**](https://github.com/owner/name/issues/109) **merged** — title 9',
      ].join('\n'),
      after: 10,
    });
  });

  it('[FD-04] another label and another event give no line, a long title is cut and its markdown signs are taken out (invalid, exceptional)', () => {
    const long = { id: 4, event: 'reopened', issue: { number: 1, title: 't'.repeat(200) } };
    const events = eventsOf([event(2, 'labeled', 'bug'), event(3, 'assigned'), long]);
    const told = statusText(events, 1, REPOSITORY);
    expect(told.text).toBe(
      `- [**#1**](https://github.com/owner/name/issues/1) **reopened** — ${'t'.repeat(90)}…`,
    );
    expect(told.after).toBe(4);
    const marked = { id: 5, event: 'closed', issue: { number: 2, title: 'a [b](c) `d` *e*' } };
    expect(statusText(eventsOf([marked]), 1, REPOSITORY).text.endsWith('— a b (c) d e')).toBe(true);
  });

  it('[FD-05] the first roster names the owner, the counts and what each worker does, and a later one names each change (valid)', () => {
    const before = rosterOf([
      row('w1'),
      row('w2', '#12 plan working 11m', 'codex-1'),
      row('w3', '#13 red-review running'),
      row('w4', '#3050 job free'),
    ]);
    expect(runnerText(undefined, before, 'owner', REPOSITORY).split('\n')).toEqual([
      '**Workers of owner on this computer: 4 — 2 at work, 2 free**',
      '',
      '- **w1** (m1) is free',
      '- **w2** (codex-1) writes the plan of [#12](https://github.com/owner/name/issues/12)',
      '- **w3** (m1) reviews the tests of [#13](https://github.com/owner/name/issues/13)',
      '- **w4** (m1) is free',
    ]);
    const now = rosterOf([
      row('w1', '#14 green working 1m'),
      row('w2', 'free', 'codex-1'),
      row('w3', '#13 red-review running 9m', 'm2'),
      row('w5'),
    ]);
    expect(runnerText(before, now, 'owner', REPOSITORY).split('\n')).toEqual([
      '- **w1** (m1) writes the code of [#14](https://github.com/owner/name/issues/14)',
      '- **w2** (codex-1) is free',
      '- **w3** (m2) changed its model from m1',
      '- **w4** disconnected',
      '- **w5** (m1) connected and is free',
    ]);
  });

  it('[FD-06] an ended terminal is not in the roster, a worker with no labels is free with no model, an unknown stage is named, and equal rosters give no line (invalid, exceptional)', () => {
    const bare = { name: 'w2', where: undefined, summary: undefined, ended: false };
    const roster = rosterOf([row('w1', 'free', 'm1', true), bare, row('w3', '#5 new-stage x')]);
    expect(roster).toEqual({
      w2: { model: '', task: 'free' },
      w3: { model: 'm1', task: '#5 new-stage' },
    });
    expect(runnerText(undefined, {}, 'owner', REPOSITORY)).toBe(
      '**Workers of owner on this computer: 0 — 0 at work, 0 free**',
    );
    const told = runnerText(undefined, roster, 'owner', REPOSITORY);
    expect(told).toContain('- **w2** is free');
    expect(told).toContain('works on [#5](https://github.com/owner/name/issues/5) (new-stage)');
    expect(runnerText(roster, roster, 'owner', REPOSITORY)).toBe('');
    expect(sameRoster(roster, { ...roster })).toBe(true);
    expect(sameRoster(roster, { w2: { model: '', task: 'free' } })).toBe(false);
    expect(
      sameRoster({ w2: { model: 'a', task: 'free' } }, { w2: { model: 'b', task: 'free' } }),
    ).toBe(false);
  });

  it('[FD-07] the first pass posts where each feed starts and keeps the newest event (valid)', async () => {
    const run = world();
    run.feeds.events = done([event(5, 'closed')]);
    run.feeds.rows = done([row('w1')]);
    const pass = await feedOf(run.input)({ after: 1, own: [] });
    expect(pass).toEqual({ state: { after: 1, own: [], events: 5 }, failure: undefined });
    expect(run.posts).toEqual([
      {
        role: 'status',
        text: 'The bridge watches owner/name. Changes show here.',
        key: 'status-5-undefined#0',
      },
      {
        role: 'runners',
        text: '**Workers of owner on this computer: 1 — 0 at work, 1 free**\n\n- **w1** (m1) is free',
        key: 'runners-c1-1#0',
      },
    ]);
  });

  it('[FD-08] a feed waits its own time, then posts the new lines; a roster change is told only when two reads agree (valid)', async () => {
    const run = world();
    run.feeds.events = done([event(5, 'closed')]);
    const feed = feedOf(run.input);
    const first = await feed({ after: 1, own: [] });
    run.posts.length = 0;
    run.feeds.events = done([event(6, 'labeled', 'stage:red'), event(5, 'closed')]);
    run.feeds.rows = done([row('w1')]);
    expect((await feed(first.state)).state).toBe(first.state);
    expect(run.posts).toEqual([]);
    run.clock.now += Math.max(STATUS_MS, RUNNERS_MS);
    const second = await feed(first.state);
    expect(second.state.events).toBe(6);
    expect(run.posts.map((post) => post.role)).toEqual(['status']);
    run.clock.now += RUNNERS_MS;
    await feed(second.state);
    expect(run.posts.at(-1)).toMatchObject({
      role: 'runners',
      text: '- **w1** (m1) connected and is free',
    });
  });

  it('[FD-09] a failed read or a failed post is the failure of the feed and keeps the state for the next try (exceptional)', async () => {
    const run = world();
    run.feeds.events = failed('no network');
    run.feeds.rows = failed('no host');
    const start = { after: 1, own: [] };
    expect(await feedOf(run.input)(start)).toEqual({ state: start, failure: 'status: no network' });
    run.feeds.events = done([event(5, 'closed')]);
    run.feeds.rows = done([]);
    run.fail.post = true;
    const feed = feedOf(run.input);
    expect(await feed(start)).toEqual({ state: start, failure: 'status: offline' });
    run.fail.post = false;
    run.clock.now += Math.max(STATUS_MS, RUNNERS_MS);
    expect((await feed(start)).state.events).toBe(5);
    expect(run.posts.map((post) => post.role)).toEqual(['status', 'runners']);
  });

  it('[FD-10] the rooms of the feeds are the status and runners channels of the workspace that holds the desk (valid, invalid, exceptional)', async () => {
    const channels = [
      { roomId: 'r-desk', name: 'o-desk' },
      { roomId: 'r-status', name: 'o-status' },
      { roomId: 'r-run', name: 'o-runners' },
    ];
    const chat = lists({
      'list_workspaces:{}': done([{ workspaceId: 'w0' }, { workspaceId: 'w1' }]),
      'list_channels:{"workspaceId":"w0"}': done([{ roomId: 'other', name: 'x-status' }]),
      'list_channels:{"workspaceId":"w1"}': done(channels),
    });
    expect(await roomsOf(chat, 'r-desk')).toEqual(done({ status: 'r-status', runners: 'r-run' }));
    expect(await roomsOf(chat, 'r-none')).toEqual(done({ status: undefined, runners: undefined }));
    const broken = lists({ 'list_workspaces:{}': failed('401') });
    expect((await roomsOf(broken, 'r-desk')).kind).toBe('failure');
  });

  it('[FD-11] a stage change names where the issue came from, also from an older event, and says what happens now (valid)', () => {
    const at = (id: number, name: string, label: string): unknown => ({
      id,
      event: name,
      label: { name: label },
      issue: { number: 7, title: 't' },
    });
    const older = [at(1, 'labeled', 'stage:plan'), at(2, 'labeled', 'stage:plan-review')];
    const forward = statusText(eventsOf(older), 1, REPOSITORY).text;
    expect(forward).toContain('plan → **plan-review**: a reviewer checks the plan — t');
    const back = statusText(eventsOf([...older, at(3, 'labeled', 'stage:plan')]), 2, REPOSITORY);
    expect(back.text).toContain('sent back from plan-review to **plan**: a worker writes the plan');
  });

  it('[FD-12] a stage with no known start says only where the issue is now, and a removed stage alone gives no line (invalid, exceptional)', () => {
    const now = statusText(eventsOf([event(5, 'labeled', 'stage:approval')]), 1, REPOSITORY);
    expect(now.text).toContain('now in **approval**: it waits for the approval of the owner');
    const other = statusText(eventsOf([event(6, 'labeled', 'stage:new-one')]), 1, REPOSITORY);
    expect(other.text).toContain('now in **new-one** — title 6');
    const left = statusText(eventsOf([event(7, 'unlabeled', 'stage:plan')]), 1, REPOSITORY);
    expect(left).toEqual({ text: '', after: 7 });
  });

  it('[FD-13] the note of an issue is its newest marker comment as a plain sentence, with no claim, release or trace (valid, invalid, exceptional)', () => {
    const said = (number: number, body: string): unknown => ({
      issue_url: `https://api.github.com/repos/owner/name/issues/${String(number)}`,
      body,
    });
    const notes = notesOf([
      said(105, 'TRACE worker=w1'),
      said(105, 'CLAIM stage=plan-review worker=w1'),
      said(105, 'PLAN READY round=4 planner=w2\nmore text'),
      said(105, 'VERDICT: APPROVED'),
      said(106, 'thanks, looks good'),
      said(108, '## Q485: Which cases?'),
      said(107, `PLAN GAP: ${'x'.repeat(300)}`),
      { body: 'VERDICT: no issue' },
      'x',
    ]);
    expect(notes[105]).toBe('The plan is ready (round 4). — by w2');
    expect(notes[106]).toBeUndefined();
    expect(notes[108]).toBe('A question waits for the owner: Q485: Which cases?');
    expect(notes[107]).toHaveLength(201);
    const told = statusText(eventsOf([event(5, 'labeled', 'stage:red')]), 1, REPOSITORY, notes);
    expect(told.text.split('\n')[1]).toBe('  - The plan is ready (round 4). — by w2');
  });

  it('[FD-14] the feed adds the note of the last marker under a status line, and a failed read of the comments keeps the line (valid, exceptional)', async () => {
    const run = world();
    run.feeds.events = done([event(5, 'closed')]);
    const feed = feedOf(run.input);
    const first = await feed({ after: 1, own: [] });
    run.feeds.events = done([event(6, 'labeled', 'stage:red'), event(5, 'closed')]);
    run.feeds.comments = done([
      { issue_url: 'https://api.github.com/repos/owner/name/issues/106', body: 'PLAN READY' },
    ]);
    run.clock.now += STATUS_MS;
    const second = await feed(first.state);
    expect(run.posts.at(-1)?.text).toContain('\n  - The plan is ready.');
    run.feeds.events = done([event(7, 'labeled', 'stage:green')]);
    run.feeds.comments = failed('no network');
    run.clock.now += STATUS_MS;
    await feed(second.state);
    expect(run.posts.at(-1)?.text).toContain('now in **green**');
    expect(run.posts.at(-1)?.text).not.toContain('\n  - ');
  });

  it('[FD-15] a note names the worker, the model, the computer and the account, from the marker or from the claim before it (valid)', () => {
    const said = (number: number, login: string, body: string): unknown => ({
      issue_url: `https://api.github.com/repos/owner/name/issues/${String(number)}`,
      user: { login },
      body,
    });
    const events = eventsOf([event(1, 'closed'), { ...sameTitle(9, 'title 1') }]);
    const notes = notesOf(
      [
        said(109, 'vika', 'VERDICT: APPROVED'),
        said(50, 'vika', 'CLAIM stage=code-review worker=other model=m0'),
        said(101, 'me', 'CLAIM stage=code-review worker=me/mac/w9 model=m9'),
        said(101, 'vika', 'CLAIM stage=code-review worker=vl-2 model=m2'),
        said(7, 'me', 'RED READY round=1 worker=me/mac/w3 model=m3 sha=abc'),
      ],
      events,
    );
    expect(notes[109]).toBe('The reviewer approved it. — by vl-2 (m2), a runner of vika');
    expect(notes[7]).toBe(
      'The failing tests are ready (round 1). — by w3 (m3) on mac, a runner of me',
    );
  });

  it('[FD-16] a note with no claim of the same account names only the account, and a note with no account names nobody (invalid, exceptional)', () => {
    const said = (login: string | undefined, body: string, number: number): unknown => ({
      issue_url: `https://api.github.com/repos/owner/name/issues/${String(number)}`,
      ...(login === undefined ? {} : { user: { login } }),
      body,
    });
    const notes = notesOf([
      said('vika', 'VERDICT: APPROVED', 5),
      said('me', 'CLAIM stage=code-review worker=me/mac/w9 model=m9', 5),
      said(undefined, 'MERGE CONFLICT', 6),
    ]);
    expect(notes[5]).toBe('The reviewer approved it. — by a runner of vika');
    expect(notes[6]).toBe('The branch has a merge conflict.');
  });

  it('[FD-17] each new trace comment is one line with the issue, the worker, the outcome and the cost, oldest first; the first read gives no line (valid)', () => {
    const trace = (id: number, number: number, body: string): unknown => ({
      id,
      issue_url: `https://api.github.com/repos/owner/name/issues/${String(number)}`,
      user: { login: 'me' },
      body,
    });
    const comments = [
      trace(
        9,
        3050,
        'TRACE worker=me/mac/w2 model=m2 outcome=completed tokens=1500000 cost=0.5 issue=12 stage=green',
      ),
      trace(8, 7, 'VERDICT: APPROVED'),
      trace(7, 7, 'TRACE worker=me/mac/w1 model=m1 outcome=blocked tokens=unknown cost=unknown'),
      trace(5, 7, 'TRACE worker=old outcome=completed'),
    ];
    expect(runText(comments, undefined, REPOSITORY)).toEqual({ text: '', after: 9 });
    expect(runText(comments, 5, REPOSITORY)).toEqual({
      text: [
        '- [**#7**](https://github.com/owner/name/issues/7) run ended — w1 (m1) on mac, a runner of me: stopped, because the work is blocked — cost not reported',
        '- [**#12**](https://github.com/owner/name/issues/12) run ended — w2 (m2) on mac, a runner of me: finished the work (green) — 1.5M tokens, $0.50',
      ].join('\n'),
      after: 9,
    });
  });

  it('[FD-18] no comment gives no cursor, and a feed posts a run line also when no label changed (invalid, exceptional)', async () => {
    expect(runText([], undefined, REPOSITORY)).toEqual({ text: '', after: undefined });
    expect(runText([], 4, REPOSITORY)).toEqual({ text: '', after: 4 });
    const run = world();
    run.feeds.events = done([event(5, 'closed')]);
    const said = (id: number): unknown => ({
      id,
      issue_url: 'https://api.github.com/repos/owner/name/issues/7',
      body: 'TRACE worker=w1 outcome=completed tokens=2000 cost=0.01',
    });
    run.feeds.comments = done([said(1)]);
    const feed = feedOf(run.input);
    const first = await feed({ after: 1, own: [] });
    expect(first.state).toMatchObject({ events: 5, traces: 1 });
    run.feeds.comments = done([said(2), said(1)]);
    run.clock.now += STATUS_MS;
    const second = await feed(first.state);
    expect(second.state.traces).toBe(2);
    expect(run.posts.at(-1)?.text).toContain(
      'run ended — w1: finished the work — 2k tokens, $0.01',
    );
  });
});

function sameTitle(id: number, title: string): object {
  return { id, event: 'merged', issue: { number: id + 100, title, pull_request: {} } };
}
