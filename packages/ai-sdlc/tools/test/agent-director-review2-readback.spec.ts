import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { TrackerComment } from '../agent-director/src/documents.ts';
import { readBack } from '../agent-director/src/effects.ts';
import type { WriteJob } from '../agent-director/src/effect-types.ts';
import { CLAIM_ID, LOGIN, seedBench } from './support/agent-director/effects-bench.ts';
import type { Bench } from './support/agent-director/effects-bench.ts';
import { SAMPLE_ISSUE, SAMPLE_REPOSITORY } from './support/agent-director/fixtures.ts';

const BODY = 'MERGE CONFLICT with main';

function commentOf(id: number, body: string, author = LOGIN): TrackerComment {
  return {
    id,
    url: `https://github.com/${SAMPLE_REPOSITORY}/issues/${String(SAMPLE_ISSUE)}#issuecomment-${String(id)}`,
    author,
    createdAt: '2026-12-18T09:58:00Z',
    updatedAt: '2026-12-18T09:58:00Z',
    body,
  };
}

function jobOf(bench: Bench, effect: WriteJob['effect']): WriteJob {
  return {
    d: bench.deps,
    i: bench.input,
    index: 0,
    effect,
    body: BODY,
    refs: { issues: new Map(), urls: new Map() },
    pull: undefined,
    prHead: undefined,
  };
}

const conflict = {
  kind: 'comment',
  on: 'issue',
  marker: 'conflict',
  bodyFile: 'bodies/0.md',
} as const;

describe('read-back: unit tests generated from this BDD description: Given an effect whose write may have landed, When the runner reads the tracker back, Then a comment counts only when it is newer than the claim comment of the run, and a label, close or comment on an issue that a file-issue made is read on that issue', () => {
  it('[BAK-01] m4: an identical comment of an earlier round, older than the claim, is not the receipt', async () => {
    const bench = seedBench({ state: 'code-review', comments: [commentOf(CLAIM_ID - 100, BODY)] });
    const back = await run(readBack(jobOf(bench, conflict)));
    expect(back).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[BAK-02] m4: an identical comment that is newer than the claim is the receipt', async () => {
    const bench = seedBench({ state: 'code-review', comments: [commentOf(CLAIM_ID + 5, BODY)] });
    const back = await run(readBack(jobOf(bench, conflict)));
    expect(back).toMatchObject({ kind: 'ok', value: { comment: CLAIM_ID + 5 } });
  });

  it('[BAK-03] m4: an identical body by another login is not the receipt', async () => {
    const bench = seedBench({
      state: 'code-review',
      comments: [commentOf(CLAIM_ID + 5, BODY, 'someone')],
    });
    const back = await run(readBack(jobOf(bench, conflict)));
    expect(back).toStrictEqual({ kind: 'ok', value: undefined });
  });
});
