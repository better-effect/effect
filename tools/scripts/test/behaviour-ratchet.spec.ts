/*
Feature: pending behaviour rows never increase (behaviour-coverage --base)
  As a maintainer of the workspace
  I want a pull request to be refused when it leaves a package with more untested behaviour rows than before
  So that coverage can only stay or improve while the rows are still being tested

  With "--base <ref>" the tool does its normal report and then compares the working tree with the merge base of
  <ref> and HEAD. On both sides a spec row is pending when no test title covers it and the allow-list does not name
  it. A title covers a row when "[B-<id>]" stands in the decoded text of the first argument of an "it" or "test"
  call whose other modifiers are only "only", "each", "concurrent" or "sequential", inside no "describe" that has
  another modifier. Conditions are never evaluated. The base is read from git at the same tree paths, without a
  checkout. Only the packages of the base are compared. The enforced list plays no part in the comparison.

  "The tree" below is a temporary git repository with the rows folder, the allow-list, the enforced list, the ledger
  and the package test folders at the default paths. "The run" is the tool with "--base main" on a branch off main.
  The trees are built and run with every inherited git variable and the caller's git configuration switched off.

  @RT-01
  Scenario: [RT-01] a tree with pending rows and no change passes and names the merge base (valid)
    Given a tree whose package core has one covered and one pending row, and a branch with no change
    When the run happens
    Then it exits 0 and prints "ratchet: compared with main at <the first 12 characters of the merge base>"
    And with "--json" it exits 0 and the whole output is one JSON object with no "errors"

  @RT-02
  Scenario: [RT-02] a mention is not coverage once the test title is gone (invalid)
    Given a tree whose row core-demo is covered by one test title
    When the branch removes that test and keeps the id in a comment and in the header block of the spec file,
      or the base title spelled the opening bracket as a unicode escape so that the file holds no literal bracketed id,
      or the base title stood in a spec file with a non-ASCII name under git's default path quoting
    Then the run exits 1 and prints "core: pending spec rows rose from 0 to 1 since main", asks for a test titled
      with the id and names B-core-demo
    And with "--json" the whole output is one JSON object whose "errors" is a list of messages, one of which holds
      that failure and names B-core-demo

  @RT-03
  Scenario: [RT-03] a new spec row without a test is refused (invalid)
    Given a tree with rows for core on the base
    When the branch adds a spec row without a test, or turns an open row without a test into a spec row
    Then the run exits 1 and names that row

  @RT-04
  Scenario: [RT-04] the count is per package, so swapping one covered row for another passes (valid)
    Given a tree whose core has one covered and one pending row
    When the branch covers the pending row and removes the test of the covered one
    Then the run exits 0

  @RT-05
  Scenario: [RT-05] covering a pending row passes and the report shows it (valid)
    Given a tree whose core has one covered and one pending row
    When the branch adds a test titled with the pending row
    Then the run exits 0 and prints "core: 2/2 spec rows covered"

  @RT-06
  Scenario: [RT-06] the first rows file of a package sets its own start (valid)
    Given a tree with rows for core only
    When the branch adds a rows file for another package, with pending rows
    Then the run exits 0

  @RT-07
  Scenario: [RT-07] a rows file of the base cannot disappear (invalid)
    Given a tree with rows for core on the base
    When the branch removes that rows file, or renames it
    Then the run exits 1 and prints "core: rows file of the base is missing"

  @RT-08
  Scenario: [RT-08] dropping an allow-list entry without a test is refused (invalid)
    Given a tree whose base allow-lists a row of core that has no test
    When the branch removes the entry and adds no test
    Then the run exits 1 and names that row

  @RT-09
  Scenario: [RT-09] coverage that landed on main after the branch forked is not blamed on the branch (valid)
    Given a tree where main gained a test for a pending row after the branch forked, and the branch changes nothing
    When the run happens
    Then it exits 0 and prints the merge base, not the tip of main

  @RT-10
  Scenario: [RT-10] a base that cannot be compared stops the run (exceptional)
    Given a tree and a ref that does not exist, or a ref that shares no history with HEAD
    When the run happens with that ref
    Then it exits 2 and the message names the ref and says to fetch it
    And for the ref that does not exist git's own message follows

  @RT-11
  Scenario: [RT-11] a folder that is no git repository stops the run (exceptional)
    Given the files of a tree in a folder that is no git repository
    When the tool runs with "--base main"
    Then it exits 2 and the message names main and says to fetch it

  @RT-12
  Scenario: [RT-12] a malformed rows line on the base is reported with its base location (exceptional)
    Given a tree whose base rows file of core holds a second line that is not JSON, and a branch that repairs it
    When the run happens
    Then it exits 2 and the message holds "<the first 12 characters of the merge base>:ai-plans/rows/core.jsonl:2"

  @RT-13
  Scenario: [RT-13] the repository gate compares with origin/main and is never cached (valid)
    Given the repository
    When tools/project.json and nx.json are read
    Then the behaviour-coverage target runs the script with "--base origin/main"
    And nx.json keeps that target uncached

  @RT-14
  Scenario: [RT-14] the base is read at the same tree paths in any layout (invalid)
    Given a tree with another layout: an absolute rows path inside the repository with a "libs" packages root and its
      own allow-list, or packages directly at the repository root with "--packages-root .", or nested rows, allow-list
      and packages folders, or the rows folder reached through an alias of the repository root
    When the branch removes the only test title of a row and the tool runs with "--base main" and those options
    Then it exits 1 and names that row

  @RT-15
  Scenario: [RT-15] a ratchet path outside the repository has no base version (exceptional)
    Given a tree and a valid rows folder, allow-list and packages root outside it
    When the tool runs with "--base main" and one of "--rows", "--allow" or "--packages-root" pointing there
    Then it exits 2 and prints "--base: <option> <value> is outside the repository; it has no base version"

  @RT-16
  Scenario: [RT-16] only a title that is registered without a condition covers a row (invalid)
    Given a tree whose rows are covered on the base by plain "it" titles
    When the branch keeps each id only in one of these: an "it.skip" title, an "it.todo" title, a "test.skip.each"
      title, an "it" inside "describe.skip", an "it.skipIf(true)" title, an "it.runIf(false)" title, an
      "it.runIf(true)" title, an "it" inside "describe.skipIf(true)", an "it.fails" title, a table cell, a
      "describe" title, a plain string, a comment
    Then the run exits 1, prints "core: pending spec rows rose from 0 to 13 since main" and names all thirteen rows

  @RT-16
  Scenario: [RT-16] every unconditional way to register a title keeps the coverage (valid)
    Given a tree whose rows are covered on the base by plain "it" titles
    When the branch rewrites them as a "test" title, an "it.only" title, an "it.each(table)" title, a
      "test.concurrent" title, a template literal title with a substitution, and an "it" inside a "describe" and
      inside a "describe.each(table)"
    Then the run exits 0

  @RT-17
  Scenario: [RT-17] a symbolic link inside the repository is not a ratchet path (exceptional)
    Given a tree and a rows path that goes through a symbolic link: the base links it to the core rows and the branch
      retargets it to a folder without them, or the link exists only in the working tree, or only in the base because
      the branch put a real folder in its place, or only in the base for a folder above the rows folder
    When the tool runs with "--base main" and that rows path
    Then it exits 2 and prints "--base: --rows <value> goes through the symbolic link <component> (in the working tree
      or at the base); ratchet paths must be real paths inside the repository"

Unit tests are generated from this BDD description.
*/

import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { env } from 'node:process';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import {
  DEFAULT_ALLOW_FILE,
  DEFAULT_ENFORCED_FILE,
  DEFAULT_LEDGER,
  DEFAULT_PACKAGES_ROOT,
  DEFAULT_ROWS_DIR,
  main,
} from '../behaviour-coverage.ts';

interface Row {
  readonly id: string;
  readonly kind: 'spec' | 'open';
}

/** Where a tree keeps what the ratchet reads, relative to its root. */
interface Layout {
  readonly rows: string;
  readonly allow: string;
  readonly packages: string;
}

type Files = Readonly<Record<string, string>>;

interface TreeOptions {
  readonly rows: Readonly<Record<string, readonly Row[]>>;
  /** Spec files, relative to the packages root. */
  readonly specs?: Files;
  readonly allowed?: readonly string[];
  readonly layout?: Layout;
  /** Other files, relative to the root. */
  readonly extra?: Files;
  /** Symbolic links to folders: link path to relative target. */
  readonly links?: Files;
}

interface Output {
  readonly code: number;
  readonly text: string;
}

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../..');
const SHOWN_SHA_LENGTH = 12;
/** Git reads a repository, an index and configuration from variables with this prefix. */
const GIT_VARIABLE_PREFIX = 'GIT_';
const DEFAULT_LAYOUT: Layout = {
  rows: DEFAULT_ROWS_DIR,
  allow: DEFAULT_ALLOW_FILE,
  packages: DEFAULT_PACKAGES_ROOT,
};
const DEMO = 'B-core-demo';
const PENDING = 'B-core-pending';
const ADDED = 'B-core-added';
const CORE_ROWS = `${DEFAULT_ROWS_DIR}/core.jsonl`;
const DEMO_SPEC = 'core/test/demo.spec.ts';
const DEMO_SPEC_PATH = `${DEFAULT_PACKAGES_ROOT}/${DEMO_SPEC}`;
const NO_TEST = 'export {};\n';
/** The opening bracket is a unicode escape, so the file holds no literal bracketed id. */
const ESCAPED_TITLE = `it('\\u005b${DEMO}] checks the feature', () => {});\n`;
const LINK_MESSAGE =
  /goes through the symbolic link \S+ \(([^)]*)\); ratchet paths must be real paths inside the repository/;

/** Ids with the one line that mentions each of them without registering an unconditional test. */
const UNCREDITED: readonly (readonly [string, (id: string) => string])[] = [
  ['B-core-skip', (id) => `it.skip('[${id}] skipped', () => {});`],
  ['B-core-todo', (id) => `it.todo('[${id}] later');`],
  ['B-core-skip-each', (id) => `test.skip.each([[1]])('[${id}] %s', () => {});`],
  ['B-core-in-skip', (id) => `describe.skip('a', () => { it('[${id}] b', () => {}); });`],
  ['B-core-skip-if', (id) => `it.skipIf(true)('[${id}] conditional', () => {});`],
  ['B-core-run-if-false', (id) => `it.runIf(false)('[${id}] conditional', () => {});`],
  ['B-core-run-if-true', (id) => `it.runIf(true)('[${id}] conditional', () => {});`],
  [
    'B-core-in-skip-if',
    (id) => `describe.skipIf(true)('c', () => { it('[${id}] d', () => {}); });`,
  ],
  ['B-core-fails', (id) => `it.fails('[${id}] expected to fail', () => {});`],
  ['B-core-cell', (id) => `it.each([['[${id}]']])('row %s', () => {});`],
  ['B-core-suite', (id) => `describe('[${id}] group', () => { it('inner', () => {}); });`],
  ['B-core-string', (id) => `export const note = '[${id}]';`],
  ['B-core-comment', (id) => `// [${id}]`],
];

/** Ids with a line that registers an unconditional test titled with them. */
const CREDITED: readonly (readonly [string, (id: string) => string])[] = [
  ['B-core-test', (id) => `test('[${id}] a', () => {});`],
  ['B-core-only', (id) => `it.only('[${id}] b', () => {});`],
  ['B-core-each', (id) => `it.each([[1]])('[${id}] %s', () => {});`],
  ['B-core-concurrent', (id) => `test.concurrent('[${id}] c', async () => {});`],
  ['B-core-template', (id) => `it(\`case \${1} of [${id}]\`, () => {});`],
  ['B-core-in-describe', (id) => `describe('d', () => { it('[${id}] e', () => {}); });`],
  ['B-core-in-each', (id) => `describe.each([[1]])('f %s', () => { it('[${id}] g', () => {}); });`],
];

const tempDirs: string[] = [];
let logged: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `ratchet-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
}

function writeFiles(root: string, files: Files): void {
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}

function linkFolder(root: string, link: string, target: string): void {
  symlinkSync(target, path.join(root, link), 'dir');
}

function specRows(...ids: readonly string[]): readonly Row[] {
  return ids.map((id) => ({ id, kind: 'spec' }));
}

function rowLines(rows: readonly Row[]): string {
  return rows.map((row) => `${JSON.stringify(row)}\n`).join('');
}

function titled(...ids: readonly string[]): string {
  return ids.map((id) => `it('[${id}] checks the feature', () => {});\n`).join('');
}

function allowList(ids: readonly string[]): string {
  return JSON.stringify({ version: 1, rows: ids.map((id) => ({ id, reason: 'not built' })) });
}

function prefixed(folder: string, files: Files): Files {
  return Object.fromEntries(
    Object.entries(files).map(([file, content]) => [path.join(folder, file), content]),
  );
}

/** Every file of a tree; the ledger knows every row id the tree starts with. */
function treeFiles(options: TreeOptions): Files {
  const layout = options.layout ?? DEFAULT_LAYOUT;
  const rowFiles = Object.fromEntries(
    Object.entries(options.rows).map(([name, rows]) => [`${name}.jsonl`, rowLines(rows)]),
  );
  return {
    ...prefixed(layout.rows, rowFiles),
    ...prefixed(layout.packages, options.specs ?? {}),
    [layout.allow]: allowList(options.allowed ?? []),
    [DEFAULT_ENFORCED_FILE]: JSON.stringify({ packages: [] }),
    [DEFAULT_LEDGER]: rowLines(Object.values(options.rows).flat()),
    ...options.extra,
  };
}

/** A git repository holding the tree on `main`, left on the branch `work`. */
function makeTree(options: TreeOptions): string {
  const root = tempDir('tree');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 't@example.invalid');
  git(root, 'config', 'user.name', 't');
  git(root, 'config', 'commit.gpgsign', 'false');
  writeFiles(root, treeFiles(options));
  for (const [link, target] of Object.entries(options.links ?? {})) {
    linkFolder(root, link, target);
  }
  commitAll(root, 'base');
  git(root, 'switch', '-q', '-c', 'work');
  return root;
}

function commitAll(root: string, message: string): void {
  git(root, 'add', '--all');
  git(root, 'commit', '-q', '-m', message);
}

/** One core row, covered by one test. */
function coveredTree(file: string = DEMO_SPEC, content: string = titled(DEMO)): string {
  return makeTree({ rows: { core: specRows(DEMO) }, specs: { [file]: content } });
}

/** One covered and one pending core row. */
function pendingTree(): string {
  return makeTree({
    rows: { core: specRows(DEMO, PENDING) },
    specs: { [DEMO_SPEC]: titled(DEMO) },
  });
}

function mergeBaseOf(root: string): string {
  return git(root, 'merge-base', 'main', 'HEAD').slice(0, SHOWN_SHA_LENGTH);
}

async function run(root: string, extra: readonly string[] = [], ref = 'main'): Promise<Output> {
  logged = [];
  const code = await main(['--base', ref, ...extra], root);
  return { code, text: logged.join('\n') };
}

function expectCompared(result: Output, root: string): void {
  expect(result.text).toContain(`ratchet: compared with main at ${mergeBaseOf(root)}`);
  expect(result.code).toBe(0);
}

/** The ratchet failure of core, with the newly pending ids after "for:". */
function expectRise(result: Output, from: number, to: number, ids: readonly string[]): void {
  const head = `core: pending spec rows rose from ${String(from)} to ${String(to)} since main`;
  expect(result.text).toContain(head);
  const line = result.text.split('\n').find((entry) => entry.includes(head)) ?? '';
  expect(line).toContain('add a test titled [B-');
  const named = line.split('for:')[1] ?? '';
  for (const id of ids) {
    expect(named).toContain(id);
  }
  expect(result.code).toBe(1);
}

function isMessageList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

/** The "errors" list of a "--json" run, or none; the whole output must be one object. */
function jsonErrors(text: string): readonly string[] | undefined {
  const report: unknown = JSON.parse(text);
  expect(report).toHaveProperty('packages');
  if (typeof report !== 'object' || report === null || !('errors' in report)) {
    return undefined;
  }
  const errors: unknown = report.errors;
  if (!isMessageList(errors)) {
    throw new Error(`"errors" is not a list of messages: ${JSON.stringify(errors)}`);
  }
  return errors;
}

/** Rewrites a tree whose rows are all covered by plain titles into the given lines. */
async function rewritten(
  forms: readonly (readonly [string, (id: string) => string])[],
): Promise<{ readonly result: Output; readonly root: string; readonly ids: readonly string[] }> {
  const ids = forms.map(([id]) => id);
  const root = makeTree({
    rows: { core: specRows(...ids) },
    specs: { [DEMO_SPEC]: titled(...ids) },
  });
  writeFiles(root, { [DEMO_SPEC_PATH]: `${forms.map(([id, line]) => line(id)).join('\n')}\n` });
  return { result: await run(root), root, ids };
}

/** Fixtures and the ratchet see only their own repositories: no inherited git variable or caller config. */
function isolateGit(): void {
  for (const name of Object.keys(env).filter((key) => key.startsWith(GIT_VARIABLE_PREFIX))) {
    rs.stubEnv(name, undefined);
  }
  rs.stubEnv('GIT_CONFIG_GLOBAL', devNull);
  rs.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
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

describe('behaviour ratchet: the count of pending rows', () => {
  it('[RT-01] a tree with pending rows and no change passes and names the merge base (valid)', async () => {
    const root = pendingTree();
    expectCompared(await run(root), root);
  });

  it('[RT-01] a tree with pending rows and no change passes: the JSON report is one object (valid)', async () => {
    const result = await run(pendingTree(), ['--json']);
    expect(result.code).toBe(0);
    expect(jsonErrors(result.text)).toBeUndefined();
  });

  it('[RT-02] a mention is not coverage once the test title is gone: the JSON report holds it (invalid)', async () => {
    const root = coveredTree();
    writeFiles(root, { [DEMO_SPEC_PATH]: NO_TEST });
    const result = await run(root, ['--json']);
    expect(result.code).toBe(1);
    const rise = jsonErrors(result.text)?.find((message) =>
      message.includes('core: pending spec rows rose from 0 to 1 since main'),
    );
    expect(rise?.split('for:')[1]).toContain(DEMO);
  });

  it.each([
    ['a mention is left', DEMO_SPEC, titled(DEMO), `/*\n[${DEMO}] checks\n*/\n// [${DEMO}]\n`],
    ['the base title is escaped', DEMO_SPEC, ESCAPED_TITLE, NO_TEST],
    ['the file name is not ASCII', 'core/test/café.spec.ts', titled(DEMO), NO_TEST],
  ])(
    '[RT-02] a mention is not coverage once the test title is gone: %s (invalid)',
    async (_form, file, before, after) => {
      const root = coveredTree(file, before);
      writeFiles(root, { [`${DEFAULT_PACKAGES_ROOT}/${file}`]: after });
      expectRise(await run(root), 0, 1, [DEMO]);
    },
  );

  it.each([
    ['a new row', specRows(DEMO)],
    [
      'an open row that becomes a spec row',
      [...specRows(DEMO), { id: ADDED, kind: 'open' as const }],
    ],
  ])('[RT-03] a new spec row without a test is refused: %s (invalid)', async (_form, rows) => {
    const root = makeTree({ rows: { core: rows }, specs: { [DEMO_SPEC]: titled(DEMO) } });
    writeFiles(root, { [CORE_ROWS]: rowLines(specRows(DEMO, ADDED)) });
    expectRise(await run(root), 0, 1, [ADDED]);
  });

  it('[RT-04] the count is per package, so swapping one covered row for another passes (valid)', async () => {
    const root = pendingTree();
    writeFiles(root, { [DEMO_SPEC_PATH]: titled(PENDING) });
    expectCompared(await run(root), root);
  });

  it('[RT-05] covering a pending row passes and the report shows it (valid)', async () => {
    const root = pendingTree();
    writeFiles(root, { [DEMO_SPEC_PATH]: titled(DEMO, PENDING) });
    const result = await run(root);
    expect(result.text).toContain('core: 2/2 spec rows covered');
    expectCompared(result, root);
  });

  it('[RT-06] the first rows file of a package sets its own start (valid)', async () => {
    const root = pendingTree();
    writeFiles(root, { [`${DEFAULT_ROWS_DIR}/wire.jsonl`]: rowLines(specRows('B-wire-new')) });
    expectCompared(await run(root), root);
  });

  it.each([
    ['removed', ''],
    ['renamed', `${DEFAULT_ROWS_DIR}/kernel.jsonl`],
  ])('[RT-07] a rows file of the base cannot disappear: %s (invalid)', async (_how, target) => {
    const root = pendingTree();
    if (target === '') {
      unlinkSync(path.join(root, CORE_ROWS));
    } else {
      renameSync(path.join(root, CORE_ROWS), path.join(root, target));
    }
    const result = await run(root);
    expect(result.text).toContain('core: rows file of the base is missing');
    expect(result.code).toBe(1);
  });

  it('[RT-08] dropping an allow-list entry without a test is refused (invalid)', async () => {
    const root = makeTree({
      rows: { core: specRows(DEMO, PENDING) },
      specs: { [DEMO_SPEC]: titled(DEMO) },
      allowed: [PENDING],
    });
    writeFiles(root, { [DEFAULT_ALLOW_FILE]: allowList([]) });
    expectRise(await run(root), 0, 1, [PENDING]);
  });

  it('[RT-09] coverage that landed on main after the branch forked is not blamed on the branch (valid)', async () => {
    const root = pendingTree();
    git(root, 'switch', '-q', 'main');
    writeFiles(root, { [DEMO_SPEC_PATH]: titled(DEMO, PENDING) });
    commitAll(root, 'main moves');
    const tip = git(root, 'rev-parse', 'HEAD').slice(0, SHOWN_SHA_LENGTH);
    git(root, 'switch', '-q', 'work');
    const result = await run(root);
    expect(result.text).not.toContain(tip);
    expectCompared(result, root);
  });

  it('[RT-16] only a title that is registered without a condition covers a row (invalid)', async () => {
    const { result, ids } = await rewritten(UNCREDITED);
    expectRise(result, 0, ids.length, ids);
  });

  it('[RT-16] every unconditional way to register a title keeps the coverage (valid)', async () => {
    const { result, root } = await rewritten(CREDITED);
    expectCompared(result, root);
  });
});

describe('behaviour ratchet: reading the base', () => {
  it('[RT-10] a base that cannot be compared stops the run: a ref that does not exist (exceptional)', async () => {
    const result = await run(pendingTree(), [], 'no-such-ref');
    const [head, gitMessage] = result.text.split('(git fetch origin main)');
    expect(head).toContain('--base no-such-ref: no merge base with HEAD; fetch the ref first');
    expect(gitMessage).toContain('no-such-ref');
    expect(result.code).toBe(2);
  });

  it('[RT-10] a base that cannot be compared stops the run: no shared history (exceptional)', async () => {
    const root = pendingTree();
    git(root, 'branch', 'stranger', git(root, 'commit-tree', 'HEAD^{tree}', '-m', 'unrelated'));
    const result = await run(root, [], 'stranger');
    expect(result.text).toContain(
      '--base stranger: no merge base with HEAD; fetch the ref first (git fetch origin main)',
    );
    expect(result.code).toBe(2);
  });

  it('[RT-11] a folder that is no git repository stops the run (exceptional)', async () => {
    const root = tempDir('plain');
    writeFiles(root, treeFiles({ rows: { core: specRows(DEMO) } }));
    const result = await run(root);
    expect(result.text).toContain(
      '--base main: no merge base with HEAD; fetch the ref first (git fetch origin main)',
    );
    expect(result.code).toBe(2);
  });

  it('[RT-12] a malformed rows line on the base is reported with its base location (exceptional)', async () => {
    const good = rowLines(specRows(DEMO));
    const root = makeTree({
      rows: { core: specRows(DEMO) },
      extra: { [CORE_ROWS]: `${good}{ not json\n` },
    });
    writeFiles(root, { [CORE_ROWS]: good });
    const result = await run(root);
    expect(result.text).toContain(`${mergeBaseOf(root)}:${CORE_ROWS}:2`);
    expect(result.code).toBe(2);
  });

  it('[RT-13] the repository gate compares with origin/main and is never cached (valid)', () => {
    const read = (file: string): unknown =>
      JSON.parse(readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8'));
    expect(read('tools/project.json')).toMatchObject({
      targets: {
        'behaviour-coverage': {
          options: { command: 'node tools/scripts/behaviour-coverage.ts --base origin/main' },
        },
      },
    });
    expect(read('nx.json')).toMatchObject({
      targetDefaults: { 'behaviour-coverage': { cache: false } },
    });
  });
});

/** Removes the only covering title of a tree with this layout and runs with these options. */
async function uncovered(
  layout: Layout,
  args: (root: string) => readonly string[],
): Promise<Output> {
  const root = makeTree({
    rows: { core: specRows(DEMO) },
    specs: { [DEMO_SPEC]: titled(DEMO) },
    layout,
  });
  writeFiles(root, { [path.join(layout.packages, DEMO_SPEC)]: NO_TEST });
  return run(root, args(root));
}

function relativeArgs(layout: Layout): readonly string[] {
  return ['--rows', layout.rows, '--allow', layout.allow, '--packages-root', layout.packages];
}

const LIBS: Layout = { rows: 'plans/rows', allow: 'plans/allow.json', packages: 'libs' };
const AT_ROOT: Layout = { rows: 'rows', allow: 'allow.json', packages: '.' };
const NESTED: Layout = {
  rows: 'plans/behaviour/rows',
  allow: 'plans/behaviour/allow.json',
  packages: 'code/libs',
};

describe('behaviour ratchet: configured paths', () => {
  it.each([
    [
      'an absolute rows path and a libs folder',
      LIBS,
      (root: string) => relativeArgs({ ...LIBS, rows: path.join(root, LIBS.rows) }),
    ],
    ['packages at the repository root', AT_ROOT, () => relativeArgs(AT_ROOT)],
    ['nested folders', NESTED, () => relativeArgs(NESTED)],
    [
      'an alias of the repository root',
      DEFAULT_LAYOUT,
      (root: string) => {
        const holder = tempDir('alias');
        linkFolder(holder, 'repository', root);
        return ['--rows', path.join(holder, 'repository', DEFAULT_ROWS_DIR)];
      },
    ],
  ])(
    '[RT-14] the base is read at the same tree paths in any layout: %s (invalid)',
    async (_what, layout, args) => {
      expectRise(await uncovered(layout, args), 0, 1, [DEMO]);
    },
  );

  it.each([
    ['--rows', 'rows'],
    ['--allow', 'allow.json'],
    ['--packages-root', 'packages'],
  ])(
    '[RT-15] a ratchet path outside the repository has no base version: %s (exceptional)',
    async (option, file) => {
      const outside = tempDir('outside');
      const layout: Layout = { rows: 'rows', allow: 'allow.json', packages: 'packages' };
      writeFiles(
        outside,
        treeFiles({ rows: { core: specRows(DEMO) }, specs: { [DEMO_SPEC]: titled(DEMO) }, layout }),
      );
      const value = path.join(outside, file);
      const result = await run(coveredTree(), [option, value]);
      expect(result.text).toContain(
        `--base: ${option} ${value} is outside the repository; it has no base version`,
      );
      expect(result.code).toBe(2);
    },
  );
});

const OLD_LAYOUT: Layout = { ...DEFAULT_LAYOUT, rows: 'old/rows' };
const OLD_ROWS = rowLines(specRows(DEMO));

function linkTree(links: Files): string {
  return makeTree({
    rows: { core: specRows(DEMO) },
    specs: { [DEMO_SPEC]: titled(DEMO) },
    layout: OLD_LAYOUT,
    extra: { 'new/rows/README.md': 'no rows here\n' },
    links,
  });
}

/** Puts a real folder with the core rows where the base has a link. */
function replaceLink(root: string, link: string, rowsFile: string): void {
  unlinkSync(path.join(root, link));
  writeFiles(root, { [rowsFile]: OLD_ROWS });
}

interface LinkCase {
  readonly value: string;
  readonly component: string;
  readonly sides: readonly string[];
  readonly arrange: () => string;
}

const LINK_CASES: readonly (readonly [string, LinkCase])[] = [
  [
    'the branch retargets it',
    {
      value: 'rows-link',
      component: 'rows-link',
      sides: ['in the working tree', 'at the base'],
      arrange: () => {
        const root = linkTree({ 'rows-link': 'old/rows' });
        unlinkSync(path.join(root, 'rows-link'));
        linkFolder(root, 'rows-link', 'new/rows');
        return root;
      },
    },
  ],
  [
    'it is only in the working tree',
    {
      value: 'rows-link',
      component: 'rows-link',
      sides: ['in the working tree'],
      arrange: () => {
        const root = linkTree({});
        linkFolder(root, 'rows-link', 'old/rows');
        return root;
      },
    },
  ],
  [
    'it is only at the base',
    {
      value: 'rows-link',
      component: 'rows-link',
      sides: ['at the base'],
      arrange: () => {
        const root = linkTree({ 'rows-link': 'old/rows' });
        replaceLink(root, 'rows-link', 'rows-link/core.jsonl');
        return root;
      },
    },
  ],
  [
    'a folder above the rows folder is a link at the base',
    {
      value: 'holder/rows',
      component: 'holder',
      sides: ['at the base'],
      arrange: () => {
        const root = linkTree({ holder: 'old' });
        replaceLink(root, 'holder', 'holder/rows/core.jsonl');
        return root;
      },
    },
  ],
];

describe('behaviour ratchet: symbolic links', () => {
  it.each(LINK_CASES)(
    '[RT-17] a symbolic link inside the repository is not a ratchet path: %s (exceptional)',
    async (_what, { value, component, sides, arrange }) => {
      const result = await run(arrange(), ['--rows', value]);
      expect(result.text).toContain(
        `--base: --rows ${value} goes through the symbolic link ${component} (`,
      );
      expect(sides).toContain(LINK_MESSAGE.exec(result.text)?.[1]);
      expect(result.code).toBe(2);
    },
  );
});
