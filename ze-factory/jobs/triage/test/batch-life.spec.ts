import { describe, expect, it } from '@rstest/core';
import { boardIssue, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import { fakeTracker, samplePull, sampleIssue, SAMPLE_REPOSITORY } from '@better-effect/zf-testkit';
import { value } from '@better-effect/zf-jobs/testkit';
import { runBatches } from '../src/batch-run.ts';
import { finishBatch } from '../src/batch-finish.ts';
import { HOLD, KIND } from '../src/batch-record.ts';

const labels = ['scope:core', 'type:cleanup', 'priority:P2', 'from:code-review'];
function rig(
  conflict = false,
  baseBranch = 'main',
  body = 'Closes #4',
  state: 'merged' | 'open' = 'open',
) {
  const kit = jobPortsKit({
    job: 'triage',
    options: { classifyFrom: '2026-12-01T00:00:00Z', batching: true },
  });
  const rows = [1, 2, 3].map((n) =>
    boardIssue(n, labels, {
      body: `Finding: #12/F${String(n)}\nOrigin: code-review\nFiles: packages/core/src/a.ts\n\n## Acceptance criteria\nRemove legacy imports.`,
    }),
  );
  const issues = rows.map((row) =>
    sampleIssue({ ...row, restId: 100 + row.number, assignees: [] }),
  );
  const tracker = fakeTracker(
    {
      login: 'octo',
      closedAt: { 4: '2027-01-01T10:00:00Z' },
      repository: SAMPLE_REPOSITORY,
      issues,
      pulls: conflict
        ? [samplePull(3, { branch: 'issue-4', mergeable: 'false', baseBranch, body, state })]
        : [],
      parents: { 1: 12 },
    },
    kit.clock,
  );
  const context = { pass: kit.pass, ports: { ...kit.ports, tracker } };
  return {
    tracker,
    run: async () => value(runBatches(context, rows, [])),
    end: async (covered: number[]) =>
      value(finishBatch(context, 4, { reason: 'merged #44', covered: new Set(covered) })),
  };
}
describe('reconciling a batch', () => {
  it('preserves the original parent while linking each unparented member once', async () => {
    const r = rig();
    expect(await r.run()).toEqual([]);
    expect(r.tracker.labelsOf(4)).toContain(KIND);
    expect(r.tracker.labelsOf(4)).not.toContain(HOLD);
    expect(await value(r.tracker.parentIssue(1))).toBe(12);
    expect(await value(r.tracker.parentIssue(2))).toBe(4);
    expect(r.tracker.commentsOf(1).map((c) => c.body)).toEqual(['Batch member of #4']);
    await r.run();
    expect(r.tracker.calls.filter((c) => c.method === 'fileIssue')).toHaveLength(1);
    expect(r.tracker.calls.filter((c) => c.method === 'addSubIssue')).toHaveLength(2);
  });
  it('does not strand the other members if a fresh read finds an owner hold', async () => {
    const r = rig();
    r.tracker.setLabels(2, [...labels, 'wait:owner']);
    expect((await r.run()).map((i) => i.number)).toEqual([1, 2, 3]);
    expect(r.tracker.calls.some((c) => c.method === 'fileIssue')).toBe(false);
  });
  it('resumes a lost create response from the held batch record', async () => {
    const r = rig();
    r.tracker.failNext('fileIssue', 'ambiguous-write', { applied: true });
    await r.run();
    expect(r.tracker.labelsOf(4)).toContain(HOLD);
    await r.run();
    expect(r.tracker.labelsOf(4)).not.toContain(HOLD);
    expect(r.tracker.labelsOf(3)).toContain(HOLD);
    expect(r.tracker.calls.filter((c) => c.method === 'fileIssue')).toHaveLength(1);
  });
  it('releases members that changed or lack proof after merge', async () => {
    const r = rig();
    await r.run();
    r.tracker.setLabels(2, [...labels, HOLD, 'wait:owner']);
    await r.end([1, 2]);
    expect(r.tracker.issueOf(1)?.state).toBe('closed');
    expect(r.tracker.issueOf(2)?.state).toBe('open');
    expect(r.tracker.issueOf(3)?.state).toBe('open');
    expect(r.tracker.labelsOf(2)).toContain('wait:owner');
    for (const n of [1, 2, 3]) expect(r.tracker.labelsOf(n)).not.toContain(HOLD);
  });
  it('uses the trusted membership copy after a description edit and withholds closure', async () => {
    const r = rig();
    await r.run();
    expect(r.tracker.issueOf(4)?.body).toContain('> Remove legacy imports.');
    await value(r.tracker.editIssueBody(4, 'Edited plan'));
    await value(r.tracker.closeIssue(4, 'not planned'));
    await r.run();
    for (const n of [1, 2, 3]) {
      expect(r.tracker.labelsOf(n)).not.toContain(HOLD);
      expect(r.tracker.issueOf(n)?.state).toBe('open');
    }
    expect(await r.run()).toHaveLength(3);
  });
  it('respects a new owner hold and retires a conflicting PR before releasing work', async () => {
    const r = rig(true);
    await r.run();
    const labelsBefore = r.tracker.labelsOf(4);
    r.tracker.setLabels(4, [...labelsBefore, 'wait:owner']);
    await r.run();
    expect(r.tracker.pullOf(3)?.state).toBe('open');
    expect(r.tracker.labelsOf(1)).toContain(HOLD);
    r.tracker.setLabels(4, labelsBefore);
    await r.run();
    expect(r.tracker.pullOf(3)?.state).toBe('closed');
    expect(r.tracker.labelsOf(1)).not.toContain(HOLD);
  });
  it('recovers after a native parent link is rejected', async () => {
    const r = rig();
    r.tracker.failNext('addSubIssue', 'ambiguous-write', { applied: false });
    await r.run();
    expect(r.tracker.issueOf(4)?.state).toBe('closed');
    for (const n of [1, 2, 3]) expect(r.tracker.labelsOf(n)).not.toContain(HOLD);
  });
  it('lets a trusted answer clear an earlier question', async () => {
    const r = rig();
    await r.run();
    await value(r.tracker.postComment(4, 'QUESTION'));
    await r.end([]);
    expect(r.tracker.labelsOf(1)).toContain(HOLD);
    await value(r.tracker.postComment(4, 'ANSWER: continue'));
    await r.end([]);
    expect(r.tracker.labelsOf(1)).not.toContain(HOLD);
  });
  it('does not reserve unlinked work after a lost response and cancellation', async () => {
    const r = rig();
    r.tracker.failNext('fileIssue', 'ambiguous-write', { applied: true });
    await r.run();
    await value(r.tracker.closeIssue(4, 'not planned'));
    r.tracker.setLabels(2, [...labels, 'wait:owner']);
    expect(await r.run()).toHaveLength(3);
  });
  it('releases partial holds if the membership header is edited before retry', async () => {
    const r = rig();
    r.tracker.failNext('addLabel', 'ambiguous-write', { applied: true });
    await r.run();
    expect(r.tracker.labelsOf(1)).toContain(HOLD);
    await value(r.tracker.editIssueBody(4, 'Edited header'));
    await r.run();
    expect(r.tracker.labelsOf(1)).not.toContain(HOLD);
    expect(r.tracker.issueOf(4)?.state).toBe('closed');
  });
  it('keeps recovery pending if the ownership link goes missing', async () => {
    const r = rig();
    await r.run();
    await value(r.tracker.deleteComment(r.tracker.commentsOf(1)[0]?.id ?? 0));
    await r.end([]);
    expect(r.tracker.labelsOf(1)).toContain(HOLD);
    expect(r.tracker.issueOf(4)?.state).toBe('open');
    await value(r.tracker.postComment(1, 'Batch member of #4'));
    await r.end([]);
    expect(r.tracker.labelsOf(1)).not.toContain(HOLD);
  });
  it('returns a linked member to individual intake when the first label never landed', async () => {
    const r = rig();
    r.tracker.failNext('addLabel', 'ambiguous-write', { applied: false });
    await r.run();
    await value(r.tracker.closeIssue(4, 'not planned'));
    await r.run();
    expect(await r.run()).toHaveLength(3);
    expect(await r.run()).toHaveLength(3);
    expect(r.tracker.calls.filter((c) => c.method === 'fileIssue')).toHaveLength(1);
  });
  it('leaves a different base or closing target alone on conflict and merge', async () => {
    for (const r of [
      rig(true, 'topic'),
      rig(true, 'main', 'Closes #40'),
      rig(true, 'topic', 'Closes #4', 'merged'),
      rig(true, 'main', 'Closes #40', 'merged'),
    ]) {
      await r.run();
      await r.run();
      expect(r.tracker.calls.some((c) => c.method === 'closePull')).toBe(false);
      expect(r.tracker.issueOf(4)?.state).toBe('open');
      expect(r.tracker.labelsOf(1)).toContain(HOLD);
      await value(r.tracker.closeIssue(4, 'not planned'));
      await r.run();
      expect(r.tracker.calls.some((c) => c.method === 'closePull')).toBe(false);
      expect(r.tracker.labelsOf(1)).not.toContain(HOLD);
      expect(r.tracker.issueOf(1)?.state).toBe('open');
    }
  });
});
