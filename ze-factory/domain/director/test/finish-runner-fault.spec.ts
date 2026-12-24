import { describe, expect, it } from '@rstest/core';
import type { ExecRule } from '@better-effect/zf-testkit';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishSeed } from '../src/testkit/finish-bench.ts';

const SELF = ['node', '--conditions=@better-effect/source'];
const MAIN = 'm'.repeat(40);
const CLEAN = { code: 0, stdout: 'worker-report: clean' };
const GATE_RULES: readonly ExecRule[] = [
  { match: ['git', 'rev-list'] },
  { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
  {
    match: ['pnpm', 'preflight'],
    output: {
      stdout: [
        'build-lint  1.0s  ok',
        'affected  1.0s  ok',
        'repository  1.0s  ok',
        'no-stubs  1.0s  ok',
      ].join('\n'),
    },
  },
  { match: ['pnpm', 'nx'] },
];

const SEED: FinishSeed = {
  state: 'green',
  effects: GREEN_HANDOFF,
  result: { outcome: 'handed-off', releaseReason: 'handoff' },
  rules: [...GATE_RULES, { match: SELF, outputs: [CLEAN, CLEAN] }],
  git: {
    remote: { 'origin/main': MAIN, 'issue-3562': 'e'.repeat(40) },
    ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
  },
};

async function finishedWith(message: string | undefined) {
  const bench = finishBench(SEED);
  if (message !== undefined) bench.git.failNext('pushSha', 'x', message);
  await prepareFiles(bench, SEED, GREEN_READY_BODIES);
  return { bench, end: await runFinish(bench) };
}

describe('a fault of the runner at the push: unit tests generated from this BDD description: Given a result whose push effect runs, When the push fails because the main clone holds a refused config key or the remote url is refused, Then the run ends failed with the defect cause and the finish answer names a fatal class, so that the runner drains (FRF-01, FRF-02); When the push works, Then no fatal class is named (FRF-03); When the push fails with a remote refusal of the branch, Then the class is the ordinary one (FRF-04)', () => {
  it('[FRF-01] a refused config key of the main clone at the push ends the run failed and the runner drains (invalid)', async () => {
    const { bench, end } = await finishedWith('git-config-refused: main-clone: credential.helper');
    expect(end).toMatchObject({
      kind: 'finished',
      summary: { outcome: 'failed' },
      fatal: 'runner-fault',
    });
    expect(bench.git.calls.filter((call) => call.method === 'pushSha')).toHaveLength(1);
  });

  it('[FRF-02] a refused remote url at the push ends the run failed and the runner drains (invalid)', async () => {
    const { end } = await finishedWith('remote-refused-url: https://example.com/x.git');
    expect(end).toMatchObject({ kind: 'finished', fatal: 'runner-fault' });
  });

  it('[FRF-03] a push that works names no fatal class (valid)', async () => {
    const { end } = await finishedWith(undefined);
    expect(end).toMatchObject({ kind: 'finished', fatal: undefined });
  });

  it('[FRF-04] a push that the remote refuses names no runner fault (exceptional)', async () => {
    const { end } = await finishedWith('remote-refused');
    expect(end).toMatchObject({ kind: 'finished' });
    expect(end.kind === 'finished' ? end.fatal : 'x').not.toBe('runner-fault');
  });
});
