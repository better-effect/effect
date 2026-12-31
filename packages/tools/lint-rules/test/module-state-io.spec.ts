import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { panic, unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { isFunction, isRecord, propertyOf } from '@better-effect/kernel/guards';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import type { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { assertOk } from '../../../kernel/test/support/outcomes.ts';

const IO_PATH = path.resolve(import.meta.dirname, '../src/airlocks/module-state-io.ts');
const GLOB = 'packages/*/src/**/*.ts';
const DEFAULT_ROOT = 'default-root';
const PARSE_ONLY: readonly Linter.Config[] = [
  { files: [GLOB], languageOptions: { parser: tseslint.parser } },
];
const VAR_FIXER: readonly Linter.Config[] = [
  ...PARSE_ONLY,
  { files: [GLOB], rules: { 'no-var': 'error' } },
];
const ONE = 'packages/alpha/src/one.ts';
const TWO = 'packages/alpha/src/two.ts';

interface ModuleStateIo {
  readonly lintFiles: (
    root: string,
    config: readonly Linter.Config[],
    patterns: string | readonly string[],
    fix?: ESLint.Options['fix'],
  ) => Promise<Result<readonly ESLint.LintResult[], ScriptIoError>>;
  readonly readFlags: (
    args: readonly string[],
    defaultRoot: string,
  ) => Promise<
    Result<
      {
        readonly root: string;
        readonly fix: boolean;
        readonly files: readonly string[];
        readonly plugin: string | undefined;
        readonly glob: string | undefined;
        readonly ignores: readonly string[];
        readonly publicExports: string | undefined;
      },
      ScriptIoError
    >
  >;
  readonly loadPublicExports: (
    file: string,
    root: string,
  ) => Promise<Result<Readonly<Record<string, readonly string[]>>, ScriptIoError>>;
  readonly loadPlugin: (file: string) => Promise<Result<unknown, ScriptIoError>>;
  readonly writeFixes: (
    results: readonly ESLint.LintResult[],
  ) => Promise<Result<void, ScriptIoError>>;
}

function isModuleStateIo(value: unknown): value is ModuleStateIo {
  return (
    propertyOf(value, 'lintFiles', isFunction) !== undefined &&
    propertyOf(value, 'readFlags', isFunction) !== undefined &&
    propertyOf(value, 'loadPlugin', isFunction) !== undefined &&
    propertyOf(value, 'writeFixes', isFunction) !== undefined &&
    propertyOf(value, 'loadPublicExports', isFunction) !== undefined
  );
}

async function loadIo(): Promise<ModuleStateIo> {
  const loaded: unknown = await import(pathToFileURL(IO_PATH).href);
  return isModuleStateIo(loaded)
    ? loaded
    : unreachable(
        `${IO_PATH} does not export lintFiles, readFlags, loadPlugin, writeFixes and loadPublicExports`,
      );
}

function failureOf<A>(result: Result<A, ScriptIoError>): string {
  return result.kind === 'failure' ? `${result.error.name}: ${result.error.message}` : result.kind;
}

let root = '';

function write(relative: string): void {
  const target = path.join(root, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, 'export const value = 1;\n');
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'module-state-io-'));
});
afterEach(() => {
  rs.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

function writeSource(relative: string, content: string): string {
  const target = path.join(root, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
  return target;
}

function unusedResult(filePath: string, output: string): ESLint.LintResult {
  return {
    filePath,
    messages: [],
    suppressedMessages: [],
    errorCount: 0,
    fatalErrorCount: 0,
    warningCount: 0,
    fixableErrorCount: 0,
    fixableWarningCount: 0,
    usedDeprecatedRules: [],
    output,
  };
}

describe('module-state airlocks', () => {
  it('[MSI-01] lintFiles returns one result per file of the tree (valid)', async () => {
    const { lintFiles } = await loadIo();
    write('packages/alpha/src/one.ts');
    write('packages/beta/src/deep/two.ts');
    const results = assertOk(await lintFiles(root, PARSE_ONLY, GLOB));
    expect(results.map((result) => path.relative(root, result.filePath)).toSorted()).toStrictEqual([
      path.join('packages', 'alpha', 'src', 'one.ts'),
      path.join('packages', 'beta', 'src', 'deep', 'two.ts'),
    ]);
  });

  it('[MSI-02] a tree with nothing to read fails with the glob and the root (invalid)', async () => {
    const { lintFiles } = await loadIo();
    expect(failureOf(await lintFiles(root, PARSE_ONLY, GLOB))).toBe(
      `ScriptIoError: no file to read: ${GLOB} below ${root}`,
    );
  });

  it('[MSI-03] a pattern whose files are all ignored gives the same message (invalid)', async () => {
    const { lintFiles } = await loadIo();
    write('packages/alpha/src/one.ts');
    const config: readonly Linter.Config[] = [{ ignores: ['**/*.ts'] }, ...PARSE_ONLY];
    expect(failureOf(await lintFiles(root, config, GLOB))).toBe(
      `ScriptIoError: no file to read: ${GLOB} below ${root}`,
    );
  });

  it('[MSI-04] an ESLint failure of another kind gives its own message, not a rejection (exceptional)', async () => {
    const { lintFiles } = await loadIo();
    write('packages/alpha/src/one.ts');
    const config: readonly Linter.Config[] = [
      ...PARSE_ONLY,
      { files: [GLOB], rules: { 'missing-plugin/some-rule': 'warn' } },
    ];
    const text = failureOf(await lintFiles(root, config, GLOB));
    expect(text).toMatch(/^ScriptIoError: .*missing-plugin/);
    expect(text).not.toContain('no file to read');
  });

  it('[MSI-05] readFlags gives the root of --root, and the default root without it (valid)', async () => {
    const { readFlags } = await loadIo();
    expect(assertOk(await readFlags(['--root', root], DEFAULT_ROOT))).toStrictEqual({
      root,
      fix: false,
      files: [],
      plugin: undefined,
      glob: undefined,
      ignores: [],
      publicExports: undefined,
    });
    expect(assertOk(await readFlags([], DEFAULT_ROOT))).toStrictEqual({
      root: DEFAULT_ROOT,
      fix: false,
      files: [],
      plugin: undefined,
      glob: undefined,
      ignores: [],
      publicExports: undefined,
    });
    expect(assertOk(await readFlags(['--fix', 'a.ts', 'b.ts'], DEFAULT_ROOT))).toStrictEqual({
      root: DEFAULT_ROOT,
      fix: true,
      files: ['a.ts', 'b.ts'],
      plugin: undefined,
      glob: undefined,
      ignores: [],
      publicExports: undefined,
    });
    expect(assertOk(await readFlags(['--root', root, '--fix'], DEFAULT_ROOT))).toStrictEqual({
      root,
      fix: true,
      files: [],
      plugin: undefined,
      glob: undefined,
      ignores: [],
      publicExports: undefined,
    });
    expect(assertOk(await readFlags(['a.ts'], DEFAULT_ROOT))).toStrictEqual({
      root: DEFAULT_ROOT,
      fix: false,
      files: ['a.ts'],
      plugin: undefined,
      glob: undefined,
      ignores: [],
      publicExports: undefined,
    });
  });

  it('[MSI-06] an unknown option fails with the node:util text (invalid)', async () => {
    const { readFlags } = await loadIo();
    expect(failureOf(await readFlags(['--bogus'], DEFAULT_ROOT))).toMatch(
      /^ScriptIoError: Unknown option '--bogus'/,
    );
  });

  it('[MSI-07] --root without a value fails with the node:util text (invalid)', async () => {
    const { readFlags } = await loadIo();
    expect(failureOf(await readFlags(['--root'], DEFAULT_ROOT))).toBe(
      "ScriptIoError: Option '--root <value>' argument missing",
    );
  });

  it('[MSI-08] a failing call settles at once: no rejection, no retry timer (exceptional)', async () => {
    const { lintFiles, readFlags } = await loadIo();
    rs.useFakeTimers();
    const unreadable = await lintFiles(root, PARSE_ONLY, GLOB);
    const unknown = await readFlags(['--bogus'], DEFAULT_ROOT);
    expect([unreadable.kind, unknown.kind]).toStrictEqual(['failure', 'failure']);
    expect(rs.getTimerCount()).toBe(0);
  });

  it('[MSI-09] writeFixes rewrites a file whose result holds a fix, and lintFiles alone writes nothing (valid)', async () => {
    const { lintFiles, writeFixes } = await loadIo();
    const target = writeSource(ONE, 'var value = 1;\n');
    const results = assertOk(await lintFiles(root, VAR_FIXER, GLOB, true));
    expect(readFileSync(target, 'utf8')).toBe('var value = 1;\n');
    const written = await writeFixes(results);
    expect(written.kind).toBe('ok');
    expect(readFileSync(target, 'utf8')).toBe('let value = 1;\n');
  });

  it('[MSI-10] lintFiles with two missing patterns fails and names both (invalid)', async () => {
    const { lintFiles } = await loadIo();
    write('packages/alpha/src/other.ts');
    expect(failureOf(await lintFiles(root, PARSE_ONLY, [ONE, TWO]))).toBe(
      `ScriptIoError: no file to read: ${ONE}, ${TWO} below ${root}`,
    );
  });

  it('[MSI-11] writeFixes on a result whose path is a directory is a failure, not a rejection (exceptional)', async () => {
    const { writeFixes } = await loadIo();
    const outcome = await writeFixes([unusedResult(root, 'let value = 1;\n')]);
    expect(failureOf(outcome)).toMatch(/^ScriptIoError: /);
  });

  it('[MSI-12] readFlags gives the plugin, the glob and each --ignore in order (valid)', async () => {
    const { readFlags } = await loadIo();
    const args = ['--plugin', 'p.ts', '--glob', 'a/*.ts', '--ignore', 'b', '--ignore', 'a'];
    expect(assertOk(await readFlags(args, DEFAULT_ROOT))).toStrictEqual({
      root: DEFAULT_ROOT,
      fix: false,
      files: [],
      plugin: 'p.ts',
      glob: 'a/*.ts',
      ignores: ['b', 'a'],
      publicExports: undefined,
    });
  });

  it('[MSI-13] loadPlugin gives the default export, and a missing file or a module that throws is a failure, not a rejection (valid, exceptional)', async () => {
    const { loadPlugin } = await loadIo();
    const plugin = writeSource('plugin.mjs', 'export default { rules: {} };\n');
    const broken = writeSource('broken.mjs', "throw new Error('broken plugin');\n");
    const missing = failureOf(await loadPlugin(path.join(root, 'missing.mjs')));
    expect(assertOk(await loadPlugin(plugin))).toStrictEqual({ rules: {} });
    expect(missing).toMatch(/^ScriptIoError: could not load the plugin .+missing\.mjs: /u);
    expect(failureOf(await loadPlugin(broken))).toBe(
      `ScriptIoError: could not load the plugin ${broken}: broken plugin`,
    );
  });

  it('[MSI-14] an error whose messageTemplate getter throws is returned as a defect with that getter error (exceptional)', async () => {
    const { lintFiles } = await loadIo();
    const getterError = new Error('messageTemplate getter');
    const thrown = Object.defineProperty(new Error('rule error'), 'messageTemplate', {
      get: () => panic(getterError),
    });
    const config: readonly Linter.Config[] = [
      ...PARSE_ONLY,
      {
        files: [GLOB],
        plugins: {
          local: {
            rules: {
              'throws-template': {
                meta: { type: 'problem', schema: [], messages: { found: 'found' } },
                create: () => ({
                  Program: () => panic(thrown),
                }),
              },
            },
          },
        },
        rules: { 'local/throws-template': 'error' },
      },
    ];
    write(ONE);
    const result = await lintFiles(root, config, GLOB);
    expect(result).toMatchObject({ kind: 'defect', defect: getterError });
  });

  it('[MSI-4590-1] loadPublicExports gives one copy of a plain record, read once, and readFlags gives the flag (valid)', async () => {
    const { loadPublicExports, readFlags } = await loadIo();
    const reader = writeSource(
      'reader.mjs',
      [
        'export const calls = [];',
        "export const list = ['one', 'two'];",
        'export const publicExportsOf = (root) => {',
        '  calls.push(root);',
        "  return { get 'a.ts'() { calls.push('a.ts'); return list; }, 'b.ts': [] };",
        '};',
      ].join('\n'),
    );
    const names = assertOk(await loadPublicExports(reader, root));
    const loaded: unknown = await import(pathToFileURL(reader).href);
    const module = isRecord(loaded) ? loaded : unreachable(`${reader} did not load`);
    expect(Object.entries(names)).toStrictEqual([
      ['a.ts', ['one', 'two']],
      ['b.ts', []],
    ]);
    expect(module['calls']).toStrictEqual([root, 'a.ts']);
    expect(module['list']).toStrictEqual(['one', 'two']);
    expect(names['a.ts']).not.toBe(module['list']);
    const others: readonly (readonly [name: string, made: string, entries: readonly unknown[]])[] =
      [
        ['empty.mjs', '({})', []],
        [
          'bare.mjs',
          "Object.assign(Object.create(null), { 'a.ts': ['one'] })",
          [['a.ts', ['one']]],
        ],
        ['proxy.mjs', "new Proxy({ 'a.ts': ['one'] }, {})", [['a.ts', ['one']]]],
      ];
    for (const [name, made, entries] of others) {
      const file = writeSource(name, `export const publicExportsOf = () => ${made};\n`);
      expect(Object.entries(assertOk(await loadPublicExports(file, root))), name).toStrictEqual(
        entries,
      );
    }
    const flags = assertOk(await readFlags(['--public-exports', 'p.ts'], DEFAULT_ROOT));
    expect(flags.publicExports).toBe('p.ts');
  });

  it('[MSI-4590-2] each bad reader of the public exports is a failure that names the file and the cause (invalid)', async () => {
    const { loadPublicExports } = await loadIo();
    const gives = (made: string): string => `export const publicExportsOf = () => ${made};\n`;
    const readers: readonly (readonly [source: string, reason: string])[] = [
      ['export const other = 1;\n', 'it exports no function publicExportsOf'],
      ["export const publicExportsOf = 'x';\n", 'it exports no function publicExportsOf'],
      ["throw new Error('broken reader');\n", 'broken reader'],
      ["export const publicExportsOf = () => { throw new Error('call'); };\n", 'call'],
      [gives('null'), 'publicExportsOf gave null, not a plain record'],
      [gives('[]'), 'publicExportsOf gave [], not a plain record'],
      [
        gives("new Map([['a.ts', []]])"),
        "publicExportsOf gave Map(1) { 'a.ts' => [] }, not a plain record",
      ],
      [gives("({ get 'a.ts'() { throw new Error('entry'); } })"), 'entry'],
      [gives("new Proxy({}, { ownKeys() { throw new Error('trap'); } })"), 'trap'],
      [gives("({ 'a.ts': 'one' })"), "publicExportsOf gave 'one', not a list of names for a.ts"],
      [
        gives("({ 'a.ts': ['one', 2] })"),
        "publicExportsOf gave [ 'one', 2 ], not a list of names for a.ts",
      ],
    ];
    for (const [index, [source, reason]] of readers.entries()) {
      const file = writeSource(`reader-${String(index)}.mjs`, source);
      expect(failureOf(await loadPublicExports(file, root)), source).toBe(
        `ScriptIoError: could not read the public exports with ${file}: ${reason}`,
      );
    }
  });
});
