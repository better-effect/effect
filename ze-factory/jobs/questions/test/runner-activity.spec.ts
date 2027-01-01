import { boardIssue } from '@better-effect/zf-job-contract/testkit';
import { describe, it, expect } from '@rstest/core';
import { sampleIssue, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { recentClaims } from '../src/runner-activity.ts';
import { LOG, SWEEP, ago, at, queueWorld, red, start, when, label } from './support/queue-world.ts';

const machine = 'octo/mac';
const log = sampleIssue({ number: LOG, labels: [SWEEP] });
const active = start(6, 'mac', ago(0.1));
const slot = (word: string) => ({ ...active, body: active.body.replace('gpt-6-luna', word) });
const claim = (id: number, h = 1, name = machine) =>
  when(id, h, `CLAIM stage=red worker=${name}/mac-w lease-until=${ago(0)} run=run-${String(id)}`);
const claims = (count: number) => Array.from({ length: count }, (_, i) => claim(50 + i));
const world = (count = 0, runner = active, board = [red()]) =>
  queueWorld({ issues: [log], board, comments: { [LOG]: [runner], 45: claims(count) } });
const notice = '## A runner takes little work';
describe('a runner beats but takes little work', () => {
  it('ignores a spare when its seat has no capacity', async () => {
    expect(await world(0, { ...active, body: `${active.body} available=-` }).run()).not.toContain(
      notice,
    );
    expect(await world(0, { ...active, body: `${active.body} available=mac-w` }).run()).toContain(
      notice,
    );
  });
  it('[QRA-01] counts trusted claims once by creation time for the exact machine', () => {
    const first = claim(1, 3);
    const edited = { ...claim(2, 3.01), updatedAt: ago(0) };
    const notes = [
      first,
      first,
      edited,
      claim(3, 0.5),
      claim(4, -1),
      claim(5, 1, 'octo/mac2'),
      claim(6, 1, 'other/mac'),
      { ...claim(7), trusted: false },
      when(8, 1, 'RELEASED stage=red worker=octo/mac/mac-w lease-until=none reason=waiting'),
    ];
    expect(recentClaims(notes, machine, SAMPLE_TIME)).toEqual([at(3), at(0.5)]);
  });
  it('[QRA-02] reports the machine, three-hour count, time and a waiting issue below ten claims', async () => {
    const body = await world(9).run();
    expect(body).toContain(notice);
    expect(body).toContain('octo/mac');
    expect(body).toContain('9 claims in the last 3 hours');
    expect(body).toContain(ago(1).slice(0, 16).replace('T', ' '));
    expect(body).toContain('can take #1');
    expect(await world(10).run()).not.toContain(notice);
  });
  it('[QRA-03] reports no claims with the start time and keeps a stable queue', async () => {
    const w = world();
    const body = await w.run();
    expect(body).toContain('0 claims in the last 3 hours');
    expect(body).toContain(ago(6).slice(0, 16).replace('T', ' '));
    expect(await w.run()).toBe(body);
    expect(w.tracker.calls.filter((c) => c.method === 'editIssueBody')).toHaveLength(1);
  });
  it('[QRA-04] reads no claims without a waiting issue', async () => {
    const w = world(0, active, []);
    expect(await w.run()).not.toContain(notice);
    expect(w.tracker.calls.some((c) => c.method === 'changedComments')).toBe(false);
    const young = queueWorld({
      issues: [log],
      comments: { [LOG]: [active] },
      labelTimes: { 1: { 'stage:red': label(4) } },
    });
    expect(await young.run()).not.toContain(notice);
    const old = queueWorld({
      issues: [log],
      comments: { [LOG]: [active] },
      labelTimes: { 1: { 'stage:red': label(4.01) } },
    });
    expect(await old.run()).toContain(notice);
  });
  it('[QRA-05] does not name a runner with no eligible slot', async () => {
    for (const marker of [
      slot('gpt-6-luna:job'),
      slot('gpt-6-luna:not-started'),
      { ...active, body: `${active.body} allowed=mac-w:green` },
    ]) {
      expect(await world(0, marker).run()).not.toContain(notice);
    }
    expect(await world(0, active, [red(1, ['kind:person-built'])]).run()).not.toContain(notice);
    expect(await world(0, { ...active, body: `${active.body} allowed=mac-w:red` }).run()).toContain(
      notice,
    );
  });
  it('[QRA-06] distinguishes silence and short observations from low activity', async () => {
    for (const marker of [
      start(6, 'mac', ago(0.51)),
      start(2, 'mac', ago(0.1)),
      { ...active, trusted: false },
    ]) {
      expect(await world(0, marker).run()).not.toContain(notice);
    }
    expect(await world(0, start(3, 'mac', ago(0.5))).run()).toContain(notice);
  });
  it('[QRA-07] reports a failed comment read without a false zero', async () => {
    const w = world();
    w.tracker.failNext('changedComments', 'ambiguous-write');
    const body = await w.run();
    expect(body.toLowerCase()).toContain('not read in this pass: claims');
    expect(body).not.toContain('0 claims');
  });
  it('[QRA-08] one repository read covers multiple machines and keeps counts separate', async () => {
    const w = queueWorld({
      issues: [log],
      comments: { [LOG]: [active, start(6, 'win', ago(0.1), 2)], 45: claims(10) },
    });
    const body = await w.run();
    expect(body).toContain('octo/win');
    expect(body).not.toContain('octo/mac');
    expect(w.tracker.calls.filter((c) => c.method === 'changedComments')).toHaveLength(1);
  });
  it('[QRA-09] a crash ends availability immediately but retains the last beat for silence', async () => {
    const crash = when(
      4,
      0.05,
      `CONTRIBUTE END ${ago(0.05)} start=octo/mac@1 login=octo machine=mac reason=crash runs=0 outcomes=none live-claims=none`,
    );
    const body = await queueWorld({ issues: [log], comments: { [LOG]: [active, crash] } }).run();
    expect(body).not.toContain(notice);
    expect(body).not.toContain('## A runner is silent');
    const renewed = start(4, 'mac', ago(0.1), 8);
    const restarted = await queueWorld({
      issues: [log],
      comments: { [LOG]: [active, renewed, crash] },
    }).run();
    expect(restarted).toContain(notice);
  });
  it('[QRA-10] a held runner or sole held slot or vendor cannot accept work', async () => {
    for (const scope of ['runner', 'slot:mac-w', 'vendor:gpt-6-luna', 'vendor:codex']) {
      const body = `${active.body} held=${scope}:credentials@${ago(1)}>next${ago(-1)}`;
      expect(await world(0, { ...active, body }).run()).not.toContain(notice);
    }
    const body = `${active.body} held=slot:other:credentials@${ago(1)}>next${ago(-1)}`;
    expect(await world(0, { ...active, body }).run()).toContain(notice);
  });
  it('[QRA-11] requires an idle worker when a beat publishes slot states', async () => {
    const beat = (state: string) => ({
      ...active,
      body: `${active.body}\nSLOT mac-w state=${state} since=${ago(1)} item=25 runs=1 skips=none`,
    });
    for (const state of ['works', 'waits-heavy', 'job', 'retired']) {
      expect(await world(0, beat(state)).run()).not.toContain(notice);
    }
    expect(await world(0, beat('idle')).run()).toContain(notice);
  });
  it('[QRA-12] downstream capacity counts fresh work too and leaves urgent work eligible', async () => {
    const body = async (priority: string) =>
      queueWorld(
        {
          issues: [log],
          comments: { [LOG]: [active] },
          board: [red(1, [priority]), boardIssue(2, ['stage:green'])],
          labelTimes: { 1: { 'stage:red': label(6) }, 2: { 'stage:green': label(1) } },
        },
        '- `wip-code`: 1.',
      ).run();
    expect(await body('priority:P2')).not.toContain(notice);
    expect(await body('priority:P0')).toContain(notice);
  });
});
