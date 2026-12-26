import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { TICK_MS } from '@better-effect/zf-model';
import type { GitExtras } from '@better-effect/zf-model';
import { realTables, sampleConfig, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import { runDirector } from '../src/loop.ts';
import type { DirectorEnd } from '../src/loop.ts';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';
import { quietSteps } from './support/quiet-steps.ts';

const CONFIG = sampleConfig();
const TEXTS: Readonly<Record<string, string>> = Object.freeze({
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.limitsFile}`]: '- `lease`: A claim lease is 30 minutes.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.markersFile}`]: '- `claim`: `CLAIM stage=<state>`.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[0] ?? ''}`]: realTables()[0] ?? '',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[1] ?? ''}`]: realTables()[1] ?? '',
});
const TICKS = 40;
const FLUSHES = 6;

async function seenExtras(patch: {
  readonly defaultBranch?: string;
  readonly git?: number;
}): Promise<readonly (GitExtras | undefined)[]> {
  const config = sampleConfig({
    git: {
      callSeconds: patch.git ?? 60,
      fetchSeconds: 120,
      listSeconds: 20,
      listTries: 3,
      pushMinutes: 30,
    },
  });
  const parts: TestDeps = testDeps({
    steps: quietSteps(),
    texts: TEXTS,
    plan: {
      config,
      ...(patch.defaultBranch === undefined ? {} : { defaultBranch: patch.defaultBranch }),
    },
  });
  const seen: (GitExtras | undefined)[] = [];
  const deps = {
    ...parts.deps,
    git: (_clone: string, _repository: string, extras?: GitExtras) => {
      seen.push(extras);
      return parts.git;
    },
  };
  let end: DirectorEnd | undefined;
  const finished = (async (): Promise<void> => {
    const result: Result<DirectorEnd, unknown> = await run(
      runDirector(parts.plan, deps),
      {},
      { clock: parts.clock },
    );
    if (result.kind === 'ok') end = result.value;
  })();
  const flush = async (): Promise<void> => {
    for (let count = 0; count < FLUSHES; count += 1) await parts.clock.advance(0);
  };
  for (let count = 0; count < TICKS && seen.length === 0; count += 1) {
    await flush();
    await parts.clock.advance(TICK_MS);
    await flush();
  }
  parts.signals.send('SIGINT');
  for (let count = 0; count < TICKS && end === undefined; count += 1) {
    await flush();
    await parts.clock.advance(TICK_MS);
    await flush();
  }
  await finished;
  return seen;
}

describe('git extras of the loop: unit tests generated from this BDD description: Given a plan that holds the git times of the config and maybe the default branch that the start read, When the loop makes its git port, Then the port is made once with the config times and the default branch (ADGX-01), a plan with no default branch gives extras with the times only (ADGX-02), and the smallest call time of the config reaches the port as it is (ADGX-03)', () => {
  it('[ADGX-01] the loop builds its git port with the config git times and the default branch of the plan (valid)', async () => {
    const seen = await seenExtras({ defaultBranch: 'trunk', git: 45 });
    expect(seen[0]).toStrictEqual({
      times: { callSeconds: 45, fetchSeconds: 120, listSeconds: 20, listTries: 3, pushMinutes: 30 },
      defaultBranch: 'trunk',
    });
  });

  it('[ADGX-02] a plan with no default branch gives extras with the times only (invalid)', async () => {
    const seen = await seenExtras({});
    expect(seen[0]).toStrictEqual({
      times: { callSeconds: 60, fetchSeconds: 120, listSeconds: 20, listTries: 3, pushMinutes: 30 },
    });
    expect('defaultBranch' in (seen[0] ?? {})).toBe(false);
  });

  it('[ADGX-03] the smallest call time of the config reaches the port (exceptional)', async () => {
    const seen = await seenExtras({ git: 1 });
    expect(seen[0]?.times?.callSeconds).toBe(1);
  });
});
