import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ok } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { isFrozenPath, parseRawDiff } from '../frozen-diff.ts';
import {
  ACCENT_TEST,
  COLON_PATH,
  EDITED_TEXT,
  FIRST_COPY,
  FIRST_FROZEN,
  FIRST_FROZEN_MOVED,
  FREE_SOURCE,
  FREE_SOURCE_INTO_TEST,
  MOVED_ACCENT_TEST,
  MOVED_SECOND_TEST,
  MOVED_TEST,
  RAW_DIFF_ERROR,
  RAW_MODIFY,
  RAW_RENAME,
  RAW_SHORT,
  RAW_SOURCE_ID,
  RAW_TARGET_ID,
  RED_TEST,
  RED_TEST_TEXT,
  SECOND_COPY,
  SECOND_SOURCE,
  SECOND_SOURCE_MOVED,
  SECOND_TEST,
  SHARED_TEXT,
  TEST_INTO_SOURCE,
  UNREADABLE_RECORD,
  UNTRACKED_ACCENT_SPEC,
  commitAll,
  commitStaged,
  failureOf,
  frozenAtMain,
  git,
  listedPaths,
  moveFile,
  removeTracked,
  track,
  write,
  useFrozenHarness,
} from './support/check-tests-frozen.ts';

const { tempDirs, makeRepo, redRepo, run } = useFrozenHarness();

describe('check-tests-frozen', () => {
  it('[FT-01] nothing changed since the RED commit', async () => {
    const { dir, redSha } = makeRepo();
    const result = await run([redSha], dir);
    expect(result.code).toBe(0);
    expect(result.text).toContain('frozen paths unchanged');
  });

  it('[FT-02] only implementation files changed', async () => {
    const { dir, redSha } = makeRepo();
    write(dir, 'src/a.ts', 'export const a = 2;\n');
    commitAll(dir, 'green');
    const result = await run([redSha], dir);
    expect(result.code).toBe(0);
  });

  it('[FT-03] a spec file was modified in the working tree', async () => {
    const { dir, redSha } = makeRepo();
    write(dir, 'test/a.spec.ts', 'export const t = 2;\n');
    const result = await run([redSha], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain('test/a.spec.ts');
  });

  it('[FT-04] a new untracked test file appeared', async () => {
    const { dir, redSha } = makeRepo();
    write(dir, 'pkg/test/new.spec.ts', 'export const n = 1;\n');
    const result = await run([redSha], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain('pkg/test/new.spec.ts');
  });

  it('[FT-05] a fixture was deleted in a later commit', async () => {
    const { dir, redSha } = makeRepo();
    rmSync(path.join(dir, 'tools/lint-fixtures/clean/x.ts'));
    commitAll(dir, 'delete fixture');
    const result = await run([redSha, '--committed'], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain('tools/lint-fixtures/clean/x.ts');
  });

  it('[FT-06] committed-only mode ignores the working tree', async () => {
    const { dir, redSha } = makeRepo();
    write(dir, 'test/a.spec.ts', 'export const t = 2;\n');
    const result = await run([redSha, '--committed'], dir);
    expect(result.code).toBe(0);
  });

  it('[FT-10] the sha argument is required', async () => {
    const { dir } = makeRepo();
    const result = await run([], dir);
    expect(result.code).toBe(2);
    expect(result.text.toLowerCase()).toContain('usage');
  });

  it('[FT-11] an unknown sha is rejected', async () => {
    const { dir } = makeRepo();
    const result = await run(['deadbeef'], dir);
    expect(result.code).toBe(2);
    expect(result.text).toContain('unknown commit');
  });

  it('[FT-12] running outside a git repository is rejected', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'frozen-nogit-'));
    tempDirs.push(dir);
    const result = await run(['abc'], dir);
    expect(result.code).toBe(2);
  });

  it('[FT-13] path classification', () => {
    const frozen = [
      'packages/core/test/op.spec.ts',
      'packages/core/test/helpers.ts',
      'x/fixtures/a.json',
      'tools/lint-fixtures/clean/a.ts',
      'ai-plans/bdd/test/x.spec.ts',
      'ai-plans/bdd/test/helpers.ts',
      'ai-plans/bdd/fixtures/x.json',
    ];
    const free = [
      'packages/core/src/op.ts',
      'packages/core/src/testing.ts',
      'tools/scripts/x.ts',
      'a.feature.md',
      'packages/core/src/a.feature.md',
      'ai-plans/bdd/x/a.feature.md',
      'ai-plans/bdd/test/clock.feature.md',
    ];
    for (const file of frozen) {
      expect(isFrozenPath(file), file).toBe(true);
    }
    for (const file of free) {
      expect(isFrozenPath(file), file).toBe(false);
    }
  });

  it('[FT-14] the packages/test package folder is not frozen, its test folders are', () => {
    const frozen = [
      'packages/test/test/clock-contract.spec.ts',
      'packages/test/test/support/x.ts',
      'packages/core/test/clock.spec.ts',
      'packages/test/fixtures/x',
      'packages/test/src/__snapshots__/a.snap',
      'packages/test/src/fake.spec.ts',
      'tools/scripts/test/x.spec.ts',
      'tools/lint-fixtures/x',
      'test/a.ts',
    ];
    const free = [
      'packages/test/src/fake-clock.ts',
      'packages/test/src/index.ts',
      'packages/test/package.json',
      'packages/test/README.md',
      'packages/test/rstest.config.ts',
    ];
    for (const file of frozen) {
      expect(isFrozenPath(file), file).toBe(true);
    }
    for (const file of free) {
      expect(isFrozenPath(file), file).toBe(false);
    }
  });

  it('[FT-15] only the packages/test folder itself is exempt', () => {
    const lookAlikes = [
      'packages/testing/test/a.ts',
      'x/packages/test/a.ts',
      'packages/test/src/test/x.ts',
    ];
    for (const file of lookAlikes) {
      expect(isFrozenPath(file), file).toBe(true);
    }
  });

  it('[FT-16] no other tracked path changes its classification', () => {
    const root = git(import.meta.dirname, ['rev-parse', '--show-toplevel']);
    const tracked = git(root, ['ls-files', '-z'])
      .split('\0')
      .filter((file) => file.length > 0);
    expect(tracked.length).toBeGreaterThan(0);
    const changed = tracked.filter((file) => isFrozenPath(file) !== frozenAtMain(file));
    for (const file of changed) {
      expect(file.startsWith('packages/test/'), file).toBe(true);
      expect(file.startsWith('packages/test/test/'), file).toBe(false);
      expect(isFrozenPath(file), file).toBe(false);
    }
  });

  it('[FT-17] a GREEN change to the test package source passes the guard', async () => {
    const { dir } = makeRepo();
    write(dir, 'packages/test/src/a.ts', 'export const a = 1;\n');
    write(dir, 'packages/test/package.json', '{}\n');
    write(dir, 'packages/test/test/a.spec.ts', 'export const t = 1;\n');
    commitAll(dir, 'red of the test package');
    const redSha = git(dir, ['rev-parse', 'HEAD']);

    write(dir, 'packages/test/src/a.ts', 'export const a = 2;\n');
    write(dir, 'packages/test/package.json', '{ "private": true }\n');
    commitAll(dir, 'green');
    const green = await run([redSha, '--committed'], dir);
    expect(green.code, green.text).toBe(0);
    expect(green.text).toContain('frozen paths unchanged');

    write(dir, 'packages/test/test/a.spec.ts', 'export const t = 2;\n');
    commitAll(dir, 'frozen change');
    const rejected = await run([redSha, '--committed'], dir);
    expect(rejected.code, rejected.text).toBe(1);
    expect(rejected.text).toContain('packages/test/test/a.spec.ts');
    expect(rejected.text).not.toContain('packages/test/src');
  });

  it('[FT-18] feature files under ai-plans/bdd are not frozen, also under a test folder', async () => {
    const { dir } = makeRepo();
    track(dir, 'ai-plans/bdd/core/op.feature.md', 'Feature: op\n');
    track(dir, 'ai-plans/bdd/test/clock.feature.md', 'Feature: clock\n');
    commitAll(dir, 'red with feature files');
    const redSha = git(dir, ['rev-parse', 'HEAD']);

    write(dir, 'ai-plans/bdd/core/op.feature.md', 'Feature: op changed\n');
    removeTracked(dir, 'ai-plans/bdd/test/clock.feature.md');
    commitAll(dir, 'edit and delete feature files');
    const result = await run([redSha, '--committed'], dir);
    expect(result.code, result.text).toBe(0);
    expect(result.text).toContain('frozen paths unchanged');
    expect(result.text).not.toContain('ai-plans');
  });

  it('[FT-19] a spec or fixture next to a feature file is still reported, the feature file is not', async () => {
    const { dir } = makeRepo();
    track(dir, 'ai-plans/bdd/test/b.spec.ts', 'export const b = 1;\n');
    track(dir, 'ai-plans/bdd/fixtures/c.json', '{}\n');
    track(dir, 'ai-plans/bdd/x/a.feature.md', 'Feature: x\n');
    commitAll(dir, 'red with a spec, a fixture and a feature file');
    const redSha = git(dir, ['rev-parse', 'HEAD']);

    write(dir, 'test/a.spec.ts', 'export const t = 2;\n');
    write(dir, 'ai-plans/bdd/test/b.spec.ts', 'export const b = 2;\n');
    write(dir, 'ai-plans/bdd/fixtures/c.json', '{ "c": 2 }\n');
    write(dir, 'ai-plans/bdd/x/a.feature.md', 'Feature: x changed\n');
    commitAll(dir, 'change all four');
    const result = await run([redSha, '--committed'], dir);
    expect(result.code, result.text).toBe(1);
    const listed = result.text.split('\n');
    expect(listed).toContain('test/a.spec.ts');
    expect(listed).toContain('ai-plans/bdd/test/b.spec.ts');
    expect(listed).toContain('ai-plans/bdd/fixtures/c.json');
    expect(result.text).not.toContain('a.feature.md');
  });

  it('[FT-20] the manifest interface is gone: --record is refused and no manifest is mentioned', async () => {
    const { dir, redSha } = makeRepo();
    const recorded = await run([redSha, '--record'], dir);
    expect(recorded.code, recorded.text).toBe(2);
    expect(recorded.text.toLowerCase()).toContain('usage');
    expect(recorded.text).not.toContain('--record');
    expect(existsSync(path.join(dir, 'ai-plans', '.frozen'))).toBe(false);

    const plain = await run([redSha], dir);
    expect(plain.code, plain.text).toBe(0);
    expect(plain.text.toLowerCase()).not.toContain('manifest');
  });

  it('[FT-31] a spec moved to another frozen path with the same bytes counts as unchanged', async () => {
    const { dir, redSha } = makeRepo();
    moveFile(dir, RED_TEST, MOVED_TEST);
    const staged = await run([redSha], dir);
    expect(staged.code, staged.text).toBe(0);
    expect(staged.text).toContain('frozen paths unchanged');

    commitStaged(dir, 'move the spec');
    const committed = await run([redSha, '--committed'], dir);
    expect(committed.code, committed.text).toBe(0);
    expect(committed.text).toContain('frozen paths unchanged');
  });

  it('[FT-32] [regression] a moved spec with one changed line reports both paths', async () => {
    const { dir, redSha } = makeRepo();
    moveFile(dir, RED_TEST, MOVED_TEST);
    track(dir, MOVED_TEST, EDITED_TEXT);
    const staged = await run([redSha], dir);
    expect(staged.code, staged.text).toBe(1);
    expect(listedPaths(staged)).toStrictEqual([MOVED_TEST, RED_TEST]);

    commitStaged(dir, 'move and edit the spec');
    const committed = await run([redSha, '--committed'], dir);
    expect(committed.code, committed.text).toBe(1);
    expect(listedPaths(committed)).toStrictEqual([MOVED_TEST, RED_TEST]);
  });

  it('[FT-33] identical frozen files pair one to one and an unrelated move of the same bytes does not split a move', async () => {
    const twins = redRepo({ [SECOND_TEST]: RED_TEST_TEXT });
    moveFile(twins.dir, RED_TEST, MOVED_TEST);
    moveFile(twins.dir, SECOND_TEST, MOVED_SECOND_TEST);
    commitStaged(twins.dir, 'move both specs');
    const moved = await run([twins.redSha, '--committed'], twins.dir);
    expect(moved.code, moved.text).toBe(0);

    const copied = makeRepo();
    removeTracked(copied.dir, RED_TEST);
    track(copied.dir, FIRST_COPY, RED_TEST_TEXT);
    track(copied.dir, SECOND_COPY, RED_TEST_TEXT);
    commitStaged(copied.dir, 'one spec becomes two copies');
    const extra = await run([copied.redSha, '--committed'], copied.dir);
    expect(extra.code, extra.text).toBe(1);
    expect(listedPaths(extra)).toHaveLength(1);
    expect([FIRST_COPY, SECOND_COPY]).toContain(listedPaths(extra)[0]);

    const crossed = redRepo({ [FIRST_FROZEN]: SHARED_TEXT, [SECOND_SOURCE]: SHARED_TEXT });
    moveFile(crossed.dir, FIRST_FROZEN, FIRST_FROZEN_MOVED);
    moveFile(crossed.dir, SECOND_SOURCE, SECOND_SOURCE_MOVED);
    commitStaged(crossed.dir, 'two moves of the same bytes');
    const split = await run([crossed.redSha, '--committed'], crossed.dir);
    expect(split.code, split.text).toBe(0);
  });

  it('[FT-34] [regression] a move across the frozen boundary reports only the frozen side', async () => {
    const inward = redRepo({ [FREE_SOURCE]: SHARED_TEXT });
    moveFile(inward.dir, FREE_SOURCE, FREE_SOURCE_INTO_TEST);
    commitStaged(inward.dir, 'move a source file into a test folder');
    const intoTest = await run([inward.redSha, '--committed'], inward.dir);
    expect(intoTest.code, intoTest.text).toBe(1);
    expect(listedPaths(intoTest)).toStrictEqual([FREE_SOURCE_INTO_TEST]);

    const outward = makeRepo();
    moveFile(outward.dir, RED_TEST, TEST_INTO_SOURCE);
    commitStaged(outward.dir, 'move a spec into the source folder');
    const outOfTest = await run([outward.redSha, '--committed'], outward.dir);
    expect(outOfTest.code, outOfTest.text).toBe(1);
    expect(listedPaths(outOfTest)).toStrictEqual([RED_TEST]);
  });

  it('[FT-35] [regression] a move that also makes the spec executable reports both paths', async () => {
    const { dir, redSha } = makeRepo();
    moveFile(dir, RED_TEST, MOVED_TEST);
    git(dir, ['update-index', '--chmod=+x', '--', MOVED_TEST]);
    commitStaged(dir, 'move and chmod the spec');
    expect(git(dir, ['ls-tree', 'HEAD', '--', MOVED_TEST])).toContain('100755 blob');
    const result = await run([redSha, '--committed'], dir);
    expect(result.code, result.text).toBe(1);
    expect(listedPaths(result)).toStrictEqual([MOVED_TEST, RED_TEST]);
  });

  it('[FT-36] a spec with a non-ASCII name and a space moved with the same bytes counts as unchanged', async () => {
    const { dir, redSha } = redRepo({ [ACCENT_TEST]: RED_TEST_TEXT });
    moveFile(dir, ACCENT_TEST, MOVED_ACCENT_TEST);
    commitStaged(dir, 'move the accented spec');
    const result = await run([redSha, '--committed'], dir);
    expect(result.code, result.text).toBe(0);
    expect(result.text).toContain('frozen paths unchanged');
  });

  it('[FT-36] [regression] an edited moved non-ASCII spec and an untracked non-ASCII spec are reported as stored', async () => {
    const { dir, redSha } = redRepo({ [ACCENT_TEST]: RED_TEST_TEXT });
    moveFile(dir, ACCENT_TEST, MOVED_ACCENT_TEST);
    commitStaged(dir, 'move the accented spec');
    write(dir, MOVED_ACCENT_TEST, EDITED_TEXT);
    commitAll(dir, 'edit the moved accented spec');
    const edited = await run([redSha, '--committed'], dir);
    expect(edited.code, edited.text).toBe(1);
    expect(listedPaths(edited)).toContain(MOVED_ACCENT_TEST);
    expect(edited.text).not.toContain('"');
    expect(edited.text).not.toContain('\\303');

    write(dir, UNTRACKED_ACCENT_SPEC, RED_TEST_TEXT);
    const untracked = await run([redSha], dir);
    expect(untracked.code, untracked.text).toBe(1);
    expect(listedPaths(untracked)).toContain(UNTRACKED_ACCENT_SPEC);
  });

  it('[FT-37] [regression] a plain mv that is not staged reports the old path and the new one', async () => {
    const { dir, redSha } = makeRepo();
    mkdirSync(path.dirname(path.join(dir, MOVED_TEST)), { recursive: true });
    renameSync(path.join(dir, RED_TEST), path.join(dir, MOVED_TEST));
    const result = await run([redSha], dir);
    expect(result.code, result.text).toBe(1);
    expect(listedPaths(result)).toStrictEqual([MOVED_TEST, RED_TEST]);
  });

  it('[FT-38] the raw diff reader reads every record by position and refuses a broken one', () => {
    expect(parseRawDiff('')).toStrictEqual(ok([]));
    const output = [RAW_MODIFY, COLON_PATH, RAW_RENAME, RED_TEST, MOVED_TEST, ''].join('\0');
    expect(parseRawDiff(output)).toStrictEqual(
      ok([
        {
          status: 'M',
          sourceMode: '100644',
          targetMode: '100644',
          sourceId: RAW_SOURCE_ID,
          targetId: RAW_TARGET_ID,
          paths: [COLON_PATH],
        },
        {
          status: 'R100',
          sourceMode: '100644',
          targetMode: '100644',
          sourceId: RAW_SOURCE_ID,
          targetId: RAW_SOURCE_ID,
          paths: [RED_TEST, MOVED_TEST],
        },
      ]),
    );
    const broken = [
      `${RAW_MODIFY}\0`,
      `${RAW_RENAME}\0${RED_TEST}\0`,
      `${RAW_SHORT}\0${RED_TEST}\0`,
    ];
    for (const record of broken) {
      const refused = failureOf(record);
      expect(refused?.name, record).toBe(RAW_DIFF_ERROR);
      expect(refused?.message, record).toContain(UNREADABLE_RECORD);
    }
  });
});
