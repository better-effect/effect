import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  EXTRA_SPEC,
  FIXTURE,
  FIXTURE_COPY,
  GONE_SPEC,
  MODES,
  NEW_SPEC,
  OLD_SPEC,
  OWN_SPEC,
  OWN_SPEC_COPY,
  OWN_TEXT,
  UNRELATED_BASE,
  baseText,
  changed,
  clean,
  commitAll,
  commitStaged,
  git,
  mergeMainChange,
  removeTracked,
  write,
  useFrozenHarness,
} from './support/check-tests-frozen.ts';

const {
  tempDirs,
  run,
  mergedScene,
  expectGateAndBothModes,
  gateRun,
  localRun,
  expectBothModes,
  expectWorkingTreeOnly,
} = useFrozenHarness();

describe('check-tests-frozen after a merge of main', () => {
  it('[FT-21] a merge of main brings in frozen files and the local check does not report them', async () => {
    const scene = mergedScene();
    expect(await gateRun(scene)).toStrictEqual(clean(scene));
    await expectBothModes(scene, clean(scene));
  });

  it('[FT-22] an edit of the own RED spec after the merge is reported', async () => {
    const scene = mergedScene();
    write(scene.dir, OWN_SPEC, 'export const own = 2;\n');
    commitAll(scene.dir, 'edit own spec');
    expect(await gateRun(scene)).toStrictEqual(changed(scene, [OWN_SPEC]));
    await expectBothModes(scene, changed(scene, [OWN_SPEC]));
  });

  it('[FT-23] a committed edit of a file that main brought in is reported', async () => {
    const scene = mergedScene();
    write(scene.dir, NEW_SPEC, 'export const edited = 1;\n');
    commitAll(scene.dir, 'edit inherited spec');
    expect(await gateRun(scene)).toStrictEqual(changed(scene, [NEW_SPEC]));
    await expectBothModes(scene, changed(scene, [NEW_SPEC]));
  });

  it('[FT-24] uncommitted changes of inherited paths and an untracked spec count in the working tree only', async () => {
    const scene = mergedScene();
    write(scene.dir, NEW_SPEC, 'export const edited = 1;\n');
    write(scene.dir, GONE_SPEC, 'export const back = 1;\n');
    write(scene.dir, EXTRA_SPEC, 'export const extra = 1;\n');
    await expectWorkingTreeOnly(scene, [GONE_SPEC, NEW_SPEC, EXTRA_SPEC]);
  });

  it('[FT-25] [regression] without origin/main nothing is exempt', async () => {
    const scene = mergedScene();
    git(scene.dir, ['update-ref', '-d', 'refs/remotes/origin/main']);
    const result = await localRun(scene, ['--committed']);
    expect(result.code).toBe(1);
    for (const file of [NEW_SPEC, OLD_SPEC, FIXTURE, GONE_SPEC])
      expect(result.text).toContain(file);
  });

  it('[FT-26] [regression] a sha from the history of origin/main exempts nothing', async () => {
    const scene = mergedScene();
    const result = await run([scene.baseSha, '--committed'], scene.dir);
    expect(result.code).toBe(1);
    for (const file of [OWN_SPEC, NEW_SPEC]) expect(result.text).toContain(file);
  });

  it('[FT-27] a non-ASCII spec name is reported as it is written', async () => {
    const accented = 'pkg/test/é.spec.ts';
    const scene = mergedScene({ ownSpec: accented });
    write(scene.dir, accented, 'export const own = 2;\n');
    commitAll(scene.dir, 'edit accented spec');
    expect(await gateRun(scene)).toStrictEqual(changed(scene, [accented]));
    await expectBothModes(scene, changed(scene, [accented]));
  });

  it('[FT-28] an origin/main with no shared history cannot be compared', async () => {
    const scene = mergedScene();
    const tree = git(scene.dir, ['rev-parse', 'HEAD^{tree}']);
    const unrelated = git(scene.dir, ['commit-tree', tree, '-m', 'other']);
    git(scene.dir, ['update-ref', 'refs/remotes/origin/main', unrelated]);
    expect((await gateRun(scene, unrelated)).code).toBe(2);
    for (const mode of MODES) {
      const result = await localRun(scene, mode);
      expect(result.code, mode.join(' ')).toBe(2);
      expect(result.text).toContain('cannot compare with origin/main');
    }
  });

  it('[FT-29] a checkout that converts line endings still matches what main brought in', async () => {
    const scene = mergedScene({ autocrlf: true });
    expect(readFileSync(path.join(scene.dir, OLD_SPEC), 'utf8')).toContain('\r\n');
    expect(await gateRun(scene)).toStrictEqual(clean(scene));
    await expectBothModes(scene, clean(scene));
    write(scene.dir, OLD_SPEC, 'export const edited = 1;\r\n');
    await expectWorkingTreeOnly(scene, [OLD_SPEC]);
  });

  it('[FT-30] a symlink to identical bytes is not the file main brought in', async () => {
    const scene = mergedScene();
    const outside = mkdtempSync(path.join(tmpdir(), 'frozen-target-'));
    tempDirs.push(outside);
    const inherited = path.join(scene.dir, OLD_SPEC);
    const target = path.join(outside, 'copy.ts');
    writeFileSync(target, readFileSync(inherited));
    rmSync(inherited);
    symlinkSync(target, inherited);
    await expectWorkingTreeOnly(scene, [OLD_SPEC]);
  });

  it('[FT-39] [regression] a frozen file that main deleted or added never pairs with an own change of the same bytes', async () => {
    const deleted = mergeMainChange(mergedScene(), (dir) => {
      rmSync(path.join(dir, FIXTURE));
    });
    write(deleted.dir, FIXTURE_COPY, baseText(FIXTURE));
    commitAll(deleted.dir, 'own copy of the fixture main deleted');
    await expectGateAndBothModes(deleted, changed(deleted, [FIXTURE_COPY]));

    const added = mergeMainChange(mergedScene(), (dir) => {
      write(dir, OWN_SPEC_COPY, OWN_TEXT);
    });
    removeTracked(added.dir, OWN_SPEC);
    commitStaged(added.dir, 'own spec deleted');
    await expectGateAndBothModes(added, changed(added, [OWN_SPEC]));

    const quiet = mergeMainChange(mergedScene({ quietMain: true }), (dir) => {
      rmSync(path.join(dir, FIXTURE));
    });
    write(quiet.dir, FIXTURE_COPY, baseText(FIXTURE));
    commitAll(quiet.dir, 'own copy of the fixture main deleted');
    await expectGateAndBothModes(quiet, changed(quiet, [FIXTURE_COPY]));
  });

  it('[FT-40] [regression] a clean checkout with an unrelated origin/main still cannot be compared', async () => {
    const scene = mergedScene({ quietMain: true });
    const tree = git(scene.dir, ['rev-parse', 'HEAD^{tree}']);
    const unrelated = git(scene.dir, ['commit-tree', tree, '-m', 'other']);
    git(scene.dir, ['update-ref', 'refs/remotes/origin/main', unrelated]);
    for (const mode of MODES) {
      const result = await localRun(scene, mode);
      expect(result.code, mode.join(' ')).toBe(2);
      expect(result.text).toContain(UNRELATED_BASE);
    }
  });
});
