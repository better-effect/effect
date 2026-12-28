import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_AGENT } from '@better-effect/zf-testkit';
import { withAskerWorker } from '../src/effect-asker.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';

const LINE = `Asker-worker: ${SAMPLE_AGENT}`;

function filing(labels: readonly string[]): ResultEffect {
  return {
    kind: 'file-issue',
    id: 'd1',
    title: 'Which one',
    bodyFile: 'b.md',
    labels: [...labels],
  };
}

const DECISION = filing(['kind:decision', 'stage:decide', 'decided-by:models']);

function filedBody(bench: Bench): unknown {
  const [input] = bench.tracker.calls.find((call) => call.method === 'fileIssue')?.args ?? [];
  return isRecord(input) ? input['body'] : undefined;
}

describe('the asker of a decision issue: unit tests generated from this BDD description: Given a file-issue effect, When the runner prepares its body, Then a decision issue gets one line with the worker id of the run, a line that stands is not written twice, the lines of other contributors stay, every other effect keeps its body, a lost answer files the issue once, and the check of the vendor line accepts the body that the runner files and refuses a body with no vendor line (ASK-01 to ASK-05)', () => {
  it('[ASK-01] the filed decision names the worker of the run (valid)', async () => {
    const bench = seedBench({ state: 'plan', labels: ['stage:plan'], effects: [DECISION] });
    expect(await runBench(bench, { 'b.md': 'Q\nAsker-vendor: claude\n' })).toMatchObject({
      kind: 'done',
    });
    expect(filedBody(bench)).toBe(`Q\nAsker-vendor: claude\n\n${LINE}\n`);
  });

  it('[ASK-02] a line that stands is kept once, and the line of another contributor stays (valid)', () => {
    const own = `Q\r\n${LINE}\r\n`;
    expect(withAskerWorker(DECISION, own, SAMPLE_AGENT)).toBe(own);
    const other = 'Q\nAsker-worker: octo/mbp/other';
    expect(withAskerWorker(DECISION, other, SAMPLE_AGENT)).toBe(`${other}\n\n${LINE}\n`);
  });

  it('[ASK-03] an issue that is no decision and a comment keep their body (invalid)', () => {
    expect(withAskerWorker(filing(['scope:tools']), 'text', SAMPLE_AGENT)).toBe('text');
    const said: ResultEffect = { kind: 'comment', on: 'issue', marker: 'none', bodyFile: 'b.md' };
    expect(withAskerWorker(said, 'text', SAMPLE_AGENT)).toBe('text');
  });

  it('[ASK-04] a decision that landed with a lost answer is found by its body and filed once (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', labels: ['stage:plan'], effects: [DECISION] });
    bench.tracker.failNext('fileIssue', 'ambiguous-write', { applied: true });
    expect(await runBench(bench, { 'b.md': 'Q' })).toMatchObject({ kind: 'done' });
    expect(bench.tracker.calls.filter((call) => call.method === 'fileIssue')).toHaveLength(1);
  });

  it('[ASK-05] the check of the vendor line and the added worker line agree: a body with the vendor is filed with both lines, a body with only a worker line is not filed (valid, invalid)', async () => {
    const fileWith = async (body: string): Promise<unknown> => {
      const bench = seedBench({ state: 'plan', labels: ['stage:plan'], effects: [DECISION] });
      await runBench({ ...bench, deps: { ...bench.deps, checkAsker: true } }, { 'b.md': body });
      return filedBody(bench);
    };
    expect(await fileWith('Q\nAsker-vendor: claude')).toBe(`Q\nAsker-vendor: claude\n\n${LINE}\n`);
    expect(await fileWith(`Q\n${LINE}`)).toBeUndefined();
  });
});
