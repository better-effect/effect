import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { main as gate } from '../check-pr-frozen.ts';
import { isFrozenPath, main } from '../check-tests-frozen.ts';

interface Repo {
  readonly dir: string;
  readonly redSha: string;
}

interface Output {
  readonly code: number;
  readonly text: string;
}

const MAIN_FROZEN_PATTERNS: readonly RegExp[] = [
  /(^|\/)(test|fixtures|fixture|__snapshots__)\//,
  /\.spec\.ts$/,
  /\.feature\.md$/,
  /^tools\/lint-fixtures\//,
];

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

function commitAll(dir: string, message: string): void {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', message]);
}

async function run(args: readonly string[], cwd: string): Promise<Output> {
  logged = [];
  const code = await main(args, cwd);
  return { code, text: logged.join('\n') };
}

interface SceneOptions {
  readonly manifest?: boolean;
  readonly localFeature?: boolean;
  readonly ownSpec?: string;
  readonly autocrlf?: boolean;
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
const EXTRA_SPEC = 'pkg/test/extra.spec.ts';
const FIXTURE = 'other/fixtures/f.json';
const CHANGED_FEATURE = 'ai-plans/bdd/x/changed.feature.md';
const ADDED_FEATURE = 'ai-plans/bdd/x/added.feature.md';
const GONE_FEATURE = 'ai-plans/bdd/x/gone.feature.md';
const LOCAL_FEATURE = 'ai-plans/bdd/local/l.feature.md';
const BASE_IGNORE = 'ai-plans/.frozen/\nai-plans/bdd/local/\n';
const MODES: readonly (readonly string[])[] = [[], ['--committed']];

async function mergedScene(options: SceneOptions = {}): Promise<Scene> {
  const dir = mkdtempSync(path.join(tmpdir(), 'frozen-merge-'));
  tempDirs.push(dir);
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.email', 't@example.invalid']);
  git(dir, ['config', 'user.name', 't']);
  if (options.autocrlf === true) git(dir, ['config', 'core.autocrlf', 'true']);
  write(dir, '.gitignore', BASE_IGNORE);
  for (const file of ['src/a.ts', OLD_SPEC, FIXTURE, CHANGED_FEATURE, GONE_FEATURE]) {
    write(dir, file, `base ${file}\n`);
  }
  commitAll(dir, 'base');
  const baseSha = git(dir, ['rev-parse', 'HEAD']);
  git(dir, ['switch', '-q', '-c', 'issue-1']);
  write(dir, options.ownSpec ?? OWN_SPEC, 'export const own = 1;\n');
  commitAll(dir, 'red');
  const redSha = git(dir, ['rev-parse', 'HEAD']);
  if (options.localFeature === true) write(dir, LOCAL_FEATURE, 'Feature: local\n');
  if (options.manifest === true) {
    const recorded = await run([redSha, '--record'], dir);
    expect(recorded.code, recorded.text).toBe(0);
  }
  git(dir, ['switch', '-q', 'main']);
  for (const file of [NEW_SPEC, ADDED_FEATURE]) write(dir, file, `main ${file}\n`);
  for (const file of [OLD_SPEC, FIXTURE, CHANGED_FEATURE])
    write(dir, file, `main changed ${file}\n`);
  rmSync(path.join(dir, GONE_FEATURE));
  write(dir, '.gitignore', `${BASE_IGNORE}${GONE_FEATURE}\n`);
  commitAll(dir, 'main work');
  const mainSha = git(dir, ['rev-parse', 'HEAD']);
  git(dir, ['update-ref', 'refs/remotes/origin/main', mainSha]);
  git(dir, ['switch', '-q', 'issue-1']);
  git(dir, ['merge', '-q', '--no-ff', '-m', 'merge main', 'main']);
  return { dir, baseSha, redSha, mainSha };
}

function plain(output: Output): Output {
  const kept = output.text.split('\n').filter((line) => !line.startsWith('warning:'));
  return { code: output.code, text: kept.join('\n') };
}

async function gateRun(scene: Scene, baseSha: string = scene.mainSha): Promise<Output> {
  logged = [];
  const environment = { PR_BODY: `RED-SHA: ${scene.redSha}`, PR_DRAFT: 'false', BASE_SHA: baseSha };
  const code = await gate(environment, scene.dir);
  return { code, text: logged.join('\n') };
}

async function localRun(scene: Scene, mode: readonly string[]): Promise<Output> {
  return plain(await run([scene.redSha, ...mode], scene.dir));
}

function heading(scene: Scene, files: readonly string[]): string {
  return [`frozen paths changed since ${scene.redSha.slice(0, 7)}:`, ...files].join('\n');
}

function clean(scene: Scene): string {
  return `frozen paths unchanged since ${scene.redSha.slice(0, 7)}`;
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

  it('[FT-07] ignored feature files are checked through a recorded manifest', async () => {
    const { dir, redSha } = makeRepo();
    const feature = 'ai-plans/bdd/core/op.feature.md';
    write(dir, feature, 'Feature: op\n');
    const recorded = await run([redSha, '--record'], dir);
    expect(recorded.code).toBe(0);
    write(dir, feature, 'Feature: op changed\n');
    const result = await run([redSha], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain(feature);
  });

  it('[FT-08] unchanged feature files pass the manifest check', async () => {
    const { dir, redSha } = makeRepo();
    write(dir, 'ai-plans/bdd/core/op.feature.md', 'Feature: op\n');
    await run([redSha, '--record'], dir);
    const result = await run([redSha], dir);
    expect(result.code).toBe(0);
  });

  it('[FT-09] missing manifest is a warning, not a failure', async () => {
    const { dir, redSha } = makeRepo();
    const result = await run([redSha], dir);
    expect(result.code).toBe(0);
    expect(result.text).toContain('no BDD manifest');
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
      'a.feature.md',
      'tools/lint-fixtures/clean/a.ts',
    ];
    const free = ['packages/core/src/op.ts', 'packages/core/src/testing.ts', 'tools/scripts/x.ts'];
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
      'ai-plans/bdd/test/fake-clock.feature.md',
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
    const changed = tracked.filter(
      (file) => isFrozenPath(file) !== MAIN_FROZEN_PATTERNS.some((pattern) => pattern.test(file)),
    );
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
});

describe('check-tests-frozen after a merge of main', () => {
  it('[FT-18] a merge of main brings in frozen files and the local check does not report them', async () => {
    const scene = await mergedScene();
    expect(await gateRun(scene)).toEqual({ code: 0, text: clean(scene) });
    for (const mode of MODES) {
      expect(await localRun(scene, mode), mode.join(' ')).toEqual({ code: 0, text: clean(scene) });
    }
  });

  it('[FT-19] an edit of the own RED spec after the merge is reported', async () => {
    const scene = await mergedScene();
    write(scene.dir, OWN_SPEC, 'export const own = 2;\n');
    commitAll(scene.dir, 'edit own spec');
    const expected = { code: 1, text: heading(scene, [OWN_SPEC]) };
    expect(await gateRun(scene)).toEqual(expected);
    for (const mode of MODES) {
      expect(await localRun(scene, mode), mode.join(' ')).toEqual(expected);
    }
  });

  it('[FT-20] a committed edit of a file that main brought in is reported', async () => {
    const scene = await mergedScene();
    write(scene.dir, NEW_SPEC, 'export const edited = 1;\n');
    commitAll(scene.dir, 'edit inherited spec');
    const expected = { code: 1, text: heading(scene, [NEW_SPEC]) };
    expect(await gateRun(scene)).toEqual(expected);
    for (const mode of MODES) {
      expect(await localRun(scene, mode), mode.join(' ')).toEqual(expected);
    }
  });

  it('[FT-21] an uncommitted edit of an inherited file and an untracked spec count in the working tree only', async () => {
    const scene = await mergedScene();
    write(scene.dir, NEW_SPEC, 'export const edited = 1;\n');
    write(scene.dir, EXTRA_SPEC, 'export const extra = 1;\n');
    expect(await localRun(scene, [])).toEqual({
      code: 1,
      text: heading(scene, [NEW_SPEC, EXTRA_SPEC]),
    });
    const committed = await localRun(scene, ['--committed']);
    expect(committed).toEqual({ code: 0, text: clean(scene) });
    expect(committed).toEqual(await gateRun(scene));
  });

  it('[FT-22] feature files are judged by what the disk holds against what main brought in', async () => {
    const options: SceneOptions = { manifest: true, localFeature: true };
    const steps: readonly (readonly [string, (dir: string) => void, readonly string[]])[] = [
      ['no edit', () => undefined, []],
      [
        'an inherited feature file edited',
        (dir) => {
          write(dir, CHANGED_FEATURE, 'Feature: edited\n');
        },
        [CHANGED_FEATURE],
      ],
      [
        'the git-ignored feature file edited',
        (dir) => {
          write(dir, LOCAL_FEATURE, 'Feature: local edited\n');
        },
        [LOCAL_FEATURE],
      ],
      [
        'a changed copy of the deleted feature file',
        (dir) => {
          write(dir, GONE_FEATURE, 'Feature: back again\n');
        },
        [GONE_FEATURE],
      ],
    ];
    for (const [label, change, files] of steps) {
      const scene = await mergedScene(options);
      change(scene.dir);
      const expected =
        files.length === 0
          ? { code: 0, text: clean(scene) }
          : { code: 1, text: heading(scene, files) };
      for (const mode of MODES) {
        expect(await localRun(scene, mode), `${label} ${mode.join(' ')}`).toEqual(expected);
      }
    }
  });

  it('[FT-23] [regression] without origin/main nothing is exempt', async () => {
    const scene = await mergedScene();
    git(scene.dir, ['update-ref', '-d', 'refs/remotes/origin/main']);
    const result = await localRun(scene, ['--committed']);
    expect(result.code).toBe(1);
    for (const file of [NEW_SPEC, OLD_SPEC, FIXTURE]) expect(result.text).toContain(file);
  });

  it('[FT-24] [regression] a sha from the history of origin/main exempts nothing', async () => {
    const scene = await mergedScene();
    const result = plain(await run([scene.baseSha, '--committed'], scene.dir));
    expect(result.code).toBe(1);
    for (const file of [OWN_SPEC, NEW_SPEC]) expect(result.text).toContain(file);
  });

  it('[FT-25] a non-ASCII spec name is reported as it is written', async () => {
    const accented = 'pkg/test/é.spec.ts';
    const scene = await mergedScene({ ownSpec: accented });
    write(scene.dir, accented, 'export const own = 2;\n');
    commitAll(scene.dir, 'edit accented spec');
    const expected = { code: 1, text: heading(scene, [accented]) };
    expect(await gateRun(scene)).toEqual(expected);
    for (const mode of MODES) {
      expect(await localRun(scene, mode), mode.join(' ')).toEqual(expected);
    }
  });

  it('[FT-26] an origin/main with no shared history cannot be compared', async () => {
    const scene = await mergedScene();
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

  it('[FT-27] a checkout that converts line endings still matches what main brought in', async () => {
    const scene = await mergedScene({ manifest: true, autocrlf: true });
    expect(readFileSync(path.join(scene.dir, CHANGED_FEATURE), 'utf8')).toContain('\r\n');
    expect(await gateRun(scene)).toEqual({ code: 0, text: clean(scene) });
    for (const mode of MODES) {
      expect(await localRun(scene, mode), mode.join(' ')).toEqual({
        code: 0,
        text: clean(scene),
      });
    }
    write(scene.dir, CHANGED_FEATURE, 'Feature: edited\r\n');
    for (const mode of MODES) {
      expect(await localRun(scene, mode), mode.join(' ')).toEqual({
        code: 1,
        text: heading(scene, [CHANGED_FEATURE]),
      });
    }
  });

  it('[FT-28] a symlink to identical bytes is not the file main brought in', async () => {
    const scene = await mergedScene({ manifest: true });
    const outside = mkdtempSync(path.join(tmpdir(), 'frozen-target-'));
    tempDirs.push(outside);
    const inherited = path.join(scene.dir, CHANGED_FEATURE);
    const target = path.join(outside, 'copy.md');
    writeFileSync(target, readFileSync(inherited));
    rmSync(inherited);
    symlinkSync(target, inherited);
    for (const mode of MODES) {
      expect(await localRun(scene, mode), mode.join(' ')).toEqual({
        code: 1,
        text: heading(scene, [CHANGED_FEATURE]),
      });
    }
  });
});
