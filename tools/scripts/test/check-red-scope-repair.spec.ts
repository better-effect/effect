import { afterEach, describe, expect, it } from '@rstest/core';
import {
  commit,
  git,
  linesOf,
  makeRepo,
  mergeMain,
  expectEnding,
  removeTempDirs,
} from '@better-effect/tools-test-support/pr-frozen';
import type { Repo } from '@better-effect/tools-test-support/pr-frozen';
import {
  headOf,
  headerLine,
  listedFiles,
  passedLine,
  runRedScope,
  skippedLine,
  untypedLine,
} from './support/red-scope.ts';

const GREEN_FILE = 'docs/green.md';

const SHARED_FILE = 'config/shared.json';

const GREEN_MARKER = 'GREEN commits on the branch';

const UNTYPED_MARKER = 'GREEN commit with no conventional type';

const UNTYPED_TITLE = 'Lowercase the engine names';

const MIGRATION_PAGE = 'docs/migration/effect-to-better-effect.md';

const STUB_SKIPPED_START = 'red-scope: the stub shape is not checked: the branch has GREEN commits';

const PROJECT_FILE = 'packages/tools/check-boundaries/project.json';

const RSLINT_LINE = '      "node tools/scripts/run-rslint.ts",';

const PROJECT_TEXT = [
  '{',
  '  "name": "check-boundaries",',
  '  "commands": [',
  '      "node tools/scripts/other.ts",',
  RSLINT_LINE,
  '      "node tools/scripts/last.ts"',
  '  ]',
  '}',
  '',
].join('\n');

function withoutLines(text: string, dropped: readonly string[]): string {
  return text
    .split('\n')
    .filter((line) => !dropped.includes(line))
    .join('\n');
}

function repairedRepo(greenFiles: Readonly<Record<string, string>>): Repo {
  const repo = makeRepo();
  commit(repo.cwd, 'test(tools): second red', { 'pkg/test/c.spec.ts': 'red c\n' });
  commit(repo.cwd, 'feat(tools): implement', greenFiles);
  return repo;
}

function projectRepo(change: (text: string) => string): Repo {
  const repo = repairedRepo({ [PROJECT_FILE]: PROJECT_TEXT });
  commit(repo.cwd, 'test(tools): drop a command', { [PROJECT_FILE]: change(PROJECT_TEXT) });
  return repo;
}

function redRepo(): Repo {
  const repo = makeRepo();
  commit(repo.cwd, 'test(tools): second red', { 'pkg/test/c.spec.ts': 'red c\n' });
  return repo;
}

function linesWith(output: string, marker: string): readonly string[] {
  return linesOf(output).filter((line) => line.includes(marker));
}

afterEach(removeTempDirs);

describe('check-red-scope after GREEN commits', () => {
  it('[RG-01] a test repair after two GREEN commits passes, and the output counts the GREEN commits (valid)', () => {
    const repo = repairedRepo({ 'package.json': '{}\n', [GREEN_FILE]: 'green\n' });
    commit(repo.cwd, 'fix(tools): second green', { 'docs/more.md': 'more\n' });
    const sha = commit(repo.cwd, 'test(tools): repair', { 'pkg/test/d.spec.ts': 'repair d\n' });
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 0, skippedLine(2));
    expect(result.output).toContain(passedLine(sha));
    expect(listedFiles(result)).toEqual([]);
  });

  it('[RG-02] a repair that changes a file outside RED scope lists it and not the GREEN files (invalid)', () => {
    const repo = repairedRepo({ 'package.json': '{}\n' });
    const sha = commit(repo.cwd, 'test(tools): repair', { 'docs/repair.md': 'repair\n' });
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 1, headerLine(sha));
    expect(result.output).toContain(skippedLine(1));
    expect(listedFiles(result)).toEqual(['docs/repair.md']);
  });

  it('[RG-03] a file that a test commit changed and a later GREEN commit changed again is listed (invalid)', () => {
    const repo = makeRepo();
    commit(repo.cwd, 'test(tools): second red', { 'docs/early.md': 'early\n' });
    commit(repo.cwd, 'feat(tools): implement', {
      'docs/early.md': 'early green\n',
      [GREEN_FILE]: 'green\n',
    });
    const sha = headOf(repo);
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 1, headerLine(sha));
    expect(result.output).toContain(skippedLine(1));
    expect(listedFiles(result)).toEqual(['docs/early.md']);
  });

  it('[RG-04] [regression] a chore commit with no test commit before it is not GREEN, and its file is listed (invalid)', () => {
    const repo = makeRepo();
    const sha = commit(repo.cwd, 'chore(tools): tidy', { 'docs/tidy.md': 'tidy\n' });
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 1, headerLine(sha));
    expect(result.output).not.toContain(GREEN_MARKER);
    expect(listedFiles(result)).toEqual(['docs/tidy.md']);
  });

  it('[RG-05] a merge of main that resolves a conflict in a GREEN file keeps neither that file nor the files of main in the check (exceptional)', () => {
    const repo = makeRepo({ base: { [SHARED_FILE]: 'base\n' } });
    commit(repo.cwd, 'test(tools): second red', { 'pkg/test/c.spec.ts': 'red c\n' });
    commit(repo.cwd, 'feat(tools): implement', { [SHARED_FILE]: 'green\n' });
    mergeMain(repo, { [SHARED_FILE]: 'main\n', 'other/main.txt': 'main\n' }, ['-X', 'ours']);
    const sha = commit(repo.cwd, 'test(tools): repair', { 'pkg/test/d.spec.ts': 'repair d\n' });
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 0, skippedLine(1));
    expect(result.output).toContain(passedLine(sha));
    expect(listedFiles(result)).toEqual([]);
  });

  it('[RG-06] a repair that edits a file a GREEN commit changed lists that file and not the other GREEN files (invalid)', () => {
    const repo = repairedRepo({ 'package.json': '{}\n', [GREEN_FILE]: 'green\n' });
    const sha = commit(repo.cwd, 'test(tools): repair', { 'package.json': '{"edited": true}\n' });
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 1, headerLine(sha));
    expect(result.output).toContain(skippedLine(1));
    expect(listedFiles(result)).toEqual(['package.json']);
  });
});

describe('check-red-scope on a GREEN commit with no conventional type (DL-611)', () => {
  it('[RG-5311-1] an untyped commit after the first test commit counts as GREEN and is named when the gate passes (valid) @DL-611', () => {
    const repo = redRepo();
    const untyped = commit(repo.cwd, UNTYPED_TITLE, { [MIGRATION_PAGE]: 'green\n' });
    const sha = commit(repo.cwd, 'test(tools): repair', { 'pkg/test/d.spec.ts': 'repair d\n' });
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 0, skippedLine(1));
    expect(result.output).toContain(passedLine(sha));
    expect(linesWith(result.output, UNTYPED_MARKER)).toStrictEqual([
      untypedLine(untyped, UNTYPED_TITLE),
    ]);
    expect(listedFiles(result)).toEqual([]);
  });

  it('[RG-5311-2] each title without a listed type and its colon is GREEN and is named in the order of the branch (valid) @DL-611', () => {
    const repo = redRepo();
    const titles = [
      'wip: tidy',
      'feat(tools) tidy',
      'Test the loader',
      'Revert "test(tools): second red"',
    ];
    const expected = titles.map((title, index) =>
      untypedLine(
        commit(repo.cwd, title, { [`docs/untyped-${String(index)}.md`]: `${title}\n` }),
        title,
      ),
    );
    const sha = headOf(repo);
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 0, skippedLine(titles.length));
    expect(linesWith(result.output, UNTYPED_MARKER)).toStrictEqual(expected);
    expect(listedFiles(result)).toEqual([]);
  });

  it('[RG-5311-3] [regression] an untyped commit before the first test commit is not GREEN, and its file is listed (invalid) @DL-611', () => {
    const repo = makeRepo();
    commit(repo.cwd, UNTYPED_TITLE, { 'docs/early.md': 'early\n' });
    const sha = commit(repo.cwd, 'test(tools): second red', { 'pkg/test/c.spec.ts': 'red c\n' });
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 1, headerLine(sha));
    expect(listedFiles(result)).toEqual(['docs/early.md']);
    expect(linesWith(result.output, GREEN_MARKER)).toStrictEqual([]);
    expect(linesWith(result.output, UNTYPED_MARKER)).toStrictEqual([]);
  });

  it('[RG-5311-4] [regression] a merge of main and a test commit after the first test commit are not GREEN (exceptional) @DL-611', () => {
    const repo = redRepo();
    mergeMain(repo, { 'other/main.txt': 'main\n' });
    const sha = commit(repo.cwd, 'test(tools): repair', { 'pkg/test/d.spec.ts': 'repair d\n' });
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 0, passedLine(sha));
    expect(linesWith(result.output, GREEN_MARKER)).toStrictEqual([]);
    expect(linesWith(result.output, UNTYPED_MARKER)).toStrictEqual([]);
  });

  it('[RG-5311-5] a test repair of a file that an untyped commit changed fails, and the output names that commit (invalid) @DL-611', () => {
    const repo = redRepo();
    const untyped = commit(repo.cwd, UNTYPED_TITLE, {
      'package.json': '{}\n',
      [GREEN_FILE]: 'green\n',
    });
    const sha = commit(repo.cwd, 'test(tools): repair', { 'package.json': '{"edited": true}\n' });
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 1, headerLine(sha));
    expect(listedFiles(result)).toEqual(['package.json']);
    expect(linesWith(result.output, UNTYPED_MARKER)).toStrictEqual([
      untypedLine(untyped, UNTYPED_TITLE),
    ]);
  });

  it('[RG-5311-6] of a typed and an untyped GREEN commit both are counted and only the untyped one is named (valid) @DL-611', () => {
    const repo = redRepo();
    commit(repo.cwd, 'feat(tools): implement', { 'docs/typed.md': 'typed\n' });
    const untyped = commit(repo.cwd, UNTYPED_TITLE, { 'docs/untyped.md': 'untyped\n' });
    const result = runRedScope(repo, [untyped]);
    expectEnding(result, 0, skippedLine(2));
    expect(linesWith(result.output, UNTYPED_MARKER)).toStrictEqual([
      untypedLine(untyped, UNTYPED_TITLE),
    ]);
  });

  it('[RG-5311-7] an untyped GREEN commit with logic in a source file turns the stub shape check off (valid) @DL-611', () => {
    const repo = redRepo();
    const sha = commit(repo.cwd, UNTYPED_TITLE, {
      'packages/core/src/untyped.ts': 'export function one(): number {\n  return 1;\n}\n',
    });
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 0, STUB_SKIPPED_START);
    expect(linesWith(result.output, 'red-scope: ')).toStrictEqual([
      `${STUB_SKIPPED_START} before ${sha.slice(0, 8)}.`,
    ]);
  });

  it('[RG-5311-8] a title with a carriage return and an empty title are each named on one escaped line (exceptional) @DL-611', () => {
    const repo = redRepo();
    const title = 'tidy\r::warning::forged';
    const returned = commit(repo.cwd, title, { 'docs/return.md': 'return\n' });
    git(repo.cwd, ['commit', '-q', '--allow-empty', '--allow-empty-message', '-m', '']);
    const empty = headOf(repo);
    const result = runRedScope(repo, [empty]);
    expectEnding(result, 0, skippedLine(2));
    expect(linesWith(result.output, UNTYPED_MARKER)).toStrictEqual([
      untypedLine(returned, title),
      untypedLine(empty, ''),
    ]);
  });
});

describe('check-red-scope on the one owner pass for a project.json (Q321 A)', () => {
  it('[RG-07] a test commit that deletes only the run-rslint line from a GREEN project.json is not listed (valid)', () => {
    const repo = projectRepo((text) => withoutLines(text, [RSLINT_LINE]));
    const sha = headOf(repo);
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 0, skippedLine(1));
    expect(result.output).toContain(passedLine(sha));
    expect(listedFiles(result)).toEqual([]);
  });

  it('[RG-08] [regression] a test commit that deletes another line, deletes two lines or adds a line to that project.json is listed (invalid)', () => {
    const otherLine = '      "node tools/scripts/other.ts",';
    const changes: readonly ((text: string) => string)[] = [
      (text) => withoutLines(text, [otherLine]),
      (text) => withoutLines(text, [RSLINT_LINE, otherLine]),
      (text) => text.replace(RSLINT_LINE, `${RSLINT_LINE}\n      "node tools/scripts/extra.ts",`),
      (text) =>
        withoutLines(text, [RSLINT_LINE]).replace(
          otherLine,
          `${otherLine}\n      "node tools/scripts/extra.ts",`,
        ),
    ];
    for (const change of changes) {
      const repo = projectRepo(change);
      const sha = headOf(repo);
      const result = runRedScope(repo, [sha]);
      expectEnding(result, 1, headerLine(sha));
      expect(listedFiles(result)).toEqual([PROJECT_FILE]);
    }
  });
});
