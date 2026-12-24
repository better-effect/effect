import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_SHA } from '@better-effect/zf-testkit';
import { gather } from '../src/effect-gather.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';

const SCRATCH_SHA = '9ca58403'.padEnd(40, '0');
const FOREIGN_SHA = 'f'.repeat(40);
const verified: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'verified',
  bodyFile: 'bodies/0.md',
};

function bodyOf(sha: string): string {
  return `VERIFIED sha=${sha} files=2 command="pnpm test" findings=0`;
}

function benchWith(scratchBases: (() => readonly string[]) | undefined): Bench {
  const bench = seedBench({ state: 'plan', effects: [verified] });
  return {
    ...bench,
    deps: {
      ...bench.deps,
      ...(scratchBases === undefined
        ? {}
        : {
            scratchBases: () =>
              op('fake-scratch-bases')(async () => Promise.resolve(scratchBases())),
          }),
    },
  };
}

function postsOf(bench: Bench): number {
  return bench.tracker.calls.filter((call) => call.method === 'postComment').length;
}

describe('VERIFIED marker with the scratch base: unit tests generated from this BDD description: Given a model that verified its claim in a scratch worktree of the director, When the effect VERIFIED sha= is checked, Then the sha of main and the sha of a scratch base of this run are accepted (VSB-01), another sha is refused with a text that names the accepted shas (VSB-02), a scratch list that cannot be read gives no extra base and no failure (VSB-03), and the gather takes the bases from the director only (VSB-04)', () => {
  it('[VSB-01] the sha of a scratch base that the director names is accepted next to the sha of main (valid)', async () => {
    const bench = benchWith(() => [SCRATCH_SHA]);
    const end = await runBench(bench, { 'bodies/0.md': bodyOf(SCRATCH_SHA) });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(postsOf(bench)).toBe(1);
    const main = benchWith(() => [SCRATCH_SHA]);
    expect(await runBench(main, { 'bodies/0.md': bodyOf(SAMPLE_SHA) })).toMatchObject({
      kind: 'done',
    });
  });

  it('[VSB-02] another sha is refused and the text names the sha of main and the scratch bases (invalid)', async () => {
    const bench = benchWith(() => [SCRATCH_SHA]);
    const end = await runBench(bench, { 'bodies/0.md': bodyOf(FOREIGN_SHA) });
    expect(end).toMatchObject({ kind: 'refused', index: 0 });
    const why = end.kind === 'refused' ? end.why : '';
    expect(why).toContain(`sha of main (${SAMPLE_SHA})`);
    expect(why).toContain(`scratch base (${SCRATCH_SHA})`);
    expect(postsOf(bench)).toBe(0);
  });

  it('[VSB-03] no scratch bases at all: the refusal says none and a scratch sha is refused, with no failure of the gather (exceptional)', async () => {
    for (const bench of [benchWith(undefined), benchWith(() => [])]) {
      const end = await runBench(bench, { 'bodies/0.md': bodyOf(SCRATCH_SHA) });
      expect(end).toMatchObject({ kind: 'refused', index: 0 });
      expect(end.kind === 'refused' ? end.why : '').toContain('scratch base (none)');
    }
  });

  it('[VSB-04] the gather facts hold the bases of the director and nothing that the model wrote (valid, exceptional)', async () => {
    const found = await run(gather(benchWith(() => [SCRATCH_SHA]).deps, benchWith(() => []).input));
    expect(found.kind === 'ok' ? found.value.facts.scratchBases : undefined).toStrictEqual([
      SCRATCH_SHA,
    ]);
    const plain = await run(gather(benchWith(undefined).deps, benchWith(undefined).input));
    expect(plain.kind === 'ok' ? plain.value.facts.scratchBases : undefined).toStrictEqual([]);
  });
});
