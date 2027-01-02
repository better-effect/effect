import { jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import { sampleIssue, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { settle, sealedWindow } from '../src/settle.ts';
import { comparisons, handoff } from '../src/trials.ts';
import { describe, it, expect } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { InitialOrder, ComparisonPort } from '@better-effect/zf-job-contract';
import { parseTrial, compareCase } from '../src/comparison.ts';

const order: InitialOrder = {
  stage: 'green',
  runId: 'abc@20260101T000000Z',
  issue: 1,
  pull: 3,
  started: 10,
  revision: 'a'.repeat(40),
  fingerprint: 'b'.repeat(64),
  model: 'm',
  vendor: 'v',
};
const source = {
  discovery: true,
  source: 3,
  createdAt: new Date(20).toISOString(),
  url: 'https://github.com/o/r/pull/3#issuecomment-6',
};
const key = 'a'.repeat(64);
const proposal = [
  `LEARNING TRIAL ${key}`,
  'Before: -',
  'After: Does a retry preserve earlier changes?',
  `Case: ${order.runId} | ${source.url} | lost-write | Preserves prior evidence`,
].join('\n');
const item = {
  run: order.runId,
  url: source.url,
  incident: 'lost-write',
  expected: 'Preserves prior evidence',
};
const edit = { before: '', after: 'Does a retry preserve earlier changes?' };
function rig(flip: boolean) {
  const calls: unknown[] = [];
  const port: ComparisonPort = {
    revision: 'engine-1',
    flip: () => flip,
    perform: (input) => {
      calls.push(input);
      return async () =>
        Promise.resolve(
          ok({ kind: 'done', output: input.edit ? 'repairs' : 'omits', environment: 'one' }),
        );
    },
    evaluate: (input) => {
      calls.push(input);
      return async () =>
        Promise.resolve(
          ok({
            kind: 'judged',
            first: input.first,
            second: input.second,
            winner: input.first === 'repairs' ? 'first' : 'second',
            reason: 'previous row',
          }),
        );
    },
  };
  return { port, calls };
}
describe('historical comparisons', () => {
  it('uses only a complete Markdown proposal for this window', () => {
    expect(parseTrial(proposal, key)).toEqual({ ...edit, cases: [item] });
    for (const body of [
      proposal.replace(key, 'incorrect'),
      proposal.replace('After:', 'Afterword:'),
      proposal.replace('Case:', '> Case:'),
      proposal.replace('Before: -', `Before: ${edit.after}`),
    ])
      expect(parseTrial(body, key)).toBeUndefined();
  });
  it('randomizes order, withholds labels, source history and wording from the judge, then unblinds the result', async () => {
    for (const flip of [true, false]) {
      const { port, calls } = rig(flip);
      const result = await compareCase({
        port,
        item,
        edit,
        orders: [order],
        sources: [source],
        mayGoOn: () => true,
      })({});
      expect(result).toMatchObject({
        kind: 'ok',
        value: { outcome: 'improved', before: 'omits', after: 'repairs' },
      });
      expect(calls.at(-1)).toEqual({
        first: flip ? 'repairs' : 'omits',
        second: flip ? 'omits' : 'repairs',
        expected: item.expected,
      });
      expect(calls.slice(0, 2)).toEqual([
        { order, edit: flip ? edit : undefined },
        { order, edit: flip ? undefined : edit },
      ]);
    }
  });
  it('does not execute missing orders, newer orders, unlinked cases or unverifiable archives', async () => {
    const { port, calls } = rig(false);
    for (const orders of [
      [],
      [{ ...order, started: 20 }],
      [{ ...order, pull: 7 }],
      [{ ...order, fingerprint: undefined }],
    ]) {
      expect(
        await compareCase({ port, item, edit, orders, sources: [source], mayGoOn: () => true })({}),
      ).toMatchObject({ value: { outcome: 'excluded' } });
    }
    for (const sources of [
      [{ ...source, discovery: false }],
      [source, { ...source, url: 'earlier', createdAt: new Date(5).toISOString() }],
    ]) {
      const result = await compareCase({
        port,
        item,
        edit,
        orders: [order],
        sources,
        mayGoOn: () => true,
      })({});
      expect(result).toMatchObject({ value: { outcome: 'excluded' } });
    }
    expect(calls).toEqual([]);
  });
  it('does not send unequal environments to the evaluator and stops after lease loss', async () => {
    const { port, calls } = rig(false);
    let count = 0;
    const different: ComparisonPort = {
      ...port,
      perform: () => async () =>
        Promise.resolve(ok({ kind: 'done', output: 'attempt', environment: String(count++) })),
    };
    const input = { item, edit, orders: [order], sources: [source] };
    expect(await compareCase({ ...input, port: different, mayGoOn: () => true })({})).toMatchObject(
      { value: { outcome: 'excluded' } },
    );
    expect(calls).toHaveLength(0);
    expect(
      await compareCase({ ...input, port, mayGoOn: () => calls.length === 0 })({}),
    ).toMatchObject({ value: { outcome: 'interrupted' } });
    expect(calls).toHaveLength(1);
  });
});

describe('comparison receipts', () => {
  it('reuses durable results across retries and ignores untrusted proposals', async () => {
    const { port, calls } = rig(false);
    const { ports, pass, tracker, stored } = jobPortsKit({
      job: 'review-learning',
      issues: [sampleIssue({ number: 5 })],
    });
    const header = 'LEARNING WINDOW run';
    const note = {
      trusted: true,
      id: 1,
      body: `${header}\nready`,
      author: 'octo',
      url: 'https://github.com/o/r/issues/5#issuecomment-1',
      createdAt: new Date(SAMPLE_TIME).toISOString(),
      updatedAt: new Date(SAMPLE_TIME).toISOString(),
    };
    const data = {
      tracking: 5,
      header,
      key,
      revision: 'prompt',
      orders: [order],
      sources: [source],
    };
    const run = async (trusted: boolean, until = Infinity, held = true) =>
      comparisons(
        { ...ports, comparison: port },
        {
          ...pass,
          stillHeld: () => async () => Promise.resolve(ok(held)),
          mayGoOn: () => calls.length < until,
        },
        {
          ...data,
          notes: [
            note,
            { ...note, id: 2, body: `${proposal}\n${proposal.split('\n').at(-1) ?? ''}`, trusted },
            ...tracker.commentsOf(5),
          ],
        },
      )({});
    expect(await run(false)).toMatchObject({ value: [] });
    expect(calls).toHaveLength(0);
    for (const limit of [1, 2]) {
      expect(await run(true, limit)).toMatchObject({ kind: 'ok', value: undefined });
      expect(calls).toHaveLength(limit);
    }
    const pending = stored.value;
    expect(await run(true, 3)).toMatchObject({ kind: 'ok', value: undefined });
    expect(tracker.commentsOf(5)[0]?.body).toContain('Outcome: improved');
    stored.value = pending;
    const result = await run(true);
    expect(stored.value).toEqual({});
    expect(result).toMatchObject({
      kind: 'ok',
      value: [{ edit, comparisons: [{ incident: item.incident }] }],
    });
    expect(tracker.commentsOf(5)[0]?.body).toContain('Outcome: improved');
    expect(await run(true)).toEqual(result);
    expect(calls).toHaveLength(3);
    data.sources.push({ ...source, url: 'earlier', createdAt: new Date(5).toISOString() });
    await run(true, Infinity, false);
    expect(tracker.commentsOf(5)).toHaveLength(1);
    await run(true);
    expect(tracker.commentsOf(5).at(-1)?.body).toContain('Outcome: excluded');
    expect(calls).toHaveLength(3);
  });
});

describe('comparison links across hosts', () => {
  async function complete(editTrial: boolean) {
    const { ports, pass, tracker } = jobPortsKit({
      job: 'review-learning',
      issues: [sampleIssue({ number: 5 })],
    });
    const { port } = rig(false);
    const header = `LEARNING WINDOW run ${key}`;
    const window = sealedWindow([header, 'summary', 'Orders -']).join('\n');
    await tracker.postComment(5, window)({});
    await tracker.postComment(5, proposal)({});
    const notes = tracker.commentsOf(5);
    const data = {
      tracking: 5,
      header,
      key,
      revision: 'prompt',
      orders: [order],
      sources: [source],
      notes,
    };
    const plan = await handoff(
      { ...ports, comparison: port },
      { ...pass, stillHeld: () => async () => Promise.resolve(ok(true)) },
      data,
      {},
    )({});
    expect(plan).toMatchObject({ value: { kind: 'ask-model' } });
    if (editTrial)
      await tracker.editComment(notes[1]?.id ?? 0, proposal.replace('retry', 'handover'))({});
    await tracker.postComment(5, `LEARNING REPORT ${key}\nEvidence: reviewed`)({});
    const pending = {
      notes: tracker.commentsOf(5),
      ids: new Set([notes[0]?.id ?? 0]),
      tracking: 5,
    };
    await settle(ports, pass, pending)({});
    return tracker.commentsOf(5).at(-1)?.body;
  }
  it('carries forward only comparisons from an unchanged proposal when another host publishes coverage', async () => {
    expect(await complete(false)).toContain('Comparison: ');
    expect(await complete(true)).not.toContain('Comparison: ');
  });
});
