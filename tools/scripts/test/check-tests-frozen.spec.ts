import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { main as gate } from '../check-pr-frozen.ts';
import { isFrozenPath, main, parseRawDiff } from '../check-tests-frozen.ts';

interface Repo {
  readonly dir: string;
  readonly redSha: string;
}

interface Output {
  readonly code: number;
  readonly text: string;
}

/** The frozen patterns of main at 83b2197, the reference that Q49 narrows. */
const MAIN_FROZEN_PATTERNS: readonly RegExp[] = [
  /(^|\/)(test|fixtures|fixture|__snapshots__)\//,
  /\.spec\.ts$/,
  /^tools\/lint-fixtures\//,
];

const LEGACY_FEATURE_FILE = /^ai-plans\/bdd\/.+\.feature\.md$/u;

const frozenAtMain = (file: string): boolean =>
  !LEGACY_FEATURE_FILE.test(file) && MAIN_FROZEN_PATTERNS.some((pattern) => pattern.test(file));

const ISOLATED_GIT: Readonly<Record<string, string>> = {
  GIT_CONFIG_GLOBAL: devNull,
  GIT_CONFIG_NOSYSTEM: '1',
  HOME: devNull,
  XDG_CONFIG_HOME: devNull,
};

const tempDirs: string[] = [];
let logged: string[] = [];

function isolateGit(): void {
  for (const name of Object.keys(process.env).filter((key) => key.startsWith('GIT_'))) {
    rs.stubEnv(name, undefined);
  }
  for (const [name, value] of Object.entries(ISOLATED_GIT)) rs.stubEnv(name, value);
}

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd, encoding: 'utf8' }).trim();
}

function write(dir: string, relative: string, content: string): void {
  const target = path.join(dir, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function makeRepo(): Repo {
  const dir = mkdtempSync(path.join(tmpdir(), 'frozen-'));
  tempDirs.push(dir);
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.email', 't@example.invalid']);
  git(dir, ['config', 'user.name', 't']);
  write(dir, '.gitignore', 'ai-plans/\n');
  write(dir, 'src/a.ts', 'export const a = 1;\n');
  write(dir, 'test/a.spec.ts', 'export const t = 1;\n');
  write(dir, 'tools/lint-fixtures/clean/x.ts', 'export const x = 1;\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'red']);
  return { dir, redSha: git(dir, ['rev-parse', 'HEAD']) };
}

function track(dir: string, relative: string, content: string): void {
  write(dir, relative, content);
  git(dir, ['add', '-f', '--', relative]);
}

function removeTracked(dir: string, relative: string): void {
  git(dir, ['rm', '-q', '-f', '--', relative]);
}

function commitAll(dir: string, message: string): void {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', message]);
}

function commitStaged(dir: string, message: string): void {
  git(dir, ['commit', '-q', '-m', message]);
}

function moveFile(dir: string, from: string, to: string): void {
  mkdirSync(path.dirname(path.join(dir, to)), { recursive: true });
  git(dir, ['mv', '--', from, to]);
}

function redRepo(files: Readonly<Record<string, string>>): Repo {
  const { dir } = makeRepo();
  for (const [relative, content] of Object.entries(files)) write(dir, relative, content);
  commitAll(dir, 'red with more files');
  return { dir, redSha: git(dir, ['rev-parse', 'HEAD']) };
}

function listedPaths(result: Output): readonly string[] {
  return result.text.split('\n').slice(1);
}

async function run(args: readonly string[], cwd: string): Promise<Output> {
  logged = [];
  const code = await main(args, cwd);
  return { code, text: logged.join('\n') };
}

const RED_TEST = 'test/a.spec.ts';
const RED_TEST_TEXT = 'export const t = 1;\n';
const MOVED_TEST = 'pkg/test/a.spec.ts';
const SECOND_TEST = 'test/b.spec.ts';
const MOVED_SECOND_TEST = 'pkg/test/b.spec.ts';
const FIRST_COPY = 'pkg/test/one.spec.ts';
const SECOND_COPY = 'pkg/test/two.spec.ts';
const FIRST_FROZEN = 'test/first.ts';
const FIRST_FROZEN_MOVED = 'pkg/test/second.ts';
const SECOND_SOURCE = 'src/second.ts';
const SECOND_SOURCE_MOVED = 'src/first.ts';
const SHARED_TEXT = 'export const shared = 1;\n';
const FREE_SOURCE = 'src/b.ts';
const FREE_SOURCE_INTO_TEST = 'pkg/test/b.ts';
const TEST_INTO_SOURCE = 'src/moved.ts';
const ACCENT_TEST = 'test/é a.spec.ts';
const MOVED_ACCENT_TEST = 'pkg/test/é a.spec.ts';
const UNTRACKED_ACCENT_SPEC = 'src/ü.spec.ts';
const EDITED_TEXT = 'export const t = 2;\n';
const RAW_SOURCE_ID = 'a'.repeat(40);
const RAW_TARGET_ID = 'b'.repeat(40);
const RAW_MODIFY = `:100644 100644 ${RAW_SOURCE_ID} ${RAW_TARGET_ID} M`;
const RAW_RENAME = `:100644 100644 ${RAW_SOURCE_ID} ${RAW_SOURCE_ID} R100`;
const RAW_SHORT = `:100644 100644 ${RAW_SOURCE_ID} M`;
const COLON_PATH = ':odd.spec.ts';
const UNREADABLE_RECORD = 'unreadable raw diff record';
const FIXTURE_COPY = 'pkg/test/f.json';
const OWN_SPEC_COPY = 'other/test/copy.spec.ts';
const UNRELATED_BASE = 'cannot compare with origin/main';

interface SceneOptions {
  readonly ownSpec?: string;
  readonly autocrlf?: boolean;
  readonly quietMain?: boolean;
}

interface Scene {
  readonly dir: string;
  readonly baseSha: string;
  readonly redSha: string;
  readonly mainSha: string;
}

const OWN_SPEC = 'pkg/test/own.spec.ts';
const OLD_SPEC = 'other/test/old.spec.ts';
const NEW_SPEC = 'other/test/new.spec.ts';
const GONE_SPEC = 'other/test/gone.spec.ts';
const EXTRA_SPEC = 'pkg/test/extra.spec.ts';
const FIXTURE = 'other/fixtures/f.json';
const MODES: readonly (readonly string[])[] = [[], ['--committed']];
const OWN_TEXT = 'export const own = 1;\n';

function baseText(file: string): string {
  return `base ${file}\n`;
}

function mergedScene(options: SceneOptions = {}): Scene {
  const dir = mkdtempSync(path.join(tmpdir(), 'frozen-merge-'));
  tempDirs.push(dir);
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.email', 't@example.invalid']);
  git(dir, ['config', 'user.name', 't']);
  if (options.autocrlf === true) git(dir, ['config', 'core.autocrlf', 'true']);
  for (const file of ['src/a.ts', OLD_SPEC, FIXTURE, GONE_SPEC]) write(dir, file, baseText(file));
  commitAll(dir, 'base');
  const baseSha = git(dir, ['rev-parse', 'HEAD']);
  git(dir, ['switch', '-q', '-c', 'issue-1']);
  write(dir, options.ownSpec ?? OWN_SPEC, OWN_TEXT);
  commitAll(dir, 'red');
  const redSha = git(dir, ['rev-parse', 'HEAD']);
  if (options.quietMain === true) return { dir, baseSha, redSha, mainSha: baseSha };
  git(dir, ['switch', '-q', 'main']);
  write(dir, NEW_SPEC, `main ${NEW_SPEC}\n`);
  for (const file of [OLD_SPEC, FIXTURE]) write(dir, file, `main changed ${file}\n`);
  rmSync(path.join(dir, GONE_SPEC));
  commitAll(dir, 'main work');
  const mainSha = git(dir, ['rev-parse', 'HEAD']);
  git(dir, ['update-ref', 'refs/remotes/origin/main', mainSha]);
  git(dir, ['switch', '-q', 'issue-1']);
  git(dir, ['merge', '-q', '--no-ff', '-m', 'merge main', 'main']);
  return { dir, baseSha, redSha, mainSha };
}

function mergeMainChange(scene: Scene, change: (dir: string) => void): Scene {
  const { dir } = scene;
  git(dir, ['switch', '-q', 'main']);
  change(dir);
  commitAll(dir, 'main change');
  const mainSha = git(dir, ['rev-parse', 'HEAD']);
  git(dir, ['update-ref', 'refs/remotes/origin/main', mainSha]);
  git(dir, ['switch', '-q', 'issue-1']);
  git(dir, ['merge', '-q', '--no-ff', '-m', 'merge main change', 'main']);
  return { ...scene, mainSha };
}

async function expectGateAndBothModes(scene: Scene, expected: Output): Promise<void> {
  expect(await gateRun(scene)).toEqual(expected);
  await expectBothModes(scene, expected);
}

async function gateRun(scene: Scene, baseSha: string = scene.mainSha): Promise<Output> {
  logged = [];
  const environment = { PR_BODY: `RED-SHA: ${scene.redSha}`, PR_DRAFT: 'false', BASE_SHA: baseSha };
  const code = await gate(environment, scene.dir);
  return { code, text: logged.join('\n') };
}

async function localRun(scene: Scene, mode: readonly string[]): Promise<Output> {
  return run([scene.redSha, ...mode], scene.dir);
}

function clean(scene: Scene): Output {
  return { code: 0, text: `frozen paths unchanged since ${scene.redSha.slice(0, 7)}` };
}

function changed(scene: Scene, files: readonly string[]): Output {
  const heading = `frozen paths changed since ${scene.redSha.slice(0, 7)}:`;
  return { code: 1, text: [heading, ...files].join('\n') };
}

async function expectBothModes(scene: Scene, expected: Output): Promise<void> {
  for (const mode of MODES) {
    expect(await localRun(scene, mode), mode.join(' ')).toEqual(expected);
  }
}

async function expectWorkingTreeOnly(scene: Scene, files: readonly string[]): Promise<void> {
  expect(await localRun(scene, [])).toEqual(changed(scene, files));
  const committed = await localRun(scene, ['--committed']);
  expect(committed).toEqual(clean(scene));
  expect(committed).toEqual(await gateRun(scene));
}

beforeEach(() => {
  isolateGit();
  const capture = (...parts: readonly unknown[]): void => {
    logged.push(parts.map(String).join(' '));
  };
  rs.spyOn(console, 'log').mockImplementation(capture);
  rs.spyOn(console, 'error').mockImplementation(capture);
  rs.spyOn(console, 'warn').mockImplementation(capture);
});

afterEach(() => {
  rs.restoreAllMocks();
  rs.unstubAllEnvs();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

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
    expect(listedPaths(staged)).toEqual([MOVED_TEST, RED_TEST]);

    commitStaged(dir, 'move and edit the spec');
    const committed = await run([redSha, '--committed'], dir);
    expect(committed.code, committed.text).toBe(1);
    expect(listedPaths(committed)).toEqual([MOVED_TEST, RED_TEST]);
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
    expect(listedPaths(intoTest)).toEqual([FREE_SOURCE_INTO_TEST]);

    const outward = makeRepo();
    moveFile(outward.dir, RED_TEST, TEST_INTO_SOURCE);
    commitStaged(outward.dir, 'move a spec into the source folder');
    const outOfTest = await run([outward.redSha, '--committed'], outward.dir);
    expect(outOfTest.code, outOfTest.text).toBe(1);
    expect(listedPaths(outOfTest)).toEqual([RED_TEST]);
  });

  it('[FT-35] [regression] a move that also makes the spec executable reports both paths', async () => {
    const { dir, redSha } = makeRepo();
    moveFile(dir, RED_TEST, MOVED_TEST);
    git(dir, ['update-index', '--chmod=+x', '--', MOVED_TEST]);
    commitStaged(dir, 'move and chmod the spec');
    expect(git(dir, ['ls-tree', 'HEAD', '--', MOVED_TEST])).toContain('100755 blob');
    const result = await run([redSha, '--committed'], dir);
    expect(result.code, result.text).toBe(1);
    expect(listedPaths(result)).toEqual([MOVED_TEST, RED_TEST]);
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
    expect(listedPaths(result)).toEqual([MOVED_TEST, RED_TEST]);
  });

  it('[FT-38] the raw diff reader reads every record by position and refuses a broken one', () => {
    expect(parseRawDiff('')).toEqual([]);
    const output = [RAW_MODIFY, COLON_PATH, RAW_RENAME, RED_TEST, MOVED_TEST, ''].join('\0');
    expect(parseRawDiff(output)).toEqual([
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
    ]);
    const broken = [
      `${RAW_MODIFY}\0`,
      `${RAW_RENAME}\0${RED_TEST}\0`,
      `${RAW_SHORT}\0${RED_TEST}\0`,
    ];
    for (const record of broken) {
      expect(() => parseRawDiff(record), record).toThrow(UNREADABLE_RECORD);
    }
  });
});

describe('check-tests-frozen after a merge of main', () => {
  it('[FT-21] a merge of main brings in frozen files and the local check does not report them', async () => {
    const scene = mergedScene();
    expect(await gateRun(scene)).toEqual(clean(scene));
    await expectBothModes(scene, clean(scene));
  });

  it('[FT-22] an edit of the own RED spec after the merge is reported', async () => {
    const scene = mergedScene();
    write(scene.dir, OWN_SPEC, 'export const own = 2;\n');
    commitAll(scene.dir, 'edit own spec');
    expect(await gateRun(scene)).toEqual(changed(scene, [OWN_SPEC]));
    await expectBothModes(scene, changed(scene, [OWN_SPEC]));
  });

  it('[FT-23] a committed edit of a file that main brought in is reported', async () => {
    const scene = mergedScene();
    write(scene.dir, NEW_SPEC, 'export const edited = 1;\n');
    commitAll(scene.dir, 'edit inherited spec');
    expect(await gateRun(scene)).toEqual(changed(scene, [NEW_SPEC]));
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
    expect(await gateRun(scene)).toEqual(changed(scene, [accented]));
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
    expect(await gateRun(scene)).toEqual(clean(scene));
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
