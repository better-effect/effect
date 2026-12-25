import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';
import { holdsOf, ledgerOf } from '@better-effect/zf-state';
import type { ExecRule } from '@better-effect/zf-testkit';
import { SAMPLE_ISSUE, SAMPLE_RUN_DIR, SAMPLE_SHA } from '@better-effect/zf-testkit';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const LEDGER = 'effects.jsonl';
const MAIN = 'm'.repeat(40);
const OLD = 'a'.repeat(40);
const OTHER = 'e'.repeat(40);
const RULES: readonly ExecRule[] = [
  { match: ['git', 'rev-list'] },
  { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
  {
    match: ['pnpm', 'preflight'],
    output: {
      stdout: ['build-lint', 'affected', 'repository', 'no-stubs']
        .map((step) => `${step}  1.0s  ok`)
        .join('\n'),
    },
  },
  { match: ['pnpm', 'nx'] },
];

function seedOf(remote: string): FinishSeed {
  return {
    state: 'green',
    effects: GREEN_HANDOFF,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: RULES,
    git: {
      remote: { 'origin/main': MAIN, 'issue-3562': remote },
      own: [SAMPLE_SHA],
      head: SAMPLE_SHA,
      ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
    },
  };
}

async function started(remote: string, ledger?: string): Promise<FinishBench> {
  const seed = seedOf(remote);
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, GREEN_READY_BODIES);
  if (ledger !== undefined) await run(bench.files.runs.write(SAMPLE_RUN_DIR, LEDGER, ledger));
  return bench;
}

function crashing(bench: FinishBench, at: 'before' | 'after'): FinishBench {
  let armed = true;
  const { git } = bench.deps;
  return {
    ...bench,
    deps: {
      ...bench.deps,
      git: {
        ...git,
        revParse: (ref, cwd) =>
          ref === 'origin/issue-3562' ? git.remoteHead('issue-3562') : git.revParse(ref, cwd),
        pushSha: (input) =>
          op<{ errors: GitError }>('crashing-push')(async (ctx) => {
            const crash = armed;
            armed = false;
            if (crash && at === 'before') panic(new Error('the runner died'));
            await ctx.use(git.pushSha(input));
            if (crash) panic(new Error('the runner died'));
          }),
      },
    },
  };
}

function pushIntent(head: string | undefined): string {
  const receipt = head === undefined ? {} : { head };
  return `${JSON.stringify({ index: 0, phase: 'intent', kind: 'push', at: 't', receipt })}\n`;
}

function traceOf(bench: FinishBench): string {
  return (
    bench.tracker
      .commentsOf(SAMPLE_ISSUE)
      .map((comment) => comment.body)
      .find((body) => body.startsWith('TRACE')) ?? ''
  );
}

function parked(bench: FinishBench): boolean {
  return holdsOf(bench.cell.get()).some((record) => record.cause === 'session-pushed');
}

function found(bench: FinishBench): number {
  return bench.log.events.filter((event) => event.event === 'own-push-found').length;
}

describe('finish after the own push of the runner: unit tests generated from this BDD description: Given a runner that writes the sha of its push into the ledger before the push, When it dies right after the push and starts again, Then the second finish knows its own commit, pushes nothing more and hands off (OWP-01); When it dies before the push reached the remote, Then the second finish pushes once and hands off (OWP-02); When the remote holds a commit of the run that no ledger line names, Then the push is a push of the session and the slot rests (OWP-03)', () => {
  it('[OWP-01] a crash right after the push: the next finish hands off with one push and no hold (exceptional)', async () => {
    const bench = crashing(await started(OLD), 'after');
    await runFinish(bench);
    expect(bench.git.shaPushes).toHaveLength(1);
    expect(bench.cell.get().slots[0]?.run?.effectsDone).toBe(0);
    const text = await run(bench.files.runs.read(SAMPLE_RUN_DIR, LEDGER));
    expect(text.kind === 'ok' ? ledgerOf(text.value) : []).toMatchObject([
      { phase: 'intent', kind: 'push', receipt: { head: SAMPLE_SHA } },
    ]);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(bench.git.shaPushes).toHaveLength(1);
    expect(found(bench)).toBe(1);
    expect(parked(bench)).toBe(false);
    expect(traceOf(bench)).toContain('outcome=handed-off');
  });

  it('[OWP-02] a crash before the push reached the remote: the next finish pushes once and hands off (exceptional)', async () => {
    const bench = crashing(await started(OLD), 'before');
    await runFinish(bench);
    expect(bench.git.shaPushes).toHaveLength(0);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(bench.git.shaPushes).toStrictEqual([{ sha: SAMPLE_SHA, branch: 'issue-3562' }]);
    expect(found(bench)).toBe(0);
  });

  it('[OWP-03] a commit of the run on the remote with no ledger line, with a line for another sha or with a line that names no sha is a push of the session (invalid)', async () => {
    for (const ledger of [undefined, pushIntent(OTHER), pushIntent(undefined)]) {
      const bench = await started(SAMPLE_SHA, ledger);
      const end = await runFinish(bench);
      expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
      expect(traceOf(bench)).toContain('cause: session-pushed');
      expect(parked(bench)).toBe(true);
      expect(bench.git.shaPushes).toHaveLength(0);
    }
  });
});
