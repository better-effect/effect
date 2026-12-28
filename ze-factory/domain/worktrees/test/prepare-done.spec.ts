import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';
import { scriptedExec, stopper } from '@better-effect/zf-testkit';
import { HOOK_FILE, PREPARE_STEPS, prepareWorktree } from '../src/prepare.ts';
import type { PrepareInput, PrepareOutcome } from '../src/prepare.ts';
import { PREPARE_DONE_FILE } from '../src/prepare-done.ts';

const WORKTREE = '/main/.worktrees/red-12';
const RUN_DIR = '/main/scratch/run';
const PRIVATE_DIR = '/home/octo/ad/runs-private/run';
const DONE = `${PRIVATE_DIR}/${PREPARE_DONE_FILE}`;
const ALL = PREPARE_STEPS.map((step) => ['pnpm', ...step.args].join(' '));
const [INSTALL = '', SECOND = ''] = ALL;

interface Ran {
  readonly keys: readonly string[];
  readonly out: PrepareOutcome;
}

function folder(): MemoryFolder {
  return memoryFolder({ [`${WORKTREE}/${HOOK_FILE}`]: 'hook' });
}

async function prepared(
  files: MemoryFolder,
  over: Partial<PrepareInput> = {},
  world: { readonly abortAt?: string; readonly codes?: Readonly<Record<string, number[]>> } = {},
): Promise<Ran> {
  const stop = stopper();
  const exec = scriptedExec(world.codes ?? {}, {
    onCall: (input) => {
      if ([input.command, ...input.args].join(' ') === world.abortAt) stop.abort();
    },
  });
  const done = await run(
    prepareWorktree(exec, files, {
      worktree: WORKTREE,
      mainClone: '/main',
      nxCacheFolder: '.nx/cache',
      runDir: RUN_DIR,
      privateDir: PRIVATE_DIR,
      head: 'a'.repeat(40),
      signal: stop.signal,
      times: { stepMs: {}, attempts: 1, waitsMs: [] },
      ...over,
    }),
  );
  return {
    keys: exec.calls.map((call) => [call.command, ...call.args].join(' ')),
    out: valueOf(done),
  };
}

describe('done prepare steps: unit tests generated from this BDD description: Given a prepare that a stop cut after some steps, When the prepare of the same run runs again in the same worktree at the same head, Then the done steps are skipped with a line in their log (RSM-45); When the worktree or the head is another one, or no head is given, Then all steps run (RSM-46); When the file of the done steps is broken or cannot be written, or a step failed, Then the steps run again and the prepare does not fail because of the file (RSM-47); When a session writes the file into the run folder, or there is no private folder, Then no step is skipped (RSM-59)', () => {
  it('[RSM-45] a prepare cut in its second step runs from that step on (valid)', async () => {
    const files = folder();
    const cut = await prepared(files, {}, { abortAt: SECOND });
    expect(cut.out.kind).toBe('stopped');
    const again = await prepared(files);
    expect(again.keys).toStrictEqual(ALL.slice(1));
    expect(again.out.kind).toBe('ready');
    expect(files.texts.get(`${RUN_DIR}/logs/prepare-1.log`)).toContain(
      '=== install skipped: done before the restart',
    );
    expect((await prepared(files)).keys).toStrictEqual([]);
  });

  it('[RSM-46] another head, another worktree or no head run all steps (invalid)', async () => {
    const files = folder();
    await prepared(files);
    expect((await prepared(files, { head: 'b'.repeat(40) })).keys).toStrictEqual(ALL);
    files.texts.set(`/other/${HOOK_FILE}`, 'hook');
    expect((await prepared(files, { worktree: '/other' })).keys).toStrictEqual(ALL);
    const plain = folder();
    await prepared(plain, { head: undefined });
    expect(plain.texts.has(DONE)).toBe(false);
    expect((await prepared(plain, { head: '' })).keys).toStrictEqual(ALL);
  });

  it('[RSM-47] a broken file, a failed write and a failed step never skip a step that is not done (exceptional)', async () => {
    for (const text of ['broken', '[]', '{"worktree":1}']) {
      const files = folder();
      files.texts.set(DONE, text);
      expect((await prepared(files)).keys).toStrictEqual(ALL);
    }
    const full = folder();
    full.failNext('writeText');
    expect((await prepared(full)).out.kind).toBe('ready');
    const failing = folder();
    const failed = await prepared(failing, {}, { codes: { [INSTALL]: [1] } });
    expect(failed.out.kind).toBe('failed');
    expect((await prepared(failing)).keys).toStrictEqual(ALL);
  });

  it('[RSM-59] a forged file in the run folder skips no step, and a prepare with no private folder keeps no mark (invalid)', async () => {
    const files = folder();
    await prepared(files);
    const real = files.texts.get(DONE) ?? '';
    const forged = folder();
    forged.texts.set(`${RUN_DIR}/${PREPARE_DONE_FILE}`, real);
    expect((await prepared(forged)).keys).toStrictEqual(ALL);
    const plain = folder();
    await prepared(plain, { privateDir: undefined });
    expect([...plain.texts.keys()].filter((key) => key.endsWith(PREPARE_DONE_FILE))).toStrictEqual(
      [],
    );
    expect((await prepared(plain, { privateDir: undefined })).keys).toStrictEqual(ALL);
  });
});
