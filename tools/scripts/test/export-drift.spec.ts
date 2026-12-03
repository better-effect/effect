/*
@DL-205 @ST-46
Feature: report-only drift between the pinned release and the conversion tables
  As the owner of the migration
  I want a list of the export names that the conversion tables miss or name wrongly
  So that the tables can be fixed where they are written
  A checkout is a git repository whose HEAD commit holds package.json files in folders under packages,
  each beside its src folder. The tables are the bundles under docs/architecture/conversion of a root.
  A run is main with --root, --upstream and --pin. Every fixture is committed, and its commit is the pin,
  unless a scenario says otherwise.
  No GIT_ variable of the caller reaches a fixture or a run.
  No `@B-` tag applies, because no ledger row covers a repository tool.

  Scenario: [ED-01] an export that no row of its module names is listed (valid)
    Given a module of the release with an export that no table row of that module names
    When a run ends
    Then "<module>.<name>" is listed under "exports no table names"

  Scenario: [ED-02] a row that names nothing the release exports is listed (valid)
    Given a table row whose name the release does not export from that module
    When a run ends
    Then "<module>.<name>" is listed under "rows the release does not export"

  Scenario: [ED-03] modules without a table and tables without a module are listed (valid)
    Given a module of the release with exports and no table, and a table for a module the release lacks
    When a run ends
    Then the first is listed once, with its export count, under "modules without a table"
    And the second is listed under "table modules the release lacks"

  Scenario: [ED-04] a grouping row covers its module (valid)
    Given a table with a row whose name starts with "*"
    When a run ends
    Then no name of that module is listed as missing or unknown
    And the module is counted under "modules covered by a grouping row"

  Scenario: [ED-05] an internal declaration is never drift (valid)
    Given a declaration with the "@internal" tag, which other modules also re-export by a star
    When a run ends
    Then its name is not listed as missing
    And a row that names it is not listed as unknown

  Scenario: [ED-06] a name cell with a kind or a destructuring counts for its names (valid)
    Given a name cell that carries a kind after the name and a name cell with a destructuring
    When a run ends
    Then the rows count for the name before the kind and for the bound names of the destructuring

  Scenario: [ED-07] every export form is read (valid)
    Given an alias, a namespace re-export, a default, a destructured const, a declaration file,
    a package nested in another package and a module in an "internal" folder
    When a run ends
    Then the alias, the namespace name, "default" and the bound names are exported
    And the declaration file is named without ".d"
    And the nested package has its own module ids, and its files never count for the package around it
    And nothing of the "internal" folder is listed

  Scenario: [ED-08] drift of any kind is a report, not a failure (valid)
    Given drift in every section
    When a run ends
    Then it exits 0, the report starts with the pin and the entries of every section are sorted by code units

  Scenario: [ED-09] a folder that is not the top of a checkout is refused (exceptional)
    Given a folder that does not exist, a folder that is not a git checkout and a subdirectory of a checkout at the pin
    When a run starts on each
    Then it exits 2 and prints the problem and the command that fetches the pin into that folder

  Scenario: [ED-10] a checkout of another commit is refused (invalid)
    Given a checkout whose HEAD is another commit than the pin
    When a run starts
    Then it exits 2, names both commits and prints the command that fetches the pin into that folder

  Scenario: [ED-11] a root without the bundles folder is refused (exceptional)
    Given a root without the bundles folder
    When a run starts
    Then it exits 2 and names the folder

  Scenario: [ED-12] the default checkout and pin are named when they are missing (exceptional)
    Given a root without a checkout and a run without --upstream and --pin
    When it starts
    Then the message names "ai-plans/upstream/effect-4.2.0" and the full pin 713030eef4e7151d84fde7cdd122917988b2bae9

  Scenario: [ED-13] [regression] no gate runs the report (valid)
    Given the workflows under .github, the root package.json and tools/project.json
    When they are read
    Then none of them names "export-drift"

  Scenario: [ED-14] the report reads the pinned commit, not the working tree (valid)
    Given a checkout at the pin where, after the commit, a tracked source gains an export, a tracked source loses one
    and an untracked source file is added
    When a run ends
    Then the report equals the report of the clean checkout

  Scenario: [ED-15] a missing blob is an error that names the file and is never fetched (exceptional)
    Given a checkout at the pin that is a partial clone, whose object store lacks the blob of one source file
    that its promisor remote still has
    When a run starts
    Then it exits 2 and names that file
    And the checkout still lacks the blob after the run, although a plain git read of it fetches it

  Scenario: [ED-16] star re-exports follow the rules of ES modules (valid)
    Given a leaf "a" with the exports "x", "y" and a default, and a leaf "b" with another "x"
    And a barrel "conflict" that stars "a" and "b"
    And a barrel "same" that stars "a" and a leaf "c" that re-exports "x" of "a"
    And a barrel "explicit" that stars "a" and "b" and declares its own "x"
    And a barrel "outer" that stars "conflict" and declares "z"
    And a barrel "nsmix" that stars a leaf with "export * as N" and a leaf that imports the namespace of the same
    module and exports it as "N"
    And a barrel "nsdiff" that stars the first of those leaves and a leaf with the namespace of another module as "N"
    When a run ends
    Then "conflict" has only "y", "same" has "x" and "y", "explicit" has "x" and "y" and "outer" has "y" and "z"
    And "nsmix" has only "N" and "nsdiff" has no name

  Scenario: [ED-17] a star of a package of the checkout resolves through its exports map (valid)
    Given packages of the checkout whose exports maps hold an exact key, pattern keys and a condition object,
    where the key "./feature/*" is listed before the key "./feature/*.js"
    When a run ends
    Then each star has the names of the module its specifier resolves to
    And the star of "fixture-shared/feature/item.js" has "narrow", not "broad"

  Scenario: [ED-17] a subpath that the exports map does not give is an error (exceptional)
    Given a star of a package of the checkout whose subpath the map does not export, maps to null,
    or maps to a file that is not in the tree
    When a run starts
    Then it exits 2 and names the module and the specifier

  Scenario: [ED-18] a star of a package outside the release marks its module (valid)
    Given a module whose only export is a star of "outside", no package of the checkout is named "outside",
    and a table for that module with one row
    When a run ends
    Then the module is listed under "modules that re-export a package outside the release"
    And it is not listed under "table modules the release lacks"
    And its row is not listed under "rows the release does not export"

  Scenario: [ED-19] a replacement ref cannot swap the pinned content (valid)
    Given a checkout at the pin with a replacement ref that swaps the blob of one source file for other exports
    When a run ends
    Then the report equals the report without the replacement ref

  Scenario: [ED-20] modules that star each other share their names (valid)
    Given "cycA" that stars "cycB" and declares "p", "cycB" that stars "cycA" and declares "q",
    and "top" that stars "cycB"
    When a run ends, and again with the two files of the cycle named so that the other one is read first
    Then each of the three modules has "p" and "q"

  Scenario: [ED-21] the command works through a linked folder (valid)
    Given a symbolic link to tools/scripts
    When "node <link>/export-drift.ts" runs with --root, --upstream and --pin
    Then it prints the same report as main with those arguments and exits 0

  Scenario: [ED-22] [regression] importing the report module runs nothing (valid)
    Given a Node process in eval mode, with the experimental warnings of Node off, whose first positional argument
    is a missing path
    When it imports tools/scripts/export-drift-report.ts
    Then the import succeeds, the process exits 0 and nothing is printed

Unit tests are generated from this BDD description.
*/

import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { main } from '../export-drift-report.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const DEFAULT_DIR = 'ai-plans/upstream/effect-4.2.0';
const DEFAULT_PIN = '713030eef4e7151d84fde7cdd122917988b2bae9';
const MISSING = 'exports no table names';
const UNKNOWN = 'rows the release does not export';
const UNTABLED = 'modules without a table';
const LACKING = 'table modules the release lacks';
const OUTSIDE = 'modules that re-export a package outside the release';
const GROUPED = 'modules covered by a grouping row';
/** A row name that no fixture exports: it makes a module described, so all its names are listed. */
const DUMMY = 'noSuchName';

type Files = Readonly<Record<string, string>>;
/** Module id to the name cells of its table, each cell as it is written in the bundle. */
type Tables = Readonly<Record<string, readonly string[]>>;

interface Fixture {
  readonly root: string;
  readonly checkout: string;
  readonly pin: string;
}

interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

let folder = '';

function write(base: string, files: Files): void {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(base, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}

/**
 * Keeps the caller's repository, index and configuration away from the fixtures and the runs: a Git hook
 * exports variables that point every git call at the caller's repository.
 */
function isolateGit(): void {
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('GIT_')) rs.stubEnv(name, undefined);
  }
  rs.stubEnv('GIT_CONFIG_GLOBAL', devNull);
  rs.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
}

function git(dir: string, args: readonly string[], input?: string): string {
  const identity = ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid'];
  return execFileSync('git', ['-C', dir, ...identity, '-c', 'commit.gpgsign=false', ...args], {
    encoding: 'utf8',
    ...(input === undefined ? {} : { input }),
  }).trim();
}

function commit(dir: string, files: Files): string {
  write(dir, files);
  git(dir, ['add', '--', ...Object.keys(files)]);
  git(dir, ['commit', '--quiet', '--message', 'fixture']);
  return git(dir, ['rev-parse', 'HEAD']);
}

function manifest(name: string, exports?: unknown): string {
  return `${JSON.stringify({ name, ...(exports === undefined ? {} : { exports }) })}\n`;
}

/** The files of the package `packages/<dir>`: its manifest and its sources, named relative to `src`. */
function pack(dir: string, sources: Files, name: string = dir, exports?: unknown): Files {
  const entries = Object.entries(sources).map(([file, text]): [string, string] => [
    `packages/${dir}/src/${file}`,
    `${text}\n`,
  ]);
  return {
    [`packages/${dir}/package.json`]: manifest(name, exports),
    ...Object.fromEntries(entries),
  };
}

function bundle(tables: Tables): string {
  const modules = Object.entries(tables).map(([id, cells]) =>
    [
      `<!-- file: api/packages/${id}.md -->`,
      `# ${id}`,
      'Upstream purpose: a fixture',
      'Module disposition: core',
      '',
      `## Exports (${String(cells.length)})`,
      '',
      '| Export | Kind | Disposition | better-effect equivalent | Note |',
      '|---|---|---|---|---|',
      ...cells.map((cell) => `| ${cell} | const | \`core\` | none | fixture |`),
      '',
    ].join('\n'),
  );
  return `# Fixture bundle\n\n${modules.join('\n')}`;
}

const quoted = (name: string): string => `\`${name}\``;

/** Tables that describe each module with the one dummy row. */
function dummyTables(ids: readonly string[]): Tables {
  return Object.fromEntries(ids.map((id) => [id, [quoted(DUMMY)]]));
}

/** A root with one bundle and a checkout whose only commit holds `files`. */
function fixture(files: Files, tables: Tables, name = 'case'): Fixture {
  const root = path.join(folder, name, 'root');
  const checkout = path.join(folder, name, 'checkout');
  write(root, { 'docs/architecture/conversion/C01-fixture-01.md': bundle(tables) });
  mkdirSync(checkout, { recursive: true });
  git(checkout, ['init', '--quiet']);
  return { root, checkout, pin: commit(checkout, files) };
}

function argumentsOf(made: Fixture): readonly string[] {
  return ['--root', made.root, '--upstream', made.checkout, '--pin', made.pin];
}

function run(args: readonly string[], cwd: string = folder): Run {
  const out: string[] = [];
  const err: string[] = [];
  const into =
    (target: string[]) =>
    (...parts: readonly unknown[]): void => {
      target.push(`${parts.map(String).join(' ')}\n`);
    };
  rs.spyOn(console, 'log').mockImplementation(into(out));
  rs.spyOn(console, 'error').mockImplementation(into(err));
  try {
    return { code: main(args, cwd), out: out.join(''), err: err.join('') };
  } finally {
    rs.restoreAllMocks();
  }
}

/** The report of a run that must succeed. */
function reportOf(made: Fixture): string {
  const result = run(argumentsOf(made));
  expect({ code: result.code, err: result.err }).toEqual({ code: 0, err: '' });
  expect(result.out.split('\n')[0]).toBe(`export drift against ${made.pin}`);
  return result.out;
}

/** The entries of a section; its title line must carry their count. */
function section(report: string, title: string): readonly string[] {
  const lines = report.split('\n');
  const start = lines.findIndex((line) => line.startsWith(`${title}: `));
  expect(start).toBeGreaterThan(0);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => !line.startsWith('  '));
  const entries = rest.slice(0, end === -1 ? rest.length : end).map((line) => line.slice(2));
  expect(lines[start]).toBe(`${title}: ${String(entries.length)}`);
  return entries;
}

/** The names a report lists for a described module, read from the missing section. */
function namesOf(report: string, id: string): readonly string[] {
  return section(report, MISSING)
    .filter((entry) => entry.startsWith(`${id}.`))
    .map((entry) => entry.slice(id.length + 1));
}

function fetchCommand(dir: string, pin: string): string {
  return `git clone --filter=blob:none https://github.com/Effect-TS/effect.git ${dir} && git -C ${dir} checkout ${pin}`;
}

/** Whether the object store itself holds the object; nothing is fetched to answer. */
function holds(dir: string, object: string): boolean {
  const env = { ...process.env, GIT_NO_LAZY_FETCH: '1' };
  return spawnSync('git', ['-C', dir, 'cat-file', '-e', object], { env }).status === 0;
}

/** Makes the checkout a partial clone of a full copy of itself, from which git can fetch a missing object. */
function promise(made: Fixture): void {
  const remote = path.join(folder, 'promisor');
  git(folder, ['clone', '--quiet', '--bare', '--no-hardlinks', made.checkout, remote]);
  git(remote, ['config', 'uploadpack.allowFilter', 'true']);
  git(remote, ['config', 'uploadpack.allowAnySHA1InWant', 'true']);
  git(made.checkout, ['remote', 'add', 'origin', remote]);
  git(made.checkout, ['config', 'core.repositoryformatversion', '1']);
  git(made.checkout, ['config', 'extensions.partialClone', 'origin']);
  git(made.checkout, ['config', 'remote.origin.promisor', 'true']);
  git(made.checkout, ['config', 'remote.origin.partialclonefilter', 'blob:none']);
}

function expectToolError(result: Run, ...mentions: readonly string[]): void {
  expect(result.code).toBe(2);
  expect(result.out).toBe('');
  expect(result.err.startsWith('export-drift: ')).toBe(true);
  for (const mention of mentions) expect(result.err).toContain(mention);
}

const BARRELS: Files = {
  'a.ts': 'export const x = 1;\nexport const y = 2;\nexport default 3;',
  'b.ts': 'export const x = 4;',
  'c.ts': "export { x } from './a.ts';",
  'conflict.ts': "export * from './a.ts';\nexport * from './b.ts';",
  'same.ts': "export * from './a.ts';\nexport * from './c.ts';",
  'explicit.ts': "export * from './a.ts';\nexport * from './b.ts';\nexport const x = 5;",
  'outer.ts': "export * from './conflict.ts';\nexport const z = 6;",
  'base.ts': 'export const kept = 7;',
  'other.ts': 'export const elsewhere = 8;',
  'n1.ts': "export * as N from './base.ts';",
  'n2.ts': "import * as ns from './base.ts';\nexport { ns as N };",
  'n3.ts': "export * as N from './other.ts';",
  'nsmix.ts': "export * from './n1.ts';\nexport * from './n2.ts';",
  'nsdiff.ts': "export * from './n1.ts';\nexport * from './n3.ts';",
};

const SHARED_EXPORTS = {
  '.': './src/index.ts',
  './feature/*': './src/feature/broad-*.ts',
  './feature/*.js': './src/feature/*.ts',
  './*': './src/*.ts',
  './hidden/*': null,
};

const SHARED: Files = pack(
  'shared',
  {
    'index.ts': 'export const rootName = 1;',
    'plain.ts': 'export const plainName = 2;',
    'feature/item.ts': 'export const narrow = 3;',
    'feature/broad-item.js.ts': 'export const broad = 4;',
  },
  'fixture-shared',
  SHARED_EXPORTS,
);

/** The files of a cycle `first` <-> `second` with `top` starring `second`. */
function cycle(first: string, second: string): Files {
  return pack('fix', {
    [`${first}.ts`]: `export * from './${second}.ts';\nexport const p = 1;`,
    [`${second}.ts`]: `export * from './${first}.ts';\nexport const q = 2;`,
    'top.ts': `export * from './${second}.ts';`,
  });
}

const SMALL: Files = pack('fix', {
  'Alpha.ts': 'export const one = 1;\nexport const two = 2;',
  'Beta.ts': 'export const three = 3;',
});

const SMALL_TABLES: Tables = { 'fix/Alpha': [quoted('one'), quoted(DUMMY)] };

beforeEach(() => {
  isolateGit();
  folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'export-drift-')));
});

afterEach(() => {
  rs.restoreAllMocks();
  rs.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

describe('export-drift', () => {
  it('[ED-01] an export that no row of its module names is listed', () => {
    const made = fixture(SMALL, { 'fix/Alpha': [quoted('one')], 'fix/Beta': [quoted('three')] });
    expect(section(reportOf(made), MISSING)).toEqual(['fix/Alpha.two']);
  });

  it('[ED-02] a row that names nothing the release exports is listed', () => {
    const made = fixture(SMALL, {
      'fix/Alpha': [quoted('one'), quoted('two'), quoted('ghost')],
      'fix/Beta': [quoted('three')],
    });
    expect(section(reportOf(made), UNKNOWN)).toEqual(['fix/Alpha.ghost']);
  });

  it('[ED-03] modules without a table and tables without a module are listed', () => {
    const made = fixture(SMALL, {
      'fix/Beta': [quoted('three')],
      'fix/Gone': [quoted('old')],
    });
    const report = reportOf(made);
    const untabled = section(report, UNTABLED);
    expect(untabled).toHaveLength(1);
    expect(untabled[0]).toMatch(/^fix\/Alpha\D+2\D*$/);
    expect(section(report, LACKING)).toEqual(['fix/Gone']);
  });

  it('[ED-04] a grouping row covers its module', () => {
    const made = fixture(SMALL, {
      'fix/Alpha': [quoted('*Fixture'), quoted('ghost')],
      'fix/Beta': [quoted('three')],
    });
    const report = reportOf(made);
    expect(section(report, MISSING)).toEqual([]);
    expect(section(report, UNKNOWN)).toEqual([]);
    expect(report.split('\n')).toContain(`${GROUPED}: 1`);
  });

  it('[ED-05] an internal declaration is never drift', () => {
    const files = pack('fix', {
      'Hidden.ts': '/** @internal */\nexport const secret = 1;\nexport const open = 2;',
      'Named.ts': "export * from './Hidden.ts';",
      'Silent.ts': "export * from './Hidden.ts';",
    });
    const made = fixture(files, {
      'fix/Hidden': [quoted('open')],
      'fix/Named': [quoted('open'), quoted('secret')],
      'fix/Silent': [quoted('open')],
    });
    const report = reportOf(made);
    expect(section(report, MISSING)).toEqual([]);
    expect(section(report, UNKNOWN)).toEqual([]);
  });

  it('[ED-06] a name cell with a kind or a destructuring counts for its names', () => {
    const files = pack('fix', {
      'Kinds.ts': [
        'export class Config {}',
        'const table = { $match: 1, Added: 2 };',
        'export const { $match: match, Added } = table;',
      ].join('\n'),
    });
    const made = fixture(files, {
      'fix/Kinds': ['`Config` (class)', quoted('{ $match: match, Added }')],
    });
    const report = reportOf(made);
    expect(section(report, MISSING)).toEqual([]);
    expect(section(report, UNKNOWN)).toEqual([]);
  });

  it('[ED-07] every export form is read', () => {
    const files = {
      ...pack('fix', {
        'Forms.ts': [
          'const first = 1;',
          'export { first as renamed };',
          "export * as Space from './Other.ts';",
          'export default 2;',
          'export const { left, right: other } = { left: 3, right: 4 };',
        ].join('\n'),
        'Other.ts': 'export const plain = 5;',
        'Types.d.ts': 'export declare const typed: number;',
        'internal/secret.ts': 'export const buried = 6;',
      }),
      ...pack('group', { 'Top.ts': 'export const top = 7;' }),
      ...pack('group/leaf', { 'Deep.ts': 'export const deep = 8;' }, 'group-leaf'),
    };
    const ids = ['fix/Forms', 'fix/Other', 'fix/Types', 'group/Top', 'group/leaf/Deep'];
    const report = reportOf(fixture(files, dummyTables(ids)));
    expect(section(report, MISSING)).toEqual([
      'fix/Forms.Space',
      'fix/Forms.default',
      'fix/Forms.left',
      'fix/Forms.other',
      'fix/Forms.renamed',
      'fix/Other.plain',
      'fix/Types.typed',
      'group/Top.top',
      'group/leaf/Deep.deep',
    ]);
    expect(section(report, UNTABLED)).toEqual([]);
    expect(section(report, LACKING)).toEqual([]);
    expect(report).not.toContain('buried');
    expect(report).not.toContain('internal/');
  });

  it('[ED-08] drift of any kind is a report, not a failure', () => {
    const files = pack('fix', {
      'Both.ts': 'export const zulu = 1;\nexport const Yankee = 2;',
      'alone.ts': 'export const a = 3;',
      'Zeta.ts': 'export const z = 4;',
      'outA.ts': "export * from 'outside';",
      'OutB.ts': "export * from 'outside';",
    });
    const made = fixture(files, {
      'fix/Both': [quoted('victor'), quoted('Uniform')],
      'fix/lost': [quoted('old')],
      'fix/Missing': [quoted('old')],
    });
    const report = reportOf(made);
    for (const title of [UNTABLED, LACKING, MISSING, UNKNOWN]) {
      const entries = section(report, title);
      expect(entries.length).toBeGreaterThanOrEqual(2);
      expect(entries).toEqual([...entries].sort());
    }
    expect(section(report, LACKING)).toEqual(['fix/Missing', 'fix/lost']);
    expect(section(report, MISSING)).toEqual(['fix/Both.Yankee', 'fix/Both.zulu']);
    expect(section(report, UNKNOWN)).toEqual(['fix/Both.Uniform', 'fix/Both.victor']);
    const outside = section(
      reportOf(fixture(files, dummyTables(['fix/outA', 'fix/OutB']), 'outside')),
      OUTSIDE,
    );
    expect(outside).toEqual(['fix/OutB', 'fix/outA']);
  });

  it('[ED-09] a folder that is not the top of a checkout is refused', () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const empty = path.join(folder, 'empty');
    mkdirSync(empty);
    for (const dir of [path.join(folder, 'absent'), empty, path.join(made.checkout, 'packages')]) {
      const result = run(['--root', made.root, '--upstream', dir, '--pin', made.pin]);
      expectToolError(result, dir, fetchCommand(dir, made.pin));
    }
  });

  it('[ED-10] a checkout of another commit is refused', () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const head = commit(made.checkout, { 'packages/fix/src/Gamma.ts': 'export const g = 1;\n' });
    const result = run(argumentsOf(made));
    expectToolError(result, made.pin, head, fetchCommand(made.checkout, made.pin));
  });

  it('[ED-11] a root without the bundles folder is refused', () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const bare = path.join(folder, 'bare');
    mkdirSync(bare);
    const result = run(['--root', bare, '--upstream', made.checkout, '--pin', made.pin]);
    expectToolError(result, 'docs/architecture/conversion');
  });

  it('[ED-12] the default checkout and pin are named when they are missing', () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const result = run(['--root', made.root]);
    expectToolError(result, DEFAULT_DIR, DEFAULT_PIN);
  });

  it('[ED-13] [regression] no gate runs the report', () => {
    const workflows = readdirSync(path.join(REPO_ROOT, '.github/workflows')).map(
      (name) => `.github/workflows/${name}`,
    );
    expect(workflows.length).toBeGreaterThan(0);
    for (const file of [...workflows, 'package.json', 'tools/project.json']) {
      expect({
        file,
        named: readFileSync(path.join(REPO_ROOT, file), 'utf8').includes('export-drift'),
      }).toEqual({ file, named: false });
    }
  });

  it('[ED-14] the report reads the pinned commit, not the working tree', () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const clean = reportOf(made);
    write(made.checkout, {
      'packages/fix/src/Alpha.ts': 'export const one = 1;\nexport const gained = 2;\n',
      'packages/fix/src/Untracked.ts': 'export const stray = 3;\n',
    });
    rmSync(path.join(made.checkout, 'packages/fix/src/Beta.ts'));
    expect(reportOf(made)).toBe(clean);
  });

  it('[ED-15] a missing blob is an error that names the file and is never fetched', () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const blob = git(made.checkout, ['rev-parse', `${made.pin}:packages/fix/src/Beta.ts`]);
    promise(made);
    rmSync(path.join(made.checkout, '.git/objects', blob.slice(0, 2), blob.slice(2)));
    expect(holds(made.checkout, blob)).toBe(false);
    expectToolError(run(argumentsOf(made)), 'packages/fix/src/Beta.ts');
    expect(holds(made.checkout, blob)).toBe(false);
    // The control: without the guard git does fetch the blob, so the lines above can tell the two apart.
    expect(git(made.checkout, ['cat-file', 'blob', blob])).toBe('export const three = 3;');
    expect(holds(made.checkout, blob)).toBe(true);
  });

  it('[ED-16] star re-exports follow the rules of ES modules', () => {
    const barrels = ['conflict', 'same', 'explicit', 'outer', 'nsmix', 'nsdiff'];
    const report = reportOf(
      fixture(pack('fix', BARRELS), dummyTables(barrels.map((name) => `fix/${name}`))),
    );
    expect(
      Object.fromEntries(barrels.map((name) => [name, namesOf(report, `fix/${name}`)])),
    ).toEqual({
      conflict: ['y'],
      same: ['x', 'y'],
      explicit: ['x', 'y'],
      outer: ['y', 'z'],
      nsmix: ['N'],
      nsdiff: [],
    });
  });

  it('[ED-17] a star of a package of the checkout resolves through its exports map', () => {
    const files = {
      ...SHARED,
      ...pack(
        'conditional',
        { 'typed.ts': 'export const typedName = 5;', 'other.ts': 'export const otherName = 6;' },
        'fixture-conditional',
        {
          '.': { types: './src/typed.ts', import: './src/other.ts' },
        },
      ),
      ...pack('fix', {
        'viaRoot.ts': "export * from 'fixture-shared';",
        'viaPattern.ts': "export * from 'fixture-shared/plain';",
        'viaFeature.ts': "export * from 'fixture-shared/feature/item.js';",
        'viaCondition.ts': "export * from 'fixture-conditional';",
      }),
    };
    const ids = ['fix/viaRoot', 'fix/viaPattern', 'fix/viaFeature', 'fix/viaCondition'];
    const report = reportOf(fixture(files, dummyTables(ids)));
    expect(ids.map((id) => namesOf(report, id))).toEqual([
      ['rootName'],
      ['plainName'],
      ['narrow'],
      ['typedName'],
    ]);
  });

  it('[ED-17] a subpath that the exports map does not give is an error', () => {
    const narrow = pack('narrow', { 'index.ts': 'export const only = 1;' }, 'fixture-narrow', {
      '.': './src/index.ts',
    });
    const specifiers = [
      'fixture-narrow/unlisted',
      'fixture-shared/hidden/thing',
      'fixture-shared/absent',
    ];
    for (const [index, specifier] of specifiers.entries()) {
      const files = {
        ...SHARED,
        ...narrow,
        ...pack('fix', { 'broken.ts': `export * from '${specifier}';` }),
      };
      const made = fixture(files, dummyTables(['fix/broken']), `broken-${String(index)}`);
      expectToolError(run(argumentsOf(made)), 'fix/broken', specifier);
    }
  });

  it('[ED-18] a star of a package outside the release marks its module', () => {
    const files = pack('fix', { 'wrapper.ts': "export * from 'outside';" });
    const report = reportOf(fixture(files, { 'fix/wrapper': [quoted('borrowed')] }));
    expect(section(report, OUTSIDE)).toEqual(['fix/wrapper']);
    expect(section(report, LACKING)).toEqual([]);
    expect(section(report, UNKNOWN)).toEqual([]);
  });

  it('[ED-19] a replacement ref cannot swap the pinned content', () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const clean = reportOf(made);
    const pinned = git(made.checkout, ['rev-parse', `${made.pin}:packages/fix/src/Alpha.ts`]);
    const swapped = git(
      made.checkout,
      ['hash-object', '-w', '--stdin'],
      'export const swapped = 1;\n',
    );
    git(made.checkout, ['replace', pinned, swapped]);
    expect(reportOf(made)).toBe(clean);
  });

  it('[ED-20] modules that star each other share their names', () => {
    const orders: readonly (readonly [string, string])[] = [
      ['cycA', 'cycB'],
      ['zcyc', 'acyc'],
    ];
    for (const [first, second] of orders) {
      const ids = [`fix/${first}`, `fix/${second}`, 'fix/top'];
      const report = reportOf(fixture(cycle(first, second), dummyTables(ids), first));
      expect(ids.map((id) => namesOf(report, id))).toEqual([
        ['p', 'q'],
        ['p', 'q'],
        ['p', 'q'],
      ]);
    }
  });

  it('[ED-21] the command works through a linked folder', () => {
    const made = fixture(SMALL, SMALL_TABLES);
    const link = path.join(folder, 'scripts');
    symlinkSync(path.join(REPO_ROOT, 'tools/scripts'), link, 'dir');
    const command = spawnSync(
      process.execPath,
      [path.join(link, 'export-drift.ts'), ...argumentsOf(made)],
      { encoding: 'utf8' },
    );
    expect(command.status).toBe(0);
    const direct = run(argumentsOf(made));
    expect({ status: command.status, stdout: command.stdout }).toEqual({
      status: direct.code,
      stdout: direct.out,
    });
  });

  it('[ED-22] [regression] importing the report module runs nothing', () => {
    const module = pathToFileURL(path.join(REPO_ROOT, 'tools/scripts/export-drift-report.ts')).href;
    const result = spawnSync(
      process.execPath,
      [
        // Node 24.0 to 24.2 warn on stderr that they strip types; that notice is not the module's output.
        '--disable-warning=ExperimentalWarning',
        '--input-type=module',
        '-e',
        `await import(${JSON.stringify(module)})`,
        path.join(folder, 'missing/path'),
      ],
      { encoding: 'utf8' },
    );
    expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toEqual({
      status: 0,
      stdout: '',
      stderr: '',
    });
  });
});
