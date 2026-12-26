import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { err, ok, settleSync } from '@better-effect/core';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { main, toolRunOf } from '../src/staged-checks.ts';
import type { TextRun, ToolRun, Tools } from '../src/staged-checks.ts';
import { isFormattable, isLintTarget, partition, splitNul } from '../src/staged-files.ts';
import {
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';
import type { GitEnvironment } from '@better-effect/tools-test-support/isolated-git';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';

const GIT_TIMEOUT_MS = 240_000;
const EXIT_CLEAN = 0;
const EXIT_FINDINGS = 1;
const EXIT_SETUP = 2;
const TRACED_GIT = 'trace: built-in: git ';
const SELECTIONS: readonly string[] = Object.freeze(
  [
    'diff --name-only -z --no-renames',
    'diff --name-only -z --no-renames --cached --diff-filter=ACMR',
    'diff --name-only -z --no-renames --diff-filter=D',
    'rev-parse -q --verify MERGE_HEAD',
  ].toSorted(),
);
const MESSY = 'export const value = 1;   \n\n\n';
const NEAT = 'export const value = 1;\n';
const SOURCE = 'packages/a/src/a.ts';
const LINT_SCOPE: Readonly<RegExp> = /^packages\/[^/]+\/.+\.ts$/s;
const SETTINGS = { lintScope: LINT_SCOPE, binFolder: 'node_modules/.bin' };
const temporary: string[] = [];

type MissingTool = 'format' | 'formatText' | 'oxlint' | 'eslint';

interface Behaviour {
  readonly oxlint?: number;
  readonly eslint?: number;
  readonly missing?: MissingTool;
}

interface Calls {
  readonly format: string[][];
  readonly formatText: { readonly file: string; readonly text: string }[];
  readonly oxlint: string[][];
  readonly eslint: string[][];
  readonly linted: string[];
}

interface Fixture {
  readonly folder: string;
  readonly root: string;
  readonly environment: GitEnvironment;
}

interface Outcome {
  readonly status: number;
  readonly calls: Calls;
  readonly stderr: string;
}

const capture = useConsoleCapture();

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

function formatted(text: string): string {
  return `${text.replaceAll(/[ \t]+$/gm, '').replace(/\n+$/, '')}\n`;
}

function done(status: number): ToolRun {
  return { kind: 'done', status };
}

function fakeTools(
  root: string,
  behaviour: Behaviour = {},
): { readonly tools: Tools; readonly calls: Calls } {
  const calls: Calls = {
    format: [],
    formatText: [],
    oxlint: [],
    eslint: [],
    linted: [],
  };
  const read = (files: readonly string[]): void => {
    for (const file of files) {
      const target = path.join(root, file);
      if (existsSync(target)) calls.linted.push(readFileSync(target, 'utf8'));
    }
  };
  const absent = { kind: 'missing', detail: 'spawn ENOENT' } as const;
  const tools: Tools = {
    format: async (files) => {
      calls.format.push([...files]);
      for (const file of files) {
        const target = path.join(root, file);
        if (existsSync(target)) writeFileSync(target, formatted(readFileSync(target, 'utf8')));
      }
      return Promise.resolve(behaviour.missing === 'format' ? absent : done(0));
    },
    formatText: async (file, text): Promise<TextRun> => {
      calls.formatText.push({ file, text });
      if (behaviour.missing === 'formatText') return Promise.resolve(absent);
      return Promise.resolve({ kind: 'text', text: formatted(text) });
    },
    oxlint: async (files) => {
      calls.oxlint.push([...files]);
      read(files);
      return Promise.resolve(behaviour.missing === 'oxlint' ? absent : done(behaviour.oxlint ?? 0));
    },
    eslint: async (files) => {
      calls.eslint.push([...files]);
      read(files);
      return Promise.resolve(behaviour.missing === 'eslint' ? absent : done(behaviour.eslint ?? 0));
    },
  };
  return { tools, calls };
}

function repository(): Fixture {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'staged-checks-')));
  temporary.push(folder);
  const root = path.join(folder, 'repository');
  const environment = isolatedGitEnvironment(path.join(folder, 'home'));
  writeTree(folder, { 'home/.keep': '', 'repository/.keep': '' });
  fixtureGit(root, ['init', '--quiet'], environment);
  commitAll(root, { 'README.txt': 'base\n' }, environment);
  return { folder, root, environment };
}

function stage({ root, environment }: Fixture, files: Readonly<Record<string, string>>): void {
  writeTree(root, files);
  fixtureGit(root, ['add', '--', ...Object.keys(files)], environment);
}

function indexText({ root, environment }: Fixture, file: string): string {
  return fixtureGit(root, ['show', `:${file}`], environment);
}

function indexEntries({ root, environment }: Fixture): string {
  return fixtureGit(root, ['ls-files', '--stage', '-z'], environment);
}

function worktreeText({ root }: Fixture, file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

async function hook(
  fixture: Fixture,
  behaviour: Behaviour = {},
  environment: GitEnvironment = fixture.environment,
): Promise<Outcome> {
  const { tools, calls } = fakeTools(fixture.root, behaviour);
  const status = await main([], fixture.root, tools, environment, SETTINGS);
  return { status, calls, stderr: capture.errors.join('\n') };
}

function startMerge(
  fixture: Fixture,
  mainSide: Readonly<Record<string, string>>,
  branchSide: Readonly<Record<string, string>>,
): void {
  const { root, environment } = fixture;
  const home = fixtureGit(root, ['rev-parse', '--abbrev-ref', 'HEAD'], environment).trim();
  fixtureGit(root, ['switch', '--quiet', '--create', 'main-side'], environment);
  commitAll(root, mainSide, environment);
  fixtureGit(root, ['switch', '--quiet', home], environment);
  commitAll(root, branchSide, environment);
  fixtureGit(root, ['merge', '--no-commit', '--no-ff', 'main-side'], environment);
}

function everyTool(calls: Calls): readonly (readonly string[])[] {
  return [
    ...calls.format,
    ...calls.formatText.map((call) => [call.file]),
    ...calls.oxlint,
    ...calls.eslint,
  ];
}

function gitCommands(trace: string): readonly string[] {
  return trace
    .split('\n')
    .filter((line) => line.includes(TRACED_GIT))
    .map((line) => line.slice(line.indexOf(TRACED_GIT) + TRACED_GIT.length))
    .toSorted();
}

function sorted(lists: readonly (readonly string[])[]): readonly string[] {
  return lists.flat().toSorted();
}

describe('[staged-checks] the pre-commit hook on the staged files', () => {
  it(
    '[SC-01] [regression] a fully staged unformatted file is formatted and its formatted text is staged',
    async () => {
      const fixture = repository();
      stage(fixture, { [SOURCE]: MESSY });
      const { status, calls } = await hook(fixture);
      expect(status).toBe(EXIT_CLEAN);
      expect(calls.format).toEqual([[SOURCE]]);
      expect(worktreeText(fixture, SOURCE)).toBe(NEAT);
      expect(indexText(fixture, SOURCE)).toBe(NEAT);
      expect(calls.oxlint).toEqual([[SOURCE]]);
      expect(calls.eslint).toEqual([[SOURCE]]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-02] a staged file the formatter leaves alone stays byte-equal and the hook ends 0',
    async () => {
      const fixture = repository();
      stage(fixture, { [SOURCE]: NEAT });
      const before = indexEntries(fixture);
      const { status } = await hook(fixture);
      expect(status).toBe(EXIT_CLEAN);
      expect(worktreeText(fixture, SOURCE)).toBe(NEAT);
      expect(indexEntries(fixture)).toBe(before);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-03] a partly staged file is not rewritten and its unstaged change stays byte-equal',
    async () => {
      const fixture = repository();
      stage(fixture, { [SOURCE]: NEAT });
      const unstaged = `${NEAT}export const extra = 2;   \n\n\n`;
      writeTree(fixture.root, { [SOURCE]: unstaged });
      const before = indexEntries(fixture);
      const { status, calls } = await hook(fixture);
      expect(status).toBe(EXIT_CLEAN);
      expect(worktreeText(fixture, SOURCE)).toBe(unstaged);
      expect(indexEntries(fixture)).toBe(before);
      expect(sorted(calls.format)).toEqual([]);
      expect(calls.formatText).toEqual([{ file: SOURCE, text: NEAT }]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-04] a partly staged file with unformatted index text blocks the commit and names the file and the fix',
    async () => {
      const fixture = repository();
      stage(fixture, { [SOURCE]: MESSY });
      const unstaged = `${MESSY}export const extra = 2;\n`;
      writeTree(fixture.root, { [SOURCE]: unstaged });
      const before = indexEntries(fixture);
      const { status, calls, stderr: message } = await hook(fixture);
      expect(status).toBe(EXIT_FINDINGS);
      expect(message).toContain(SOURCE);
      expect(message).toContain(`node_modules/.bin/oxfmt ${SOURCE}`);
      expect(worktreeText(fixture, SOURCE)).toBe(unstaged);
      expect(indexEntries(fixture)).toBe(before);
      expect(sorted(calls.format)).toEqual([]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-26] an unformatted staged file is accepted as staged when the working tree holds exactly the formatter output, and the report names the file and the trailer',
    async () => {
      const fixture = repository();
      stage(fixture, { [SOURCE]: MESSY });
      writeTree(fixture.root, { [SOURCE]: NEAT });
      const before = indexEntries(fixture);
      const { status, calls, stderr: message } = await hook(fixture);
      expect(status).toBe(EXIT_CLEAN);
      expect(message).toContain(SOURCE);
      expect(message).toContain('Formatter-only: true');
      expect(indexEntries(fixture)).toBe(before);
      expect(worktreeText(fixture, SOURCE)).toBe(NEAT);
      expect(calls.format).toEqual([]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-27] with the hook before each commit, the edit and the formatter step become two commits',
    async () => {
      const fixture = repository();
      const { root, environment } = fixture;
      stage(fixture, { [SOURCE]: MESSY });
      writeTree(root, { [SOURCE]: NEAT });
      const edit = await hook(fixture);
      expect(edit.status).toBe(EXIT_CLEAN);
      fixtureGit(root, ['commit', '--quiet', '--message', 'edit'], environment);
      fixtureGit(root, ['add', '--', SOURCE], environment);
      const step = await hook(fixture);
      expect(step.status).toBe(EXIT_CLEAN);
      fixtureGit(
        root,
        ['commit', '--quiet', '--message', 'format', '--message', 'Formatter-only: true'],
        environment,
      );
      expect(fixtureGit(root, ['show', `HEAD~1:${SOURCE}`], environment)).toBe(MESSY);
      expect(fixtureGit(root, ['show', `HEAD:${SOURCE}`], environment)).toBe(NEAT);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-28] [regression] an unformatted staged file is blocked when the formatted working tree holds one more edit',
    async () => {
      const fixture = repository();
      stage(fixture, { [SOURCE]: MESSY });
      const unstaged = `${NEAT}export const extra = 2;\n`;
      writeTree(fixture.root, { [SOURCE]: unstaged });
      const before = indexEntries(fixture);
      const { status, stderr: message } = await hook(fixture);
      expect(status).toBe(EXIT_FINDINGS);
      expect(message).toContain(`node_modules/.bin/oxfmt ${SOURCE}`);
      expect(worktreeText(fixture, SOURCE)).toBe(unstaged);
      expect(indexEntries(fixture)).toBe(before);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-29] [regression] a lint finding still blocks a commit whose formatter step waits in the working tree',
    async () => {
      const fixture = repository();
      stage(fixture, { [SOURCE]: MESSY });
      writeTree(fixture.root, { [SOURCE]: NEAT });
      const { status, calls } = await hook(fixture, { eslint: 1 });
      expect(status).toBe(EXIT_FINDINGS);
      expect(calls.eslint).toEqual([[SOURCE]]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-05] [regression] a lint finding in a staged file ends the hook with status 1 and both linters still run',
    async () => {
      for (const behaviour of [{ oxlint: 1 }, { eslint: 1 }]) {
        const fixture = repository();
        stage(fixture, { [SOURCE]: NEAT });
        const { status, calls } = await hook(fixture, behaviour);
        expect(status).toBe(EXIT_FINDINGS);
        expect(calls.oxlint).toEqual([[SOURCE]]);
        expect(calls.eslint).toEqual([[SOURCE]]);
      }
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-06] [regression] files outside the lint scope (violations fixtures, markdown, json) are formatted but never linted',
    async () => {
      const fixture = repository();
      const violation = 'tools/lint-fixtures/violations/bad.ts';
      const notes = 'docs/notes.md';
      const manifest = 'packages/a/package.json';
      stage(fixture, {
        [SOURCE]: NEAT,
        [violation]: NEAT,
        [notes]: '# Notes\n',
        [manifest]: '{}\n',
      });
      const { status, calls } = await hook(fixture);
      expect(status).toBe(EXIT_CLEAN);
      expect(sorted(calls.format)).toEqual([notes, manifest, SOURCE, violation].toSorted());
      expect(calls.oxlint).toEqual([[SOURCE]]);
      expect(calls.eslint).toEqual([[SOURCE]]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-07] [regression] only non-formattable non-lintable files start no tool and no git work beyond the four file selections',
    async () => {
      const fixture = repository();
      stage(fixture, { 'assets/logo.png': 'binary\0bytes', 'assets/notes.txt': 'plain\n' });
      const traceFile = path.join(fixture.folder, 'git-trace.log');
      const { status, calls } = await hook(
        fixture,
        {},
        { ...fixture.environment, GIT_TRACE: traceFile },
      );
      expect(status).toBe(EXIT_CLEAN);
      expect(everyTool(calls)).toEqual([]);
      expect(gitCommands(readFileSync(traceFile, 'utf8'))).toEqual(SELECTIONS);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-19] in a merge a file that only main changed is not linted, so its warnings do not fail the hook',
    async () => {
      const fixture = repository();
      startMerge(fixture, { [SOURCE]: NEAT }, { 'docs/own.txt': 'own\n' });
      const { status, calls } = await hook(fixture, { eslint: 1, oxlint: 1 });
      expect(status).toBe(EXIT_CLEAN);
      expect(calls.oxlint).toEqual([]);
      expect(calls.eslint).toEqual([]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-20] in a merge a file that both sides changed differs from main and is linted, and a warning fails the hook',
    async () => {
      const fixture = repository();
      const top = 'export const first = 1;\n';
      const bottom = 'export const last = 1;\n';
      const between = '\n'.repeat(10);
      commitAll(fixture.root, { [SOURCE]: `${top}${between}${bottom}` }, fixture.environment);
      startMerge(
        fixture,
        { [SOURCE]: `${top}${between}export const last = 2;\n` },
        { [SOURCE]: `export const first = 2;\n${between}${bottom}` },
      );
      const { status, calls } = await hook(fixture, { eslint: 1 });
      expect(status).toBe(EXIT_FINDINGS);
      expect(calls.eslint).toEqual([[SOURCE]]);
      expect(calls.oxlint).toEqual([[SOURCE]]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-21] outside a merge every staged lint target is linted',
    async () => {
      const fixture = repository();
      stage(fixture, { [SOURCE]: NEAT, 'packages/b/src/b.ts': NEAT });
      const { status, calls } = await hook(fixture, { eslint: 1 });
      expect(status).toBe(EXIT_FINDINGS);
      expect(sorted(calls.eslint)).toEqual([SOURCE, 'packages/b/src/b.ts']);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-08] nothing staged ends 0 and starts no tool',
    async () => {
      const fixture = repository();
      const { status, calls } = await hook(fixture);
      expect(status).toBe(EXIT_CLEAN);
      expect(everyTool(calls)).toEqual([]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-09] [regression] a staged file deleted from the working tree is skipped and does not fail the hook',
    async () => {
      const fixture = repository();
      const gone = 'packages/a/src/gone.ts';
      stage(fixture, { [gone]: MESSY, [SOURCE]: MESSY });
      rmSync(path.join(fixture.root, gone));
      const { status, calls } = await hook(fixture);
      expect(status).toBe(EXIT_CLEAN);
      expect(sorted(calls.format)).toEqual([SOURCE]);
      expect(calls.formatText).toEqual([]);
      expect(calls.oxlint).toEqual([[SOURCE]]);
      expect(calls.eslint).toEqual([[SOURCE]]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-10] [regression] names with spaces, quotes, a newline and a leading dash reach the tools as exact separate arguments',
    async () => {
      const fixture = repository();
      const lintable = [
        'packages/a/src/with space.ts',
        `packages/a/src/it's "quoted".ts`,
        'packages/a/src/new\nline.ts',
      ];
      const dashed = '-dash.ts';
      stage(fixture, Object.fromEntries([...lintable, dashed].map((file) => [file, NEAT])));
      const { status, calls } = await hook(fixture);
      expect(status).toBe(EXIT_CLEAN);
      expect(sorted(calls.format)).toEqual([...lintable, dashed].toSorted());
      expect(sorted(calls.oxlint)).toEqual([...lintable].toSorted());
      expect(sorted(calls.eslint)).toEqual([...lintable].toSorted());
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-11] a tool that cannot start ends with status 2 and the message names pnpm install',
    async () => {
      const tools: readonly MissingTool[] = ['format', 'formatText', 'oxlint', 'eslint'];
      for (const missing of tools) {
        capture.errors.splice(0);
        const fixture = repository();
        const partial = 'packages/a/src/partial.ts';
        stage(fixture, { [SOURCE]: NEAT, [partial]: NEAT });
        writeTree(fixture.root, { [partial]: `${NEAT}export const extra = 2;\n` });
        const { status, stderr: message } = await hook(fixture, { missing });
        expect(status, missing).toBe(EXIT_SETUP);
        expect(message, missing).toContain('pnpm install');
      }
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-12] [regression] a partly staged file is still linted from its working tree text',
    async () => {
      const fixture = repository();
      stage(fixture, { [SOURCE]: NEAT });
      const unstaged = `${NEAT}export const extra = 2;\n`;
      writeTree(fixture.root, { [SOURCE]: unstaged });
      const { calls } = await hook(fixture);
      expect(calls.oxlint).toEqual([[SOURCE]]);
      expect(calls.eslint).toEqual([[SOURCE]]);
      expect(calls.linted).toEqual([unstaged, unstaged]);
      expect(indexText(fixture, SOURCE)).toBe(NEAT);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-13] in a linked worktree the staged files of that worktree are selected and .git there is a file',
    async () => {
      const fixture = repository();
      const linked = path.join(fixture.folder, 'linked');
      fixtureGit(
        fixture.root,
        ['worktree', 'add', '--quiet', linked, '-b', 'linked'],
        fixture.environment,
      );
      expect(statSync(path.join(linked, '.git')).isFile()).toBe(true);
      stage(fixture, { 'packages/a/src/main-only.ts': MESSY });
      const inLinked: Fixture = { ...fixture, root: linked };
      stage(inLinked, { [SOURCE]: MESSY });
      const { status, calls } = await hook(inLinked);
      expect(status).toBe(EXIT_CLEAN);
      expect(calls.format).toEqual([[SOURCE]]);
      expect(worktreeText(inLinked, SOURCE)).toBe(NEAT);
      expect(indexText(inLinked, SOURCE)).toBe(NEAT);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[SC-14] with GIT_INDEX_FILE set to an alternate index the files of that index are selected',
    async () => {
      const fixture = repository();
      const alternate: GitEnvironment = {
        ...fixture.environment,
        GIT_INDEX_FILE: path.join(fixture.folder, 'alternate-index'),
      };
      const other = 'packages/a/src/other.ts';
      stage(fixture, { [other]: MESSY });
      const defaultEntries = indexEntries(fixture);
      fixtureGit(fixture.root, ['read-tree', 'HEAD'], alternate);
      writeTree(fixture.root, { [SOURCE]: MESSY });
      fixtureGit(fixture.root, ['add', '--', SOURCE], alternate);
      const { status, calls } = await hook(fixture, {}, alternate);
      expect(status).toBe(EXIT_CLEAN);
      expect(calls.format).toEqual([[SOURCE]]);
      expect(fixtureGit(fixture.root, ['show', `:${SOURCE}`], alternate)).toBe(NEAT);
      expect(indexEntries(fixture)).toBe(defaultEntries);
    },
    GIT_TIMEOUT_MS,
  );
});

describe('[staged-files] selection of the staged files', () => {
  it('[SC-15] splitting a NUL separated list drops the empty tail and keeps newlines in names', () => {
    expect(splitNul('a.ts\0b c.ts\0new\nline.ts\0')).toEqual(['a.ts', 'b c.ts', 'new\nline.ts']);
    expect(splitNul('')).toEqual([]);
    expect(splitNul('only.ts')).toEqual(['only.ts']);
  });

  it('[SC-16] a lint scope accepts the files it matches and rejects the rest', () => {
    const accepted = ['packages/core/src/a.ts', 'packages/core/test/nested/a.spec.ts'];
    const rejected = [
      'packages/core/README.md',
      'packages/core/src/a.js',
      'docs/example.ts',
      'src/a.ts',
    ];
    expect(accepted.filter((file) => !isLintTarget(file, LINT_SCOPE))).toEqual([]);
    expect(rejected.filter((file) => isLintTarget(file, LINT_SCOPE))).toEqual([]);
  });

  it('[SC-17] the partition puts a file that differs from the index into the partly staged set', () => {
    expect(partition(['a.ts', 'b.ts', 'c.ts'], ['b.ts', 'z.ts'])).toEqual({
      whole: ['a.ts', 'c.ts'],
      partial: ['b.ts'],
    });
    expect(partition([], ['z.ts'])).toEqual({ whole: [], partial: [] });
    expect(partition(['a.ts'], [])).toEqual({ whole: ['a.ts'], partial: [] });
  });

  it('[SC-18] the formatter accepts source, data and text extensions and rejects binary and unknown files', () => {
    const accepted = ['a.ts', 'a.mts', 'a.cts', 'a.js', 'a.mjs', 'a.cjs', 'a.jsx', 'a.tsx'].concat([
      'a.json',
      'a.jsonc',
      'a.md',
      'a.yaml',
      'a.yml',
      'a.toml',
    ]);
    const rejected = ['logo.png', 'notes.txt', 'pnpm-lock.lock', 'Makefile', 'archive.tar.gz'];
    expect(accepted.filter((file) => !isFormattable(file))).toEqual([]);
    expect(rejected.filter((file) => isFormattable(file))).toEqual([]);
  });
});

describe('[staged-checks] a tool run keeps a defect and an abort apart from a missing tool', () => {
  it('[ACL-30] a finished run is done and a failure is a missing tool with its message', () => {
    expect(toolRunOf(ok(3))).toEqual({ kind: 'done', status: 3 });
    expect(toolRunOf(err(new ScriptIoError({ message: 'spawn ENOENT' })))).toEqual({
      kind: 'missing',
      detail: 'spawn ENOENT',
    });
  });

  it('[ACL-31] a defect is rethrown as the same object, not reported as a missing tool', () => {
    const defects: readonly unknown[] = [new RangeError('boom'), 'plain text', undefined];
    for (const defect of defects) {
      const settled = settleSync(() => toolRunOf({ kind: 'defect', defect }));
      expect(settled).toEqual({ kind: 'defect', defect });
    }
  });

  it('[ACL-32] an abort reason is rethrown as the same object, not reported as a missing tool', () => {
    const reason = new Error('stopped');
    const settled = settleSync(() => toolRunOf({ kind: 'aborted', reason }));
    expect(settled.kind).toBe('defect');
    expect(settled.kind === 'defect' && settled.defect).toBe(reason);
  });
});
