import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { patchSaverOf } from '../src/wiring-scratch-patch.ts';

const RUN = 'octo/mbp/mbp-worker-1@20261221T100000Z';
const OLD_FOLDER = `/main/.git/ai-sdlc-scratchpad/${RUN}`;
const SCRATCH_ROOT = `/main/.worktrees/scratch/${RUN.replaceAll('/', '-')}`;
const PATCH = 'diff --git a/x.txt b/x.txt\n+one\n';
const FOLDERS = { runFolder: () => OLD_FOLDER, scratchRoot: () => SCRATCH_ROOT };

describe('scratch patch saver: unit tests generated from this BDD description: Given the run folder of an earlier run, which may be gone, and the scratch root of that run, When a patch of a scratch worktree is to be saved, Then the patch is written as scratch-<name>.patch into the run folder when it exists and into the scratch root of the run when it does not, it is read back, and its path is given only when the text that comes back is not empty, while a write or a read that fails, or a text that comes back empty, gives no path.', () => {
  it('[ADSV-01] the patch goes into the run folder when it exists and the path of the file is given (valid)', async () => {
    const files = memoryFolder({ [`${OLD_FOLDER}/ended.json`]: 'x' });
    const saved = valueOf(
      await run(patchSaverOf(files, FOLDERS)({ runID: RUN, name: 'red-5-scratch', patch: PATCH })),
    );
    expect(saved).toBe(`${OLD_FOLDER}/scratch-red-5-scratch.patch`);
    expect(files.texts.get(`${OLD_FOLDER}/scratch-red-5-scratch.patch`)).toBe(PATCH);
  });

  it('[ADSV-02] the patch goes into the scratch root of the run when the run folder is gone (valid)', async () => {
    const files = memoryFolder();
    const saved = valueOf(
      await run(patchSaverOf(files, FOLDERS)({ runID: RUN, name: 'plan-4-scratch', patch: PATCH })),
    );
    expect(saved).toBe(`${SCRATCH_ROOT}/scratch-plan-4-scratch.patch`);
    expect(files.texts.get(saved ?? '')).toBe(PATCH);
  });

  it('[ADSV-03] an empty text that comes back gives no path (invalid)', async () => {
    const files = memoryFolder();
    const saved = valueOf(
      await run(patchSaverOf(files, FOLDERS)({ runID: RUN, name: 'plan-4-scratch', patch: ' \n' })),
    );
    expect(saved).toBeUndefined();
  });

  it('[ADSV-04] a write that fails or a read that fails gives no path (exceptional)', async () => {
    const writing = memoryFolder();
    writing.failNext('writeText');
    expect(
      valueOf(
        await run(
          patchSaverOf(writing, FOLDERS)({ runID: RUN, name: 'plan-4-scratch', patch: PATCH }),
        ),
      ),
    ).toBeUndefined();
    const reading = memoryFolder();
    reading.failNext('readText');
    expect(
      valueOf(
        await run(
          patchSaverOf(reading, FOLDERS)({ runID: RUN, name: 'plan-4-scratch', patch: PATCH }),
        ),
      ),
    ).toBeUndefined();
  });

  it('[ADSV-05] a check of the run folder that fails falls back to the scratch root (exceptional)', async () => {
    const files = memoryFolder({ [`${OLD_FOLDER}/ended.json`]: 'x' });
    files.failNext('exists');
    const saved = valueOf(
      await run(patchSaverOf(files, FOLDERS)({ runID: RUN, name: 'plan-4-scratch', patch: PATCH })),
    );
    expect(saved).toBe(`${SCRATCH_ROOT}/scratch-plan-4-scratch.patch`);
  });
});
