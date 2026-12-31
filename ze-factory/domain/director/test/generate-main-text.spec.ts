import { describe, expect, it } from '@rstest/core';
import { err, ok, panic, run } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { SAMPLE_SLOT, sampleOrder } from '@better-effect/zf-testkit';
import { heldOf } from '../src/finish-common.ts';
import type { ActInput } from '../src/finish-stage.ts';
import { regenerated } from '../src/proposal-generate.ts';
import type { Regenerated } from '../src/proposal-generate.ts';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const SOURCE = 'packages/lint/src/a.ts';
const CONFIG = '.oxlintrc.json';
const COMMAND = ['pnpm', 'run', 'gen:lint-config'];
const FAULTS = { retryWaitsSeconds: [], requeues: 0, requeueSeconds: 60, generateTries: 0 };
const MAIN_RANGE = 'HEAD...origin/main';
const BASE = 'b'.repeat(40);
const NOTHING_LEFT = 'left no change to commit';

interface Case {
  readonly inRun?: boolean;
  readonly keep?: boolean;
  readonly onMain?: string;
  readonly own?: string;
  readonly mainChanged?: readonly string[];
  readonly writes?: string;
  readonly file?: string;
  readonly diffFails?: boolean;
}

function gitFault(): GitError {
  return new GitError({ message: 'boom', args: [], stderr: '' });
}

function childOf(writes: string): { readonly entries?: string } {
  return writes.endsWith('/') ? { entries: `100644 ${BASE} 0\t${writes}a.md\0` } : {};
}

async function made(input: Case): Promise<{ done: Regenerated; bench: FinishBench; ran: boolean }> {
  const { keep = true, onMain = 'main', own = 'main', writes = CONFIG, file = CONFIG } = input;
  const bench = finishBench({
    state: 'green',
    git: { files: { [`origin/main:${file}`]: onMain }, ...childOf(writes) },
    rules: [{ match: COMMAND }],
    texts: { [`${WORKTREE}/${file}`]: own },
  });
  const diff: GitPort['diff'] = (_cwd, range) => async () =>
    Promise.resolve(
      input.diffFails === true
        ? err(gitFault())
        : ok(range === MAIN_RANGE ? (input.mainChanged ?? [CONFIG]).join('\n') : SOURCE),
    );
  const deps = {
    ...bench.deps,
    git: { ...bench.deps.git, diff },
    faults: { ...FAULTS, keepMainOutputs: keep, mergeMainInRun: input.inRun === true },
    generators: [{ when: '^packages/lint/src/', writes, command: COMMAND }],
    exists: () => async () => Promise.resolve(ok(true)),
  };
  const held = heldOf(deps, SAMPLE_SLOT);
  if (held === undefined) return panic('the bench holds no run');
  const a: ActInput = {
    d: deps,
    r: { slot: SAMPLE_SLOT, from: 'result', stopping: 'none' },
    order: sampleOrder(),
    result: bench.input.result,
  };
  const ended = await run(regenerated(a, held, { path: WORKTREE, files: [SOURCE] }));
  if (ended.kind !== 'ok') return panic(`regenerated ${ended.kind}`);
  const ran = bench.exec.calls.some((call) => call.args.includes('gen:lint-config'));
  return { done: ended.value, bench, ran };
}

async function emptied(keep: boolean, staged = false): Promise<FinishBench> {
  const seed: FinishSeed = {
    state: 'green',
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    git: {
      head: BASE,
      status: [` M ${CONFIG}`],
      ...(staged ? { stagedPaths: [{ path: CONFIG, regular: true }] } : {}),
    },
    effects: [],
    noReleaseReason: true,
    result: { outcome: 'needs-input' },
    rules: [{ match: ['node'] }, { match: ['pnpm'] }],
  };
  const bench = finishBench(seed);
  const change = { base: BASE, message: 'Take the config of main' };
  await prepareFiles(bench, {
    ...seed,
    resultText: JSON.stringify({ ...bench.input.result, change }),
  });
  await runFinish({
    ...bench,
    deps: {
      ...bench.deps,
      faults: { ...FAULTS, keepMainOutputs: keep },
      git: {
        ...bench.deps.git,
        commitStaged: () => async () => Promise.resolve(err(gitFault())),
      },
    },
  });
  return bench;
}

function toldOf(bench: FinishBench): string {
  return bench.followUps.flatMap((each) => each.lines).join(' ');
}

describe('a generated file that holds the text of main', () => {
  it('[GMT-01] a file with the text of main that main changed after the merge base is kept, and the note names the file and the exit (valid)', async () => {
    const { done, bench, ran } = await made({});
    expect(ran).toBe(false);
    expect(done).toMatchObject({ kind: 'done', written: [] });
    const note = done.kind === 'done' ? done.notes.join(' ') : '';
    expect(note).toContain(CONFIG);
    expect(note).toContain(
      'environment: the conflict with main is cleared, the next run merges main',
    );
    expect(bench.log.events.find((event) => event.event === 'generate-held')?.detail).toStrictEqual(
      { command: COMMAND.join(' '), file: CONFIG },
    );
  });

  it('[GMT-02] [regression] a file with another text than main, a file that main did not change and an output folder with no file that holds the text of main are written (invalid)', async () => {
    const cases: readonly Case[] = [
      { own: 'branch' },
      { mainChanged: ['packages/a/b.ts'] },
      { writes: 'packages/lint/docs/', mainChanged: ['packages/lint/docs/a.md'] },
    ];
    for (const each of cases) expect((await made(each)).ran).toBe(true);
  });

  it('[GMT-03] with the key off the generator runs over the text of main, as before (valid)', async () => {
    expect((await made({ keep: false })).ran).toBe(true);
  });

  it('[GMT-04] a list of the changes of main that git cannot give lets the generator run (exceptional)', async () => {
    expect((await made({ diffFails: true })).ran).toBe(true);
  });

  it('[GMT-05] a commit that fails because nothing is staged is a follow-up (invalid)', async () => {
    expect(toldOf(await emptied(true))).toContain(NOTHING_LEFT);
  });

  it('[GMT-06] a commit that fails with a staged file, or with the key off, ends the run (exceptional)', async () => {
    for (const bench of [await emptied(true, true), await emptied(false)]) {
      expect(toldOf(bench)).not.toContain(NOTHING_LEFT);
      expect(bench.followUps).toStrictEqual([]);
    }
  });

  it('[GMT-07] with the merge in the same run the note names that merge and no exit (valid)', async () => {
    const { done } = await made({ inRun: true });
    const note = done.kind === 'done' ? done.notes.join(' ') : '';
    expect(note).toContain('The director merges main in this run');
    expect(note).not.toContain('the next run merges main');
  });

  it('[GMT-10] [regression] a folder with one file that holds the text of main is kept, and the note and the event name that file (valid)', async () => {
    const file = 'packages/lint/docs/a.md';
    const mainChanged = ['packages/lint/docs/b.md', file];
    const { done, bench, ran } = await made({ writes: 'packages/lint/docs/', file, mainChanged });
    expect(ran).toBe(false);
    expect(done).toMatchObject({ kind: 'done', written: [] });
    expect(done.kind === 'done' ? done.notes.join(' ') : '').toContain(file);
    expect(bench.log.events.find((event) => event.event === 'generate-held')?.detail).toStrictEqual(
      { command: COMMAND.join(' '), file },
    );
  });
});
