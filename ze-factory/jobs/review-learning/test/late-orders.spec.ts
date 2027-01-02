import { ok } from '@better-effect/kernel';
import { jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { InitialOrder } from '@better-effect/zf-job-contract';
import { isoOf } from '@better-effect/zf-model';
import { SAMPLE_REPOSITORY, SAMPLE_TIME, sampleIssue, fakeGit } from '@better-effect/zf-testkit';
import { describe, it, expect } from '@rstest/core';
import { reviewLearningJob } from '../src/job.ts';

const finding = {
  id: 8,
  trusted: true,
  author: 'octo',
  createdAt: isoOf(SAMPLE_TIME - 10000),
  updatedAt: isoOf(SAMPLE_TIME - 10000),
  body: 'VERDICT: CHANGES_REQUESTED\nFINDING #3/F1 escaped stale evidence',
  url: `https://github.com/${SAMPLE_REPOSITORY}/pull/3#issuecomment-8`,
};
const order: InitialOrder = {
  stage: 'red',
  issue: 1,
  pull: 3,
  started: SAMPLE_TIME - 20000,
  runId: 'original',
  model: 'fixture',
  vendor: 'fixture',
  revision: 'a'.repeat(40),
  fingerprint: 'b'.repeat(64),
};
const done = { value: { kind: 'done' } };
function rig() {
  const { ports, pass, tracker, clock } = jobPortsKit({
    job: 'review-learning',
    options: { since: isoOf(SAMPLE_TIME - 60000), tracking: 5, prompts: ['self.md'] },
    issues: [sampleIssue({ number: 5 })],
    comments: { 3: [finding] },
  });
  const git = fakeGit({
    files: {
      [`${ports.state().baseRef}:${ports.setup.config.processFolder}/self.md`]:
        'Does the input match?',
    },
  });
  const notes = () => tracker.commentsOf(5);
  const review = async (archive: readonly InitialOrder[], active = true, held = true) => {
    await clock.advance(1000);
    const initialOrders = (threads: ReadonlySet<number>) => async () =>
      Promise.resolve(ok(archive.filter((o) => threads.has(o.issue) || threads.has(o.pull ?? 0))));
    return reviewLearningJob.prepare(
      { ...ports, git, initialOrders },
      {
        ...pass,
        startedAt: clock.now(),
        mayGoOn: () => active,
        stillHeld: () => async () => Promise.resolve(ok(held)),
      },
    )({});
  };
  const settle = async (archive: readonly InitialOrder[]) => {
    const window = notes().findLast((c) => c.body.startsWith('LEARNING WINDOW '));
    const key = window?.body.split('\n')[0]?.split(' ').at(-1);
    await tracker.postComment(5, `LEARNING REPORT ${String(key)}\nEvidence: reviewed sources`)({});
    expect(await review(archive)).toMatchObject(done);
    expect(notes().at(-1)?.body).toContain(` ${String(key)} report=`);
  };
  return { review, settle, notes, tracker, clock };
}

describe('late original orders', () => {
  it('revisits covered findings with the original URL when inputs become readable, then stays quiet across machines', async () => {
    const { review, settle, notes } = rig();
    const missing = [{ ...order, fingerprint: undefined }];
    expect(await review(missing)).toMatchObject({ value: { kind: 'ask-model' } });
    await settle(missing);
    expect(await review(missing)).toMatchObject(done);
    expect(await review([order], false)).toMatchObject(done);
    expect(await review([order], true, false)).toMatchObject(done);
    expect(notes()).toHaveLength(3);
    const ready = await review([order]);
    expect(ready).toMatchObject({
      value: {
        kind: 'ask-model',
        inputs: [{ value: { orders: [order], rows: [{ url: finding.url }] } }],
      },
    });
    expect(await review([])).toMatchObject(done);
    expect(notes()).toHaveLength(4);
    expect(await review([order])).toEqual(ready);
    await settle([order]);
    expect(await review([])).toMatchObject(done);
    expect(await review([order])).toMatchObject(done);
    const changed = { ...order, fingerprint: 'c'.repeat(64) };
    expect(await review([changed])).toMatchObject({ value: { kind: 'ask-model' } });
    await settle([changed]);
    expect(await review([order])).toMatchObject(done);
    expect(await review([changed])).toMatchObject(done);
    expect(notes()).toHaveLength(9);
  });
  it('sends only newly available orders and keeps the earliest cutoff across the issue and pull', async () => {
    const { review, settle, tracker } = rig();
    const earlier = {
      ...finding,
      id: 7,
      createdAt: isoOf(order.started - 1),
      updatedAt: isoOf(order.started - 1),
      url: finding.url.replace('pull/3#issuecomment-8', 'issues/1#issuecomment-7'),
    };
    tracker.addComment(1, earlier);
    const original = { ...order, issue: 25 };
    await review([original]);
    await settle([original]);
    const fresh = { ...original, runId: 'other' };
    const inventory = [order, original, fresh];
    expect(await review(inventory)).toMatchObject({
      value: { kind: 'ask-model', inputs: [{ value: { orders: [fresh] } }] },
    });
    await settle(inventory);
    expect(await review(inventory)).toMatchObject(done);
  });
  it('does not wake on hindsight, unreadable inputs or an unrelated order', async () => {
    const { review, settle, notes } = rig();
    await review([]);
    await settle([]);
    expect(
      await review([
        { ...order, started: Date.parse(finding.createdAt) },
        { ...order, pull: 4 },
        { ...order, fingerprint: undefined },
      ]),
    ).toMatchObject(done);
    expect(notes()).toHaveLength(3);
  });
});

describe('durable archive link recovery', () => {
  it('refuses an older copy of a finding after the fresh source loses trust', async () => {
    const { review, settle, notes, tracker } = rig();
    await review([]);
    await settle([]);
    tracker.addComment(3, { ...finding, trusted: false, updatedAt: isoOf(SAMPLE_TIME - 1) });
    expect(await review([order])).toMatchObject(done);
    expect(notes()).toHaveLength(3);
  });
  it('lets a host with no original order process fresh evidence without falsely covering the pending archive', async () => {
    const { review, settle, notes, tracker, clock } = rig();
    await review([]);
    await settle([]);
    await review([order]);
    const fresh = {
      ...finding,
      id: 9,
      createdAt: isoOf(clock.now() + 1),
      updatedAt: isoOf(clock.now() + 1),
      url: finding.url.replace('-8', '-9'),
    };
    tracker.addComment(3, fresh);
    expect(await review([])).toMatchObject({
      value: { kind: 'ask-model', inputs: [{ value: { rows: [{ url: fresh.url }], orders: [] } }] },
    });
    await settle([]);
    expect(await review([order])).toMatchObject({ value: { kind: 'ask-model' } });
    await settle([order]);
    expect(await review([order])).toMatchObject(done);
    expect(notes().filter((n) => n.body.startsWith('LEARNING COVERAGE '))).toHaveLength(3);
  });
  it('keeps archive receipts small and does not reprocess an unchanged subset from another host', async () => {
    const { review, settle, notes } = rig();
    const many = Array.from({ length: 543 }, (_, index) => ({
      ...order,
      runId: `private-run-${String(index)}`,
    }));
    await review(many);
    await settle(many);
    const line = notes().at(-1)?.body ?? '';
    expect(line).toContain('Orders ');
    expect(line).not.toContain('private-run-');
    expect(line.length).toBeLessThan(65536);
    expect(await review(many.slice(50))).toMatchObject(done);
    expect(notes()).toHaveLength(3);
  });
});
