import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { valueOp } from '@better-effect/zf-model';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { sinkFactoryOf } from '../src/wiring-scratch-patch.ts';
import { patchSinkOf } from '../src/scratch-patch-sink.ts';

const RUN = 'octo/mbp/mbp-worker-1@20261221T100000Z';
const OLD_FOLDER = `/main/.git/ai-sdlc-scratchpad/${RUN}`;
const SCRATCH_ROOT = `/main/.worktrees/scratch/${RUN.replaceAll('/', '-')}`;
const PATCH = 'diff --git a/x.txt b/x.txt\n+one\n';
const BASE = 'c'.repeat(40);
const FOLDERS = { runFolder: () => OLD_FOLDER, scratchRoot: () => SCRATCH_ROOT };

describe('scratch patch sink: unit tests generated from this BDD description: Given the run folder of an earlier run, which may be gone, and the scratch root of that run, When a patch of a scratch worktree is to be placed and sealed, Then the file is scratch-<name>.patch in the run folder when it exists and in the scratch root of the run when it does not, and the seal writes the base sha into the side file <patch>.base and says yes only when the patch file that git wrote is there and is not empty, while a write or a read that fails, or a file that is empty, says no.', () => {
  it('[ADPS-01] the file goes into the run folder when it exists, and the seal writes the base sha beside it (valid)', async () => {
    const files = memoryFolder({ [`${OLD_FOLDER}/ended.json`]: 'x' });
    const sink = sinkFactoryOf(files, FOLDERS)(RUN);
    const file = valueOf(await run(sink.fileOf('red-5-scratch')));
    expect(file).toBe(`${OLD_FOLDER}/scratch-red-5-scratch.patch`);
    files.texts.set(file ?? '', PATCH);
    expect(valueOf(await run(sink.seal({ file: file ?? '', base: BASE })))).toBe(true);
    expect(files.texts.get(`${file ?? ''}.base`)).toBe(`${BASE}\n`);
  });

  it('[ADPS-02] the file goes into the scratch root of the run when the run folder is gone (valid)', async () => {
    const files = memoryFolder();
    const sink = sinkFactoryOf(files, FOLDERS)(RUN);
    expect(valueOf(await run(sink.fileOf('plan-4-scratch')))).toBe(
      `${SCRATCH_ROOT}/scratch-plan-4-scratch.patch`,
    );
  });

  it('[ADPS-03] a patch file that git did not write, or an empty one, is not sealed (invalid)', async () => {
    const files = memoryFolder();
    const sink = patchSinkOf(files, valueOp('/runs'));
    const file = '/runs/scratch-x.patch';
    expect(valueOf(await run(sink.seal({ file, base: BASE })))).toBe(false);
    files.texts.set(file, ' \n');
    expect(valueOf(await run(sink.seal({ file, base: BASE })))).toBe(false);
  });

  it('[ADPS-04] a side file that cannot be written or a patch that cannot be read is not sealed (exceptional)', async () => {
    const file = '/runs/scratch-x.patch';
    const writing = memoryFolder({ [file]: PATCH });
    writing.failNext('writeText');
    const sinkA = patchSinkOf(writing, valueOp('/runs'));
    expect(valueOf(await run(sinkA.seal({ file, base: BASE })))).toBe(false);
    const reading = memoryFolder({ [file]: PATCH });
    reading.failNext('readText');
    const sinkB = patchSinkOf(reading, valueOp('/runs'));
    expect(valueOf(await run(sinkB.seal({ file, base: BASE })))).toBe(false);
  });

  it('[ADPS-05] a check of the run folder that fails falls back to the scratch root (exceptional)', async () => {
    const files = memoryFolder({ [`${OLD_FOLDER}/ended.json`]: 'x' });
    files.failNext('exists');
    const sink = sinkFactoryOf(files, FOLDERS)(RUN);
    expect(valueOf(await run(sink.fileOf('plan-4-scratch')))).toBe(
      `${SCRATCH_ROOT}/scratch-plan-4-scratch.patch`,
    );
  });
});
