import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { ledgerOf } from '@better-effect/zf-state';
import type { ResultEffect } from '@better-effect/zf-model';
import { settleLinks, withParent } from '../src/effect-link.ts';
import { claimComment, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';

const BODY = 'b.md';
const OTHER_RUN = 'mbp-other@20261218T104000Z';
const LEDGER = 'effects.jsonl';
const FILE_ISSUE: ResultEffect = {
  kind: 'file-issue',
  id: 'f1',
  title: 'A follow-up',
  bodyFile: BODY,
  labels: ['scope:tools'],
  parent: SAMPLE_ISSUE,
};

function linesOf(bench: Bench): ReturnType<typeof ledgerOf> {
  return ledgerOf(bench.files.runFiles()[`${bench.runDir}/${LEDGER}`]);
}

function countOf(bench: Bench, method: string): number {
  return bench.tracker.calls.filter((call) => call.method === method).length;
}

async function filed(): Promise<Bench> {
  const bench = seedBench({ state: 'plan', effects: [FILE_ISSUE] });
  expect(await runBench(bench, { [BODY]: 'The follow-up body.' })).toMatchObject({ kind: 'done' });
  return bench;
}

async function unlinked(): Promise<Bench> {
  const bench = await filed();
  const kept = linesOf(bench).filter((entry) => entry.phase !== 'linked');
  const text = kept.map((entry) => `${JSON.stringify(entry)}\n`).join('');
  await run(bench.files.runs.write(bench.runDir, LEDGER, text));
  return bench;
}

async function settled(bench: Bench): Promise<string> {
  return (await run(settleLinks(bench.deps, bench.input))).kind;
}

describe('the parent link of a made issue: unit tests generated from this BDD description: Given a file-issue effect with a parent, When its done line is in the ledger, Then the line keeps the parent as a pending link, a landed link adds a linked line, and a later settle links the saved child when that line is missing, files no issue, asks nothing when no link is pending, logs a link that still fails, and writes no link when another run holds the item or when the owner cannot be read', () => {
  it('[LNK-01] the done line holds the child and the parent, and a landed link adds its line (valid)', async () => {
    const bench = await filed();
    const lines = linesOf(bench);
    expect(lines.map((entry) => entry.phase)).toStrictEqual(['intent', 'done', 'linked']);
    expect(lines[1]?.receipt.parent).toBe(SAMPLE_ISSUE);
    expect(lines[1]?.receipt.issue).toBeDefined();
    expect(await settled(bench)).toBe('ok');
    expect(countOf(bench, 'addSubIssue')).toBe(1);
  });

  it('[LNK-02] a run that stopped after the done line links the saved child and files no second issue, and a next settle does nothing (exceptional)', async () => {
    const bench = await unlinked();
    expect(await settled(bench)).toBe('ok');
    expect(countOf(bench, 'addSubIssue')).toBe(2);
    const links = bench.tracker.calls.filter((call) => call.method === 'addSubIssue');
    expect(links[1]?.args).toStrictEqual(links[0]?.args);
    expect(countOf(bench, 'fileIssue')).toBe(1);
    expect(linesOf(bench).at(-1)?.phase).toBe('linked');
    await settled(bench);
    expect(countOf(bench, 'addSubIssue')).toBe(2);
  });

  it('[LNK-03] a link that still fails at the settle is an event and stays pending (invalid)', async () => {
    const bench = await unlinked();
    bench.tracker.failNext('addSubIssue', 'invalid-transition');
    expect(await settled(bench)).toBe('ok');
    expect(bench.log.events.filter((each) => each.event === 'sub-issue-link-failed')).toHaveLength(
      1,
    );
    expect(linesOf(bench).at(-1)?.phase).toBe('done');
    await settled(bench);
    expect(linesOf(bench).at(-1)?.phase).toBe('linked');
  });

  it('[LNK-04] a run with no ledger asks the tracker nothing (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', effects: [FILE_ISSUE] });
    expect(await settled(bench)).toBe('ok');
    expect(bench.tracker.calls).toStrictEqual([]);
  });

  it('[LNK-06] a settle writes no link when another run holds the item, and the link stays pending (invalid)', async () => {
    const bench = await unlinked();
    bench.tracker.addComment(SAMPLE_ISSUE, claimComment(990_000, OTHER_RUN));
    expect(await settled(bench)).toBe('ok');
    expect(countOf(bench, 'addSubIssue')).toBe(1);
    expect(linesOf(bench).at(-1)?.phase).toBe('done');
    expect(bench.log.events.at(-1)?.event).toBe('sub-issue-link-skipped');
  });

  it('[LNK-07] a settle that cannot read the owner writes no link (exceptional)', async () => {
    const bench = await unlinked();
    bench.tracker.failNext('comments', 'rate-limited');
    expect(await settled(bench)).toBe('ok');
    expect(countOf(bench, 'addSubIssue')).toBe(1);
    expect(bench.log.events.at(-1)?.event).toBe('sub-issue-link-failed');
  });

  it('[LNK-05] only a file-issue with a parent puts a parent in its receipt (valid, invalid)', () => {
    expect(withParent(FILE_ISSUE, { issue: 9 })).toStrictEqual({ issue: 9, parent: SAMPLE_ISSUE });
    expect(withParent({ kind: 'add-label', label: 'x' }, { issue: 9 })).toStrictEqual({ issue: 9 });
  });
});
