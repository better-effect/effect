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

interface Layout {
  readonly rows: string;
  readonly allow: string;
  readonly packages: string;
}

type Files = Readonly<Record<string, string>>;

interface TreeOptions {
  readonly rows: Readonly<Record<string, readonly Row[]>>;
  readonly specs?: Files;
  readonly allowed?: readonly string[];
  readonly layout?: Layout;
  readonly extra?: Files;
  readonly links?: Files;
}

interface Output {
  readonly code: number;
  readonly text: string;
}

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../..');
const SHOWN_SHA_LENGTH = 12;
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
const ESCAPED_TITLE = `it('\\u005b${DEMO}] checks the feature', () => {});\n`;
const LINK_MESSAGE =
  /goes through the symbolic link \S+ \(([^)]*)\); ratchet paths must be real paths inside the repository/;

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

function coveredTree(file: string = DEMO_SPEC, content: string = titled(DEMO)): string {
  return makeTree({ rows: { core: specRows(DEMO) }, specs: { [file]: content } });
}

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

function moveBehindLink(root: string, from: string, to: string, type: 'dir' | 'file'): void {
  mkdirSync(path.dirname(path.join(root, to)), { recursive: true });
  renameSync(path.join(root, from), path.join(root, to));
  symlinkSync(
    path.relative(path.dirname(path.join(root, from)), path.join(root, to)),
    path.join(root, from),
    type,
  );
}

describe('behaviour ratchet: symbolic links', () => {
  it('[RT-02] [regression] a covering title behind a linked test folder gives no credit (invalid)', async () => {
    const root = coveredTree();
    moveBehindLink(root, `${DEFAULT_PACKAGES_ROOT}/core/test`, 'elsewhere/core-test', 'dir');
    expectRise(await run(root), 0, 1, [DEMO]);
  });

  it('[RT-07] [regression] a rows file replaced by a link to a copy counts as missing (invalid)', async () => {
    const root = pendingTree();
    moveBehindLink(root, CORE_ROWS, 'elsewhere/core.jsonl', 'file');
    const result = await run(root);
    expect(result.text).toContain('core: rows file of the base is missing');
    expect(result.code).toBe(1);
  });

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
