import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { isRedScopePath } from '../src/check-red-scope.ts';
import {
  RED_SPEC,
  SECOND_RED_SPEC,
  PLAIN_BODY,
  removeTempDirs,
  git,
  commit,
  makeRepo,
  remove,
  expectEnding,
} from '@better-effect/tools-test-support/pr-frozen';
import type { ProcessResult, Repo } from '@better-effect/tools-test-support/pr-frozen';
import {
  GENERATED_ATTRIBUTES,
  GENERATED_FILE,
  HINT_LINE,
  NOT_CHECKED,
  UNKNOWN_SHA,
  USAGE_LINE,
  headOf,
  headerLine,
  listedFiles,
  passedLine,
  repoSettings,
  runEntry,
  runRedScope,
} from './support/red-scope.ts';

const STUB_TEXT = 'export const stub = 1;\n';

const COMPLETE_CONFIG = {
  frozenPatterns: ['\\.spec\\.ts$', '(^|/)test/'],
  neverFrozen: '^plans/',
  sourceFiles: '^src/.+\\.ts$',
  toolScripts: '^scripts/[^/]+\\.ts$',
  runnerConfig: 'config/runner.json',
  ownerPassLine: 'scripts/pass.ts',
  stubGuide: 'docs/stubs.md',
  hint: 'A hint.',
};

const BROKEN_PATTERN = '(';

function configFile(repo: Repo): string {
  return path.join(repo.cwd, 'red-scope.json');
}

function runWithConfig(repo: Repo, config: Readonly<object>): ProcessResult {
  writeFileSync(configFile(repo), JSON.stringify(config));
  return runEntry(repo, ['--config', configFile(repo)], { PR_BODY: PLAIN_BODY });
}

function withoutField(field: string): Readonly<object> {
  return Object.fromEntries(Object.entries(COMPLETE_CONFIG).filter(([name]) => name !== field));
}

function refused(line: string): ProcessResult {
  return { status: 2, stdout: '', output: `${line}\n` };
}

function badConfig(file: string): ProcessResult {
  return refused(`check-red-scope: the config ${file} is missing or has a wrong field`);
}

afterEach(removeTempDirs);

describe('check-red-scope on the files of the RED commits', () => {
  it('[RS-01] a RED commit with specs, a src stub, a tools script stub and a changeset passes (valid)', () => {
    const repo = makeRepo({
      red: {
        'packages/core/src/new.ts': STUB_TEXT,
        'tools/scripts/new-check.ts': STUB_TEXT,
        '.changeset/brave-owls.md': '---\n"@better-effect/core": patch\n---\n\nNew.\n',
      },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 0, passedLine(repo.redSha));
    expect(listedFiles(result)).toEqual([]);
  });

  it('[RS-02] a file under a pattern with linguist-generated, generator and gate on the base is not listed (valid)', () => {
    const repo = makeRepo({
      base: { '.gitattributes': GENERATED_ATTRIBUTES },
      red: { [GENERATED_FILE]: '{}\n' },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 0, passedLine(repo.redSha));
    expect(result.output).not.toContain(GENERATED_FILE);
  });

  it('[RS-03] a hand-edited package.json in the RED commit exits 1 and names it (invalid)', () => {
    const repo = makeRepo({ red: { 'packages/core/package.json': '{}\n' } });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual(['packages/core/package.json']);
  });

  it('[RS-04] out-of-scope files are listed sorted and in-scope files are not (invalid)', () => {
    const repo = makeRepo({
      red: {
        'docs/process.md': 'text\n',
        'package.json': '{}\n',
        'apps/web/main.ts': STUB_TEXT,
        'packages/core/src/ok.ts': STUB_TEXT,
        'tools/scripts/ok.ts': STUB_TEXT,
      },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual(['apps/web/main.ts', 'docs/process.md', 'package.json']);
  });

  it('[RS-05] a generated pattern with no gate attribute gives no exemption (invalid)', () => {
    const repo = makeRepo({
      base: { '.gitattributes': 'gen/** linguist-generated=true generator=tool:nx\n' },
      red: { [GENERATED_FILE]: '{}\n' },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual([GENERATED_FILE]);
  });

  it('[RS-06] a generated pattern with no generator attribute gives no exemption (invalid)', () => {
    const repo = makeRepo({
      base: { '.gitattributes': 'gen/** linguist-generated=true gate=ci:sync:check\n' },
      red: { [GENERATED_FILE]: '{}\n' },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual([GENERATED_FILE]);
  });

  it('[RS-07] a RED commit that adds the generated pattern and the file together is not exempt, and .gitattributes is listed (invalid)', () => {
    const repo = makeRepo({
      red: { '.gitattributes': GENERATED_ATTRIBUTES, [GENERATED_FILE]: '{}\n' },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual(['.gitattributes', GENERATED_FILE]);
  });

  it('[RS-08] a generated pattern does not exempt a path it does not cover (invalid)', () => {
    const repo = makeRepo({
      base: { '.gitattributes': GENERATED_ATTRIBUTES },
      red: { [GENERATED_FILE]: '{}\n', 'other/out.json': '{}\n' },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual(['other/out.json']);
  });

  it('[RS-09] a deleted file outside RED scope is listed (exceptional)', () => {
    const repo = makeRepo({ base: { 'docs/old.md': 'old\n' } });
    const sha = remove(repo.cwd, 'drop a doc', ['docs/old.md']);
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 1, headerLine(sha));
    expect(listedFiles(result)).toEqual(['docs/old.md']);
  });

  it('[RS-10] a second RED commit is checked together with the first (exceptional)', () => {
    const repo = makeRepo({ red: { 'docs/a.md': 'a\n' } });
    const sha = commit(repo.cwd, 'second red', {
      'docs/b.md': 'b\n',
      'packages/core/src/ok.ts': STUB_TEXT,
    });
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 1, headerLine(sha));
    expect(listedFiles(result)).toEqual(['docs/a.md', 'docs/b.md']);
  });

  it('[RS-11] a RED-SHA that is already in the base history gives an empty diff and passes (exceptional)', () => {
    const repo = makeRepo();
    const result = runRedScope(repo, [repo.baseSha]);
    expectEnding(result, 0, passedLine(repo.baseSha));
    expect(listedFiles(result)).toEqual([]);
  });
});

describe('check-red-scope on its input', () => {
  it('[RS-12] no RED-SHA line in PR_BODY exits 0 and says the scope is not checked (valid)', () => {
    const repo = makeRepo({ red: { 'package.json': '{}\n' } });
    const result = runRedScope(repo, [], { PR_BODY: PLAIN_BODY });
    expectEnding(result, 0, NOT_CHECKED);
    expect(listedFiles(result)).toEqual([]);
  });

  it('[RS-19] a RED-SHA line in PR_BODY is read when no argument is given (valid, invalid)', () => {
    const repo = makeRepo({ red: { 'package.json': '{}\n' } });
    const result = runRedScope(repo, [], {
      PR_BODY: `${PLAIN_BODY}\n\nRED-SHA: ${repo.redSha}\n`,
    });
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual(['package.json']);
  });

  it('[RS-13] two different RED-SHA lines exit 2 and name both (invalid)', () => {
    const repo = makeRepo();
    const body = `${PLAIN_BODY}\n\nRED-SHA: ${repo.redSha}\nRED-SHA: ${repo.baseSha}\n`;
    const result = runRedScope(repo, [], { PR_BODY: body });
    expect(result.status).toBe(2);
    expect(result.output).toContain(repo.redSha);
    expect(result.output).toContain(repo.baseSha);
  });

  it('[RS-14] an unknown commit exits 2 and names it (exceptional)', () => {
    const repo = makeRepo();
    expectEnding(runRedScope(repo, [UNKNOWN_SHA]), 2, UNKNOWN_SHA);
  });

  it('[RS-15] a second argument exits 2 with the usage line (invalid)', () => {
    const repo = makeRepo();
    expectEnding(runRedScope(repo, [repo.redSha, repo.baseSha]), 2, USAGE_LINE);
  });

  it('[RS-16] the check leaves the working tree and the index unchanged (exceptional)', () => {
    const repo = makeRepo({ red: { 'package.json': '{}\n' } });
    const head = headOf(repo);
    const before = git(repo.cwd, ['status', '--porcelain=v1', '--ignored']);
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(git(repo.cwd, ['status', '--porcelain=v1', '--ignored'])).toBe(before);
    expect(git(repo.cwd, ['diff', '--cached', '--name-only'])).toBe('');
    expect(headOf(repo)).toBe(head);
  });
});

describe('check-red-scope on its config file', () => {
  it('[RS-24] a run without --config, with or without a commit, prints only the usage line on stderr and exits 2 (invalid)', () => {
    const repo = makeRepo();
    expect(runEntry(repo, [], { PR_BODY: PLAIN_BODY })).toStrictEqual(refused(USAGE_LINE));
    expect(runEntry(repo, [repo.redSha])).toStrictEqual(refused(USAGE_LINE));
  });

  it('[RS-25] a config without its fields, without one of them, or with an empty frozenPatterns list exits 2 and names the file, and the complete config does not (invalid, valid)', () => {
    const repo = makeRepo();
    const bad = badConfig(configFile(repo));
    expectEnding(runWithConfig(repo, COMPLETE_CONFIG), 0, NOT_CHECKED);
    expect(runWithConfig(repo, {})).toStrictEqual(bad);
    for (const field of Object.keys(COMPLETE_CONFIG)) {
      expect(runWithConfig(repo, withoutField(field)), field).toStrictEqual(bad);
    }
    expect(runWithConfig(repo, { ...COMPLETE_CONFIG, frozenPatterns: [] })).toStrictEqual(bad);
  });

  it('[RS-26] a config with a pattern that does not compile, in the list or in a single field, exits 2 and names the file (invalid)', () => {
    const repo = makeRepo();
    const broken = [
      { frozenPatterns: [...COMPLETE_CONFIG.frozenPatterns, BROKEN_PATTERN] },
      { neverFrozen: BROKEN_PATTERN },
      { sourceFiles: BROKEN_PATTERN },
      { toolScripts: BROKEN_PATTERN },
    ];
    for (const change of broken) {
      expect(
        runWithConfig(repo, { ...COMPLETE_CONFIG, ...change }),
        JSON.stringify(change),
      ).toStrictEqual(badConfig(configFile(repo)));
    }
  });

  it('[RS-27] a config file that does not exist exits 2 and names the file (exceptional)', () => {
    const repo = makeRepo();
    const missing = path.join(repo.cwd, 'missing.json');
    expect(runEntry(repo, ['--config', missing, repo.redSha])).toStrictEqual(badConfig(missing));
  });
});

describe('check-red-scope paths and message', () => {
  it('[RS-17] isRedScopePath accepts tools/scripts/not-implemented.d.ts and rejects tools/scripts/test-helper/x.ts, packages/core/package.json and docs/process.md (valid, invalid)', () => {
    const inScope = [
      'tools/scripts/not-implemented.d.ts',
      'tools/scripts/check-red-scope.ts',
      'packages/core/src/op.ts',
      'packages/core/src/deep/op.ts',
      'packages/core/test/op.spec.ts',
      '.changeset/brave-owls.md',
      RED_SPEC,
      SECOND_RED_SPEC,
    ];
    const outOfScope = [
      'tools/scripts/test-helper/x.ts',
      'tools/scripts/data.json',
      'packages/core/package.json',
      'packages/core/src/notes.md',
      'docs/process.md',
      'package.json',
      '.changeset/config.json',
      'other/x.ts',
    ];
    expect(inScope.filter((file) => !isRedScopePath(file, repoSettings()))).toEqual([]);
    expect(outOfScope.filter((file) => isRedScopePath(file, repoSettings()))).toEqual([]);
  });

  it('[RS-18] the error output ends with a hint that a stub belongs in tools/scripts/*.ts, and a stub in tools/scripts/airlocks/x.ts is listed (invalid)', () => {
    const repo = makeRepo({ red: { 'tools/scripts/airlocks/x.ts': STUB_TEXT } });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual(['tools/scripts/airlocks/x.ts']);
    const lines = result.output.split('\n').filter((line) => line.trim() !== '');
    expect(lines.at(-1)).toBe(HINT_LINE);
  });

  it('[RS-22] the error output ends with the hint when both color variables are set (invalid)', () => {
    const forceColor = process.env['FORCE_COLOR'];
    const noColor = process.env['NO_COLOR'];
    process.env['FORCE_COLOR'] = '1';
    process.env['NO_COLOR'] = '1';
    try {
      const repo = makeRepo({ red: { 'tools/scripts/airlocks/x.ts': STUB_TEXT } });
      const result = runRedScope(repo, [repo.redSha]);
      const lines = result.output.split('\n').filter((line) => line.trim() !== '');
      expect(lines.at(-1)).toBe(HINT_LINE);
    } finally {
      if (forceColor === undefined) delete process.env['FORCE_COLOR'];
      else process.env['FORCE_COLOR'] = forceColor;
      if (noColor === undefined) delete process.env['NO_COLOR'];
      else process.env['NO_COLOR'] = noColor;
    }
  });

  it('[RS-20] stubs under packages/tools/<name>/src and its airlocks folder are in scope, and a manifest, a markdown file or a nested src folder there is listed (valid, invalid)', () => {
    const repo = makeRepo({
      red: {
        'packages/tools/entry/src/index.ts': STUB_TEXT,
        'packages/tools/entry/src/airlocks/git.ts': STUB_TEXT,
        'packages/tools/entry/package.json': '{}\n',
        'packages/tools/entry/README.md': 'text\n',
        'packages/tools/entry/deep/src/x.ts': STUB_TEXT,
      },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual([
      'packages/tools/entry/README.md',
      'packages/tools/entry/deep/src/x.ts',
      'packages/tools/entry/package.json',
    ]);
    expect(isRedScopePath('packages/tools/entry/src/index.ts', repoSettings())).toBe(true);
    expect(isRedScopePath('packages/tools/entry/src/notes.md', repoSettings())).toBe(false);
  });

  it('[RS-23] stubs under ze-factory/<group>/<name>/src and its airlocks folder are in scope, and a manifest, a nested src folder or a file at the root of ze-factory is listed (valid, invalid, exceptional)', () => {
    const repo = makeRepo({
      red: {
        'ze-factory/contracts/model/src/index.ts': STUB_TEXT,
        'ze-factory/contracts/model/src/airlocks/git.ts': STUB_TEXT,
        'ze-factory/contracts/model/package.json': '{}\n',
        'ze-factory/contracts/model/deep/src/x.ts': STUB_TEXT,
        'ze-factory/x.ts': STUB_TEXT,
      },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual([
      'ze-factory/contracts/model/deep/src/x.ts',
      'ze-factory/contracts/model/package.json',
      'ze-factory/x.ts',
    ]);
    expect(isRedScopePath('ze-factory/contracts/model/src/index.ts', repoSettings())).toBe(true);
    expect(isRedScopePath('ze-factory/contracts/model/src/notes.md', repoSettings())).toBe(false);
  });

  it('[RS-21] a mark that reached main after the RED branch forked exempts the marked file, and no merge is needed (valid)', () => {
    const repo = makeRepo({ red: { [GENERATED_FILE]: '{}\n' } });
    git(repo.cwd, ['checkout', '-q', 'main']);
    commit(repo.cwd, 'mark the generated folder', { '.gitattributes': GENERATED_ATTRIBUTES });
    git(repo.cwd, ['checkout', '-q', 'issue-1']);
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 0, passedLine(repo.redSha));
    expect(listedFiles(result)).toEqual([]);
  });
});
