import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { signatureOf } from '../src/effect-applied.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import {
  again,
  BODIES,
  noWhenVerdictPosted,
  review,
  reviewSeed,
  verdict,
  VERDICT_BODY,
  writes,
} from './review-kit.ts';

const FIRST_TWO: readonly ResultEffect[] = [review, verdict];

function ledgerOf(bench: Bench): readonly Record<string, unknown>[] {
  return (bench.files.runFiles()[`${bench.runDir}/effects.jsonl`] ?? '')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line): Record<string, unknown> => {
      const parsed: unknown = JSON.parse(line);
      return typeof parsed === 'object' && parsed !== null ? { ...parsed } : {};
    });
}

async function setLedger(bench: Bench, lines: readonly Record<string, unknown>[]): Promise<void> {
  await run(
    bench.files.runs.write(
      bench.runDir,
      'effects.jsonl',
      `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`,
    ),
  );
}

async function crashedAfterIntent() {
  const bench = seedBench(reviewSeed(FIRST_TWO));
  const deps = { ...bench.deps, eligibility: noWhenVerdictPosted() };
  await runBench({ ...bench, deps }, BODIES);
  await setLedger(
    bench,
    ledgerOf(bench).filter((line) => !(line['index'] === 1 && line['phase'] === 'done')),
  );
  await run(
    bench.cell.update((state) => ({
      ...state,
      slots: state.slots.map((slot) =>
        slot.run === null ? slot : { ...slot, run: { ...slot.run, effectsDone: 1 } },
      ),
    })),
  );
  return { bench };
}

function intentOnly(sig: string | undefined): Record<string, unknown> {
  return {
    index: 0,
    phase: 'intent',
    kind: 'comment',
    at: '2026-12-18T10:00:00Z',
    receipt: {},
    ...(sig === undefined ? {} : { sig }),
  };
}

async function freshComment() {
  const bench = seedBench(reviewSeed([verdict]));
  await run(bench.files.runs.write(bench.runDir, 'bodies/verdict.md', VERDICT_BODY));
  const sig = await run(signatureOf(bench.deps, bench.input, verdict));
  return { bench, sig: sig.kind === 'ok' ? sig.value : '' };
}

const refusedAt = (index: number) => ({
  kind: 'refused',
  index,
  why: `effect ${String(index)} is already applied: keep it in the result as it was`,
});

describe('intent signature: unit tests generated from this BDD description: Given a ledger with an intent line and no done line after a crash, When the result is applied again, Then an intent with the signature of the current effect finishes by the read-back or writes once, an intent with a different signature refuses the effect with no write, and an intent with no signature keeps the old path', () => {
  it('[EIS-01] an intent with the matching signature and a write that the read-back finds appends the done line and writes nothing (valid)', async () => {
    const { bench } = await crashedAfterIntent();
    const before = writes(bench);
    const end = await again(bench, FIRST_TWO);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(writes(bench)).toStrictEqual(before);
    expect(ledgerOf(bench).filter((line) => line['phase'] === 'done')).toHaveLength(2);
  });

  it('[EIS-02] an intent with the matching signature and nothing found by the read-back writes the effect once (valid)', async () => {
    const { bench, sig } = await freshComment();
    await setLedger(bench, [intentOnly(sig)]);
    const end = await again(bench, [verdict]);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(writes(bench)).toStrictEqual(['postComment']);
  });

  it('[EIS-03] an intent whose effect changed after the crash is refused and GitHub gets no second comment (invalid)', async () => {
    const { bench, sig } = await freshComment();
    await setLedger(bench, [intentOnly(sig)]);
    await run(bench.files.runs.write(bench.runDir, 'bodies/verdict.md', `${VERDICT_BODY}\nmore`));
    const end = await again(bench, [verdict]);
    expect(end).toStrictEqual(refusedAt(0));
    expect(writes(bench)).toStrictEqual([]);
    expect(ledgerOf(bench).filter((line) => line['phase'] === 'done')).toHaveLength(0);
  });

  it('[EIS-04] an intent with a foreign signature is refused with zero writes (invalid)', async () => {
    const { bench } = await freshComment();
    await setLedger(bench, [intentOnly('f'.repeat(64))]);
    const end = await again(bench, [verdict]);
    expect(end).toStrictEqual(refusedAt(0));
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[EIS-05] an intent line with no signature from an old ledger keeps the old path and writes once (exceptional)', async () => {
    const { bench } = await freshComment();
    await setLedger(bench, [intentOnly(undefined)]);
    const end = await again(bench, [verdict]);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(writes(bench)).toStrictEqual(['postComment']);
  });
});
