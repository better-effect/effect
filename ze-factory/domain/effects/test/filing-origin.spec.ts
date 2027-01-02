import { describe, expect, it } from '@rstest/core';
import { sampleIssue, SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { BUDGETS, claimComment, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import { filingLabels, recoveredFinding } from '../src/filing-origin.ts';
import type { EffectOf } from '../src/effect-types.ts';

const ISSUE: EffectOf<'file-issue'> = {
  kind: 'file-issue',
  title: 'docs(core): include the missing example',
  bodyFile: 'item.md',
  id: 'example',
  labels: ['scope:core', 'priority:P3'],
};
describe('label provenance when filing a follow-up', () => {
  it('uses the work state for ordinary work and preserves the discovery stage for independent findings', () => {
    expect(filingLabels(ISSUE, 'plan', '', 12)).toEqual([...ISSUE.labels, 'from:plan']);
    const body = 'Finding: #12/F4\nOrigin: red-review\n';
    expect(filingLabels(ISSUE, 'code-review', body, 12)).toEqual([
      ...ISSUE.labels,
      'from:red-review',
    ]);
    expect(filingLabels(ISSUE, 'code-review', body, 13)).toEqual([
      ...ISSUE.labels,
      'from:code-review',
    ]);
    expect(filingLabels(ISSUE, 'green', 'Origin: audit', 12)).toEqual([
      ...ISSUE.labels,
      'from:green',
    ]);
  });
  it('keeps decisions, event issues and legacy filing behavior separate', () => {
    expect(filingLabels({ ...ISSUE, title: 'event: branch released' }, 'green', '', 12)).toEqual([
      ...ISSUE.labels,
      'kind:tracking',
    ]);
    expect(
      filingLabels({ ...ISSUE, labels: ['stage:decide', 'kind:decision'] }, 'plan', '', 12),
    ).toEqual(['stage:decide', 'kind:decision']);
  });
  it('adds immutable provenance in the actual file-issue effect after activation', async () => {
    const b = seedBench({ effects: [ISSUE] });
    await runBench({ ...b, deps: { ...b.deps, classifyFrom: 0 } }, { 'item.md': 'new work' });
    const calls = b.tracker.calls.filter((call) => call.method === 'fileIssue');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args[0]).toMatchObject({ labels: [...ISSUE.labels, 'from:plan'] });
  });
  const seed = {
    state: 'plan-review',
    labels: ['stage:plan-review'],
    comments: [
      {
        ...claimComment(10),
        body: `VERDICT: CHANGES_REQUESTED\nROUND: 1\nstage=plan-review reviewer=one model=gpt sha=aaa\nFINDING #${String(SAMPLE_ISSUE)}/F2 minor | example | improve`,
      },
      {
        ...claimComment(11),
        body: `PLAN READY round=2 planner=two model=opus\nPROPOSE #${String(SAMPLE_ISSUE)}/F2 independent | separate docs`,
      },
    ],
    effects: [
      { ...ISSUE, parent: SAMPLE_ISSUE },
      { kind: 'comment', on: 'issue', marker: 'none', bodyFile: 'link.md' },
    ],
  } as const;
  const files = {
    'item.md': `Finding: #${String(SAMPLE_ISSUE)}/F2\nOrigin: plan-review`,
    'link.md': 'Follow-up filed: {{issue:example}}',
  };
  it('keeps unverified origins, critical findings and changed titles from producing a new issue', async () => {
    const critical = seed.comments.map((c) => ({
      ...c,
      body: c.body.replace(' minor |', ' critical |'),
    }));
    const target = sampleIssue({ number: 76, title: 'Changed', body: files['item.md'] });
    for (const patch of [
      { comments: [] },
      { comments: critical },
      { otherIssues: [target] },
      { otherIssues: [{ ...target, state: 'closed' as const }] },
    ]) {
      const bench = seedBench({ ...seed, ...patch });
      const end = await runBench(bench, files);
      expect(end.kind).not.toBe('done');
      expect(bench.tracker.calls.some((c) => c.method === 'fileIssue')).toBe(false);
    }
  });
  it('does not file a prior proposal when the same finding is now critical', async () => {
    const first = seed.comments[0];
    const conflict = { ...claimComment(12), body: first.body.replace(' minor |', ' critical |') };
    const b = seedBench({ ...seed, comments: [...seed.comments, conflict] });
    expect(await runBench(b, files)).toMatchObject({ kind: 'refused', index: 0 });
    expect(b.tracker.calls.some((c) => c.method === 'fileIssue')).toBe(false);
  });
  it('resumes the backlink without creating a second issue after the source comment fails', async () => {
    const b = seedBench(seed);
    for (let n = 0; n < BUDGETS.outage; n += 1) b.tracker.failNext('postComment', 'outage');
    expect(await runBench(b, files)).toMatchObject({ kind: 'kept', index: 1 });
    expect(await runBench(b, files)).toMatchObject({ kind: 'done' });
    const calls = b.tracker.calls;
    expect(calls.filter((c) => c.method === 'fileIssue')).toHaveLength(1);
    expect(calls.filter((c) => c.method === 'addSubIssue')).toHaveLength(1);
    expect(JSON.stringify(calls.filter((c) => c.method === 'postComment'))).toMatch(
      /Follow-up filed: #\d+/u,
    );
  });
  it('reconciles an edited issue after a lost write response by its stable source identifier', () => {
    const original = 'Finding: #12/F2\nOriginal';
    const revised = { number: 14, body: 'Finding: #12/F2\nUpdated' };
    const other = { number: 15, body: 'Finding: #12/F21' };
    expect(recoveredFinding(original, 12, [other, revised])).toBe(14);
    expect(
      recoveredFinding(original, 12, [{ number: 16, body: 'Example\nFinding: #12/F2' }]),
    ).toBeUndefined();
    expect(recoveredFinding(original, 13, [revised])).toBeUndefined();
    expect(recoveredFinding(original, 12, [revised, { ...revised, number: 17 }])).toBe('ambiguous');
  });
});
