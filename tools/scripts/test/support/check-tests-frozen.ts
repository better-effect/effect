import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect } from '@rstest/core';
import { main as gate } from '../../check-pr-frozen.ts';
import { main } from '../../check-tests-frozen.ts';
import { parseRawDiff } from '../../frozen-diff.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console-capture';
import { useIsolatedGit } from '@better-effect/tools-test-support/git-environment';

export interface Repo {
  readonly dir: string;
  readonly redSha: string;
}

export interface Output {
  readonly code: number;
  readonly text: string;
}

const MAIN_FROZEN_PATTERNS: readonly RegExp[] = [
  /(^|\/)(test|fixtures|fixture|__snapshots__)\//,
  /\.spec\.ts$/,
  /^tools\/lint-fixtures\//,
];

const LEGACY_FEATURE_FILE = /^ai-plans\/bdd\/.+\.feature\.md$/u;

export const frozenAtMain = (file: string): boolean =>
  !LEGACY_FEATURE_FILE.test(file) && MAIN_FROZEN_PATTERNS.some((pattern) => pattern.test(file));

export function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd, encoding: 'utf8' }).trim();
}

export function write(dir: string, relative: string, content: string): void {
  const target = path.join(dir, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

export function track(dir: string, relative: string, content: string): void {
  write(dir, relative, content);
  git(dir, ['add', '-f', '--', relative]);
}

export function removeTracked(dir: string, relative: string): void {
  git(dir, ['rm', '-q', '-f', '--', relative]);
}

export function commitAll(dir: string, message: string): void {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', message]);
}

export function commitStaged(dir: string, message: string): void {
  git(dir, ['commit', '-q', '-m', message]);
}

export function moveFile(dir: string, from: string, to: string): void {
  mkdirSync(path.dirname(path.join(dir, to)), { recursive: true });
  git(dir, ['mv', '--', from, to]);
}

export function failureOf(
  output: string,
): { readonly name: string; readonly message: string } | undefined {
  const parsed = parseRawDiff(output);
  return parsed.kind === 'failure'
    ? { name: parsed.error.name, message: parsed.error.message }
    : undefined;
}

export function listedPaths(result: Output): readonly string[] {
  return result.text.split('\n').slice(1);
}

export const RED_TEST = 'test/a.spec.ts';
export const RED_TEST_TEXT = 'export const t = 1;\n';
export const MOVED_TEST = 'pkg/test/a.spec.ts';
export const SECOND_TEST = 'test/b.spec.ts';
export const MOVED_SECOND_TEST = 'pkg/test/b.spec.ts';
export const FIRST_COPY = 'pkg/test/one.spec.ts';
export const SECOND_COPY = 'pkg/test/two.spec.ts';
export const FIRST_FROZEN = 'test/first.ts';
export const FIRST_FROZEN_MOVED = 'pkg/test/second.ts';
export const SECOND_SOURCE = 'src/second.ts';
export const SECOND_SOURCE_MOVED = 'src/first.ts';
export const SHARED_TEXT = 'export const shared = 1;\n';
export const FREE_SOURCE = 'src/b.ts';
export const FREE_SOURCE_INTO_TEST = 'pkg/test/b.ts';
export const TEST_INTO_SOURCE = 'src/moved.ts';
export const ACCENT_TEST = 'test/é a.spec.ts';
export const MOVED_ACCENT_TEST = 'pkg/test/é a.spec.ts';
export const UNTRACKED_ACCENT_SPEC = 'src/ü.spec.ts';
export const EDITED_TEXT = 'export const t = 2;\n';
export const RAW_SOURCE_ID = 'a'.repeat(40);
export const RAW_TARGET_ID = 'b'.repeat(40);
export const RAW_MODIFY = `:100644 100644 ${RAW_SOURCE_ID} ${RAW_TARGET_ID} M`;
export const RAW_RENAME = `:100644 100644 ${RAW_SOURCE_ID} ${RAW_SOURCE_ID} R100`;
export const RAW_SHORT = `:100644 100644 ${RAW_SOURCE_ID} M`;
export const COLON_PATH = ':odd.spec.ts';
export const UNREADABLE_RECORD = 'unreadable raw diff record';
export const FIXTURE_COPY = 'pkg/test/f.json';
export const OWN_SPEC_COPY = 'other/test/copy.spec.ts';
export const UNRELATED_BASE = 'cannot compare with origin/main';
export const RAW_DIFF_ERROR = 'RawDiffError';

export interface SceneOptions {
  readonly ownSpec?: string;
  readonly autocrlf?: boolean;
  readonly quietMain?: boolean;
}

export interface Scene {
  readonly dir: string;
  readonly baseSha: string;
  readonly redSha: string;
  readonly mainSha: string;
}

export const OWN_SPEC = 'pkg/test/own.spec.ts';
export const OLD_SPEC = 'other/test/old.spec.ts';
export const NEW_SPEC = 'other/test/new.spec.ts';
export const GONE_SPEC = 'other/test/gone.spec.ts';
export const EXTRA_SPEC = 'pkg/test/extra.spec.ts';
export const FIXTURE = 'other/fixtures/f.json';
export const MODES: readonly (readonly string[])[] = [[], ['--committed']];
export const OWN_TEXT = 'export const own = 1;\n';

export function baseText(file: string): string {
  return `base ${file}\n`;
}

export function mergeMainChange(scene: Scene, change: (dir: string) => void): Scene {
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

export function clean(scene: Scene): Output {
  return { code: 0, text: `frozen paths unchanged since ${scene.redSha.slice(0, 7)}` };
}

export function changed(scene: Scene, files: readonly string[]): Output {
  const heading = `frozen paths changed since ${scene.redSha.slice(0, 7)}:`;
  return { code: 1, text: [heading, ...files].join('\n') };
}

export interface FrozenHarness {
  readonly tempDirs: string[];
  readonly makeRepo: () => Repo;
  readonly redRepo: (files: Readonly<Record<string, string>>) => Repo;
  readonly run: (args: readonly string[], cwd: string) => Promise<Output>;
  readonly mergedScene: (options?: SceneOptions) => Scene;
  readonly expectGateAndBothModes: (scene: Scene, expected: Output) => Promise<void>;
  readonly gateRun: (scene: Scene, baseSha?: string) => Promise<Output>;
  readonly localRun: (scene: Scene, mode: readonly string[]) => Promise<Output>;
  readonly expectBothModes: (scene: Scene, expected: Output) => Promise<void>;
  readonly expectWorkingTreeOnly: (scene: Scene, files: readonly string[]) => Promise<void>;
}

export function useFrozenHarness(): FrozenHarness {
  const tempDirs: string[] = [];
  const capture = useConsoleCapture();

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

  function redRepo(files: Readonly<Record<string, string>>): Repo {
    const { dir } = makeRepo();
    for (const [relative, content] of Object.entries(files)) write(dir, relative, content);
    commitAll(dir, 'red with more files');
    return { dir, redSha: git(dir, ['rev-parse', 'HEAD']) };
  }

  async function run(args: readonly string[], cwd: string): Promise<Output> {
    capture.lines.splice(0);
    const code = await main(args, cwd);
    return { code, text: capture.lines.join('\n') };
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

  async function expectGateAndBothModes(scene: Scene, expected: Output): Promise<void> {
    expect(await gateRun(scene)).toStrictEqual(expected);
    await expectBothModes(scene, expected);
  }

  async function gateRun(scene: Scene, baseSha: string = scene.mainSha): Promise<Output> {
    capture.lines.splice(0);
    const environment = {
      PR_BODY: `RED-SHA: ${scene.redSha}`,
      PR_DRAFT: 'false',
      BASE_SHA: baseSha,
    };
    const code = await gate(environment, scene.dir);
    return { code, text: capture.lines.join('\n') };
  }

  async function localRun(scene: Scene, mode: readonly string[]): Promise<Output> {
    return run([scene.redSha, ...mode], scene.dir);
  }

  async function expectBothModes(scene: Scene, expected: Output): Promise<void> {
    for (const mode of MODES) {
      expect(await localRun(scene, mode), mode.join(' ')).toStrictEqual(expected);
    }
  }

  async function expectWorkingTreeOnly(scene: Scene, files: readonly string[]): Promise<void> {
    expect(await localRun(scene, [])).toStrictEqual(changed(scene, files));
    const committed = await localRun(scene, ['--committed']);
    expect(committed).toStrictEqual(clean(scene));
    expect(committed).toStrictEqual(await gateRun(scene));
  }

  useIsolatedGit();

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  return {
    tempDirs,
    makeRepo,
    redRepo,
    run,
    mergedScene,
    expectGateAndBothModes,
    gateRun,
    localRun,
    expectBothModes,
    expectWorkingTreeOnly,
  };
}
