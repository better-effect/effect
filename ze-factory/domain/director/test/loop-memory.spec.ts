import { describe, expect, it } from '@rstest/core';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { LEDGER_MAX, noteFinished, pushLedger } from '../src/loop-memory.ts';
import { missedOf } from '../src/loop-work.ts';
import { WATCH_MEMORY } from './support/drive.ts';
import { newMemory } from '../src/loop-context.ts';
import type { RunSummary } from '../src/steps.ts';

const RUN_DIR = '/clone/.git/scratch/octo/mbp/mbp-worker-1@20261218T090000Z';
const RUN_ID = 'octo/mbp/mbp-worker-1@20261218T090000Z';

function summaryOf(outcome: string, issue = 1): RunSummary {
  return { slot: 'mbp-worker-1', issue, state: 'red', outcome, minutes: 3, tokens: 10 };
}

function finishedOf(runDir: string, outcome = 'completed') {
  return {
    kind: 'finished' as const,
    summary: summaryOf(outcome),
    runDir,
    fatal: undefined,
  };
}

describe('loop memory bounds: unit tests generated from this BDD description: Given the memory of the loop that finishes many runs, When a run finishes, Then the ledger keeps the last 500 summaries while the counts by outcome hold every run (ADMB-01), the defect notes of that run and slot and the said release keys of that slot go (ADMB-02, ADMB-03), the notes of other runs and slots stay (ADMB-04), a run folder without a run id and a run that was never noted change nothing more (ADMB-05, ADMB-06), the watch memory of a finished run goes (ADMB-07) and the health read counts the missed ticks of live runs only and drops the rest (ADMB-08)', () => {
  it('[ADMB-01] 600 summaries keep the last 500 in the ledger and the counts hold all 600 (valid)', () => {
    const memory = newMemory();
    for (let each = 0; each < 600; each += 1) {
      pushLedger(memory, summaryOf(each % 3 === 0 ? 'failed' : 'completed', each));
    }
    expect(LEDGER_MAX).toBe(500);
    expect(memory.ledger).toHaveLength(500);
    expect(memory.ledger[0]?.issue).toBe(100);
    expect(memory.ledger.at(-1)?.issue).toBe(599);
    expect(Object.fromEntries(memory.ledgerCounts)).toStrictEqual({ failed: 200, completed: 400 });
  });

  it('[ADMB-02] a finished run removes its defect count, the defect text of its slot and the said keys of its slot (valid)', () => {
    const memory = newMemory();
    memory.defects.set(RUN_ID, 2);
    memory.defected.set('mbp-worker-1', 'boom');
    memory.releaseSaid.add('mbp-worker-1:waiting for ci');
    memory.releaseSaid.add('mbp-worker-1:rate limited');
    noteFinished(memory, 'mbp-worker-1', finishedOf(RUN_DIR));
    expect(memory.defects.size).toBe(0);
    expect(memory.defected.size).toBe(0);
    expect(memory.releaseSaid.size).toBe(0);
    expect(memory.ledger).toHaveLength(1);
    expect(memory.endTranscript.get('mbp-worker-1')).toBe(`${RUN_DIR}/transcript.txt`);
  });

  it('[ADMB-03] the counts grow by one for each finished run, by its outcome (valid)', () => {
    const memory = newMemory();
    noteFinished(memory, 'mbp-worker-1', finishedOf(RUN_DIR, 'failed'));
    noteFinished(memory, 'mbp-worker-1', finishedOf(RUN_DIR, 'failed'));
    noteFinished(memory, 'mbp-worker-1', finishedOf(RUN_DIR, 'completed'));
    expect(Object.fromEntries(memory.ledgerCounts)).toStrictEqual({ failed: 2, completed: 1 });
  });

  it('[ADMB-04] the notes of another run, another slot and a slot with the same prefix stay (invalid)', () => {
    const memory = newMemory();
    const other = 'octo/mbp/mbp-worker-2@20261218T090000Z';
    memory.defects.set(other, 1);
    memory.defected.set('mbp-worker-2', 'boom');
    memory.releaseSaid.add('mbp-worker-2:waiting');
    memory.releaseSaid.add('mbp-worker-10:waiting');
    memory.releaseSaid.add('mbp-worker-1:waiting');
    noteFinished(memory, 'mbp-worker-1', finishedOf(RUN_DIR));
    expect([...memory.defects.keys()]).toStrictEqual([other]);
    expect([...memory.defected.keys()]).toStrictEqual(['mbp-worker-2']);
    expect([...memory.releaseSaid]).toStrictEqual([
      'mbp-worker-2:waiting',
      'mbp-worker-10:waiting',
    ]);
  });

  it('[ADMB-05] a run folder with no run id in its name removes no defect count and does not fail (exceptional)', () => {
    const memory = newMemory();
    memory.defects.set(RUN_ID, 3);
    noteFinished(memory, 'mbp-worker-1', finishedOf('run'));
    noteFinished(memory, 'mbp-worker-1', finishedOf(''));
    expect(memory.defects.get(RUN_ID)).toBe(3);
    expect(memory.ledger).toHaveLength(2);
  });

  it('[ADMB-06] a ledger under the limit keeps every summary in order (valid)', () => {
    const memory = newMemory();
    for (const issue of [4, 5, 6]) pushLedger(memory, summaryOf('completed', issue));
    expect(memory.ledger.map((row) => row.issue)).toStrictEqual([4, 5, 6]);
    expect(memory.ledgerCounts.get('completed')).toBe(3);
  });

  it('[ADMB-07] a finished run drops its watch memory and keeps the watch memory of another run (valid, invalid)', () => {
    const memory = newMemory();
    memory.watch.set(RUN_ID, { ...WATCH_MEMORY, screen: 'a long screen' });
    memory.watch.set('other-run', WATCH_MEMORY);
    noteFinished(memory, 'mbp-worker-1', finishedOf(RUN_DIR));
    expect([...memory.watch.keys()]).toStrictEqual(['other-run']);
    noteFinished(memory, 'mbp-worker-1', finishedOf(''));
    expect(memory.watch.size).toBe(1);
  });

  it('[ADMB-08] the missed ticks come from live runs only, and the entries of runs that left the state are dropped on the read (valid, exceptional)', () => {
    const memory = newMemory();
    const run = sampleRun();
    const state = sampleState({ slots: [sampleSlot({ phase: 'running', run })] });
    expect(missedOf(state, memory)).toBe(0);
    memory.watch.set(run.runId, { ...WATCH_MEMORY, missedTicks: 2 });
    memory.watch.set('gone-run', { ...WATCH_MEMORY, missedTicks: 9 });
    expect(missedOf(state, memory)).toBe(2);
    expect([...memory.watch.keys()]).toStrictEqual([run.runId]);
    expect(missedOf(sampleState({ slots: [] }), memory)).toBe(0);
    expect(memory.watch.size).toBe(0);
  });
});
