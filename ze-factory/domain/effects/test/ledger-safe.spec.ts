import path from 'node:path';
import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { appendLedger, readLedger } from '../src/ledger-safe.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';

const BODY = 'bodies/0.md';
const COMMENT: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-ready',
  bodyFile: BODY,
};
const LEDGER = path.join(SAMPLE_RUN_DIR, 'effects.jsonl');
const ENTRY = {
  index: 0,
  phase: 'done' as const,
  kind: 'comment',
  at: '2026-12-18T10:00:00Z',
  receipt: {},
};

describe('safe ledger reads: unit tests generated from this BDD description: Given a run folder where a model could plant a file, When the ledger effects.jsonl is a link, a FIFO or above the cap, Then the read and the append fail with a state error that names the refusal and no effect is written (LDG-01, LDG-02, LDG-03); Given a regular ledger or none, Then the entries are read and the append keeps the earlier lines (LDG-04)', () => {
  it('[LDG-01] a ledger that is a link stops the effects before any write (invalid)', async () => {
    const bench = seedBench({ effects: [COMMENT], special: { [LEDGER]: 'link' } });
    const end = await runBench(bench, { [BODY]: 'PLAN READY' });
    expect(end).toMatchObject({ kind: 'failed', cause: 'runEffects failure' });
    expect(bench.tracker.commentsOf(3562).filter((c) => c.body === 'PLAN READY')).toStrictEqual([]);
  });

  it('[LDG-02] a ledger that is a FIFO fails the read and the append with the refusal text (exceptional)', async () => {
    const bench = seedBench({ effects: [COMMENT], special: { [LEDGER]: 'fifo' } });
    const read = await run(readLedger(bench.files.runs, SAMPLE_RUN_DIR));
    expect(read.kind === 'failure' ? read.error.message : '').toBe(
      'effects.jsonl is not a regular file',
    );
    const append = await run(appendLedger(bench.files.runs, SAMPLE_RUN_DIR, ENTRY));
    expect(append.kind).toBe('failure');
  });

  it('[LDG-03] a ledger above the cap fails the read with its cap (invalid)', async () => {
    const bench = seedBench({ effects: [COMMENT] });
    await run(bench.files.runs.write(SAMPLE_RUN_DIR, 'effects.jsonl', 'x'.repeat(4_194_305)));
    const read = await run(readLedger(bench.files.runs, SAMPLE_RUN_DIR));
    expect(read.kind === 'failure' ? read.error.message : '').toBe(
      'effects.jsonl holds more than 4194304 bytes',
    );
  });

  it('[LDG-04] no ledger reads as no entries, and an append keeps the earlier lines (valid)', async () => {
    const bench = seedBench({ effects: [COMMENT] });
    const none = await run(readLedger(bench.files.runs, SAMPLE_RUN_DIR));
    expect(none).toStrictEqual({ kind: 'ok', value: [] });
    await run(appendLedger(bench.files.runs, SAMPLE_RUN_DIR, ENTRY));
    await run(appendLedger(bench.files.runs, SAMPLE_RUN_DIR, { ...ENTRY, index: 1 }));
    const two = await run(readLedger(bench.files.runs, SAMPLE_RUN_DIR));
    expect(two.kind === 'ok' ? two.value.map((entry) => entry.index) : []).toStrictEqual([0, 1]);
  });
});
