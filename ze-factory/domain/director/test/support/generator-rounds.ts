import { ok } from '@better-effect/kernel';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../../src/testkit/finish-bench.ts';
import { repoFaults } from './repo-faults.ts';

const SOURCE = 'packages/kernel/src/scope.ts';
const REPORT = 'packages/kernel/etc/kernel.api.md';
const WRITE = 'pnpm nx run kernel:api-report-write';
const FAILED_GATE = 'Failed tasks:\n\n- tools:vocabulary';

const BASE = 'b'.repeat(40);
const shaOf = (commits: number): string => (commits === 0 ? BASE : String(commits).repeat(40));

function seedOf(): FinishSeed {
  return {
    state: 'green',
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    git: { head: shaOf(0), status: [` M ${SOURCE}`], diff: `${SOURCE}\n` },
    effects: [],
    noReleaseReason: true,
    result: { outcome: 'needs-input' },
    localGates: { green: ['clean-tree', 'has-commits', 'vocabulary'] },
    rules: [
      { match: WRITE.split(' '), output: { code: 1, stderr: 'error TS2322: the same text' } },
      { match: ['pnpm', 'nx', 'run-many'], output: { code: 1, stdout: FAILED_GATE } },
      { match: ['node'] },
      { match: ['pnpm'] },
    ],
  };
}

function commitsOf(bench: FinishBench): number {
  return bench.git.calls.filter((call) => call.method === 'commitStaged').length;
}

interface GeneratorEnd {
  readonly runs: number;
  readonly followUps: number;
  readonly events: FinishBench['log']['events'];
}

export async function generatorRounds(rounds: number): Promise<GeneratorEnd> {
  const seed = seedOf();
  const base = finishBench(seed);
  const { git } = base.deps;
  const bench: FinishBench = {
    ...base,
    deps: {
      ...base.deps,
      faults: repoFaults(),
      generators: [
        {
          when: '^packages/([a-z-]+)/src/',
          writes: 'packages/$1/etc/$1.api.md',
          command: ['pnpm', 'nx', 'run', '$1:api-report-write'],
        },
      ],
      exists: (file) => async () => Promise.resolve(ok(file === `${WORKTREE}/${REPORT}`)),
      git: {
        ...git,
        status: () => async () => Promise.resolve(ok(commitsOf(base) > 0 ? [] : [` M ${SOURCE}`])),
        head: () => async () => Promise.resolve(ok(shaOf(commitsOf(base)))),
      },
    },
  };
  for (let round = 0; round < rounds; round += 1) {
    const change = { base: shaOf(commitsOf(base)), message: 'Edit the scope' };
    await prepareFiles(bench, {
      ...seed,
      resultText: JSON.stringify({ ...base.input.result, change }),
    });
    await runFinish(bench);
  }
  const runs = base.exec.calls.filter(
    (call) => [call.command, ...call.args].join(' ') === WRITE,
  ).length;
  return { runs, followUps: base.followUps.length, events: base.log.events };
}
