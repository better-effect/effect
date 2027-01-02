import { learningRecords, learningRecord } from '@better-effect/zf-job-contract';
import { ok, panic } from '@better-effect/kernel';
import { jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import { digest } from '../src/history.ts';
import type { InitialOrder, ComparisonPort } from '@better-effect/zf-job-contract';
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
function rig(filing = false, comparison?: ComparisonPort) {
  const { ports, pass, tracker, clock } = jobPortsKit({
    job: 'review-learning',
    options: { since: isoOf(SAMPLE_TIME - 60000), tracking: 5, prompts: ['self.md'] },
    issues: [sampleIssue({ number: 5 })],
    comments: { 3: [filing ? { ...finding, body: 'Follow-up filed: #17' } : finding] },
  });
  const git = fakeGit({
    files: {
      [`${ports.state().baseRef}:${ports.setup.config.processFolder}/self.md`]:
        'Does the input match?',
    },
  });
  const notes = () => tracker.commentsOf(5);
  const changes = {
    itemsSince: () => async () => Promise.resolve(ok({ rows: [], whole: true })),
    newestEvents: () => async () => Promise.resolve(ok({ ids: [], edges: [] })),
    threadStates: (ids: readonly number[]) => async () =>
      Promise.resolve(
        ok(
          ids.map((number) => ({
            number,
            kind: 'Issue' as const,
            state: 'CLOSED' as const,
            updatedAt: finding.updatedAt,
          })),
        ),
      ),
  };
  const review = async (archive: readonly InitialOrder[], active = true, held = true) => {
    await clock.advance(1000);
    const initialOrders = (threads: ReadonlySet<number>) => async () =>
      Promise.resolve(ok(archive.filter((o) => threads.has(o.issue) || threads.has(o.pull ?? 0))));
    return reviewLearningJob.prepare(
      { ...ports, comparison, git, initialOrders, tracker: { ...tracker, changes } },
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

describe('durable replay manifests', () => {
  it('finalizes the reported inventory even when the next host has only a subset', async () => {
    const { review, settle, notes } = rig();
    const all = [order, { ...order, runId: 'second' }];
    expect(await review(all)).toMatchObject({ value: { kind: 'ask-model' } });
    await settle([order]);
    expect(await review(all)).toMatchObject(done);
    expect(notes()).toHaveLength(3);
  });
  it('settles an interrupted late report without asking another host to repeat it', async () => {
    const { review, settle, notes } = rig();
    await review([]);
    await settle([]);
    const all = [order, { ...order, runId: 'second' }];
    await review(all);
    await settle([order]);
    expect(await review(all)).toMatchObject(done);
    expect(notes()).toHaveLength(6);
  });
  it('includes the known target of a late filing without claiming a new change', async () => {
    const { review, settle } = rig(true);
    await review([]);
    await settle([]);
    const late = await review([order]);
    expect(late).toMatchObject({
      value: {
        kind: 'ask-model',
        inputs: [{ value: { targets: [{ number: 17, previous: 'CLOSED', state: 'CLOSED' }] } }],
      },
    });
    expect(JSON.stringify(late)).toContain(
      '1 confirmed issue targets, 0 pull references, 0 unresolved, 0 target changes',
    );
    expect(await review([order])).toEqual(late);
    await settle([order]);
    expect(await review([order])).toMatchObject(done);
  });
  it('splits a receipt larger than one comment before advancing coverage', async () => {
    const { review, settle, notes } = rig();
    const all = Array.from({ length: 1009 }, (_, i) => ({ ...order, runId: String(i) }));
    await review(all);
    await settle(all);
    expect(Math.max(...notes().map((n) => n.body.length))).toBeLessThan(65536);
    expect(await review(all)).toMatchObject(done);
  });
});

describe('paged learning records', () => {
  it('repairs a lost page acknowledgement without repeating the model or duplicating the page', async () => {
    const { review, tracker, notes } = rig();
    const all = Array.from({ length: 1009 }, (_, i) => ({ ...order, runId: String(i) }));
    await review(all);
    const window = notes().at(-1)?.body.split('\n')[0] ?? '';
    const key = window.split(' ').at(-1) ?? '';
    await tracker.postComment(5, `LEARNING REPORT ${key}\nEvidence: reviewed`)({});
    tracker.failNext('postComment', 'outage', { applied: true });
    const failed = await review([]);
    expect(failed.kind).not.toBe('ok');
    expect(notes().at(-1)?.body).toMatch(/^LEARNING PART /u);
    expect(notes().some((n) => n.body.startsWith('LEARNING COVERAGE '))).toBe(false);
    const count = notes().length;
    expect(await review([], true, false)).toMatchObject(done);
    expect(notes()).toHaveLength(count);
    expect(await review([])).toMatchObject(done);
    expect(notes()).toHaveLength(count + 2);
    expect(await review(all)).toMatchObject(done);
    expect(learningRecords(notes())).toHaveLength(3);
  });
  it('requires all trusted pages before reading oversized targets or comparisons', () => {
    for (const kind of ['WINDOW', 'COVERAGE', 'LINKS']) {
      const record = `LEARNING ${kind} value\n${'🐣'.repeat(70000)}`;
      const parts = learningRecord(record).map((body, i) => ({ ...finding, id: i + 1, body }));
      expect(Math.max(...parts.map((p) => p.body.length))).toBeLessThan(65536);
      expect(learningRecords(parts.toReversed()).map((n) => n.body)).toEqual([record]);
      expect(learningRecords(parts.slice(1))).toEqual([]);
      expect(
        learningRecords(parts.map((n) => (n.id === 2 ? { ...n, trusted: false } : n))),
      ).toEqual([]);
      expect(
        learningRecords(parts.map((n) => (n.id === 1 ? { ...n, body: `${n.body}edited` } : n))),
      ).toEqual([]);
    }
  });
});

describe('learning window upgrades', () => {
  it('settles an interrupted legacy report with matching inputs without posting another window', async () => {
    const { review, settle, notes, tracker } = rig(true);
    await review([order]);
    const current = notes()[0];
    const legacy = current?.body.split('\nOrders ')[0] ?? '';
    await tracker.editComment(current?.id ?? 0, legacy)({});
    await settle([order]);
    expect(notes()).toHaveLength(3);
    expect(await review([order])).toMatchObject(done);
    expect(notes()).toHaveLength(3);
  });
  it('uses the newer report for a duplicate header when an older report predates the pending window', async () => {
    const { review, settle, notes, tracker } = rig();
    await review([order]);
    const current = notes()[0]?.body ?? '';
    const key = current.split('\n')[0]?.split(' ').at(-1) ?? '';
    await tracker.postComment(5, `LEARNING REPORT ${key}\nEvidence: prior report`)({});
    await tracker.postComment(5, current)({});
    await settle([order]);
    expect(notes()).toHaveLength(5);
    expect(notes().at(-1)?.body).toContain(`report=${String(notes()[3]?.id)}`);
    expect(await review([order])).toMatchObject(done);
  });
});

describe('legacy comparison verification', () => {
  it('retains the verified comparison from before link manifests existed', async () => {
    const comparison: ComparisonPort = {
      revision: 'legacy',
      flip: () => false,
      perform: () => async () =>
        Promise.resolve(ok({ kind: 'done', output: 'content', environment: 'same' })),
      evaluate: () => async () =>
        Promise.resolve(
          ok({
            kind: 'judged',
            first: 'omitted',
            second: 'fixed',
            winner: 'second',
            reason: 'fixed',
          }),
        ),
    };
    const { review, tracker, notes } = rig(false, comparison);
    await review([order]);
    const window = notes()[0];
    const key = window?.body.split('\n')[0]?.split(' ').at(-1) ?? '';
    const trial = [
      `LEARNING TRIAL ${key}`,
      'Before: -',
      'After: Is the evidence current?',
      `Case: ${order.runId} | ${finding.url} | stale | Uses current evidence`,
    ].join('\n');
    await tracker.postComment(5, trial)({});
    await review([order]);
    const proof = notes().find((n) => n.body.startsWith('LEARNING COMPARISON '));
    if (!proof || !window) return panic(new Error('Missing fixture evidence'));
    const links = notes().find((n) => n.body.startsWith('LEARNING LINKS '));
    if (links) await tracker.deleteComment(links.id)({});
    await tracker.editComment(window.id, window.body.split('\nOrders ')[0] ?? '')({});
    await tracker.postComment(
      5,
      `LEARNING REPORT ${key}\nEvidence: improved\nComparison: ${proof.url}\nRecommend: clarify evidence`,
    )({});
    expect(await review([order])).toMatchObject(done);
    expect(notes().at(-1)?.body).toContain(`Comparison: ${proof.url} ${digest(proof.body)}`);
  });
});

describe('overlapping discoveries and retries', () => {
  it('keeps an earlier finding when a fresh finding and a previously missing order arrive together', async () => {
    const { review, settle, clock, tracker } = rig();
    await review([]);
    await settle([]);
    const next = {
      ...finding,
      id: 9,
      createdAt: isoOf(clock.now() + 1),
      updatedAt: isoOf(clock.now() + 1),
      url: finding.url.replace('-8', '-9'),
    };
    tracker.addComment(3, next);
    const plan = await review([order]);
    expect(plan).toMatchObject({
      value: {
        kind: 'ask-model',
        inputs: [{ value: { orders: [order], rows: [{ url: next.url }, { url: finding.url }] } }],
      },
    });
    expect(await review([order])).toEqual(plan);
    await settle([order]);
    expect(await review([order])).toMatchObject(done);
  });
  it('settles an earlier confirmed report when a duplicate identical window has no newer report', async () => {
    const { review, notes, tracker } = rig();
    await review([order]);
    const window = notes()[0]?.body ?? '';
    const key = window.split('\n')[0]?.split(' ').at(-1) ?? '';
    await tracker.postComment(5, `LEARNING REPORT ${key}\nEvidence: prior report`)({});
    await tracker.postComment(5, window)({});
    expect(await review([order])).toMatchObject(done);
    expect(notes().at(-1)?.body).toContain(`report=${String(notes()[1]?.id)}`);
    expect(await review([order])).toMatchObject(done);
    expect(notes()).toHaveLength(4);
    await tracker.postComment(5, `LEARNING REPORT ${key}\nEvidence: delayed report`)({});
    expect(await review([order])).toMatchObject(done);
    expect(notes()).toHaveLength(5);
  });
});
