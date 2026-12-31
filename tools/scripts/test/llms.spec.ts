import {
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { panic, settleSync } from '@better-effect/kernel';
import {
  FACTORY_LINES,
  TYPE_WILDCARD_ROUTES,
  VALUE_WILDCARD_ROUTES,
} from './support/lint-api-spec-helpers.ts';
import { pagePathsOf } from '../changed-lint-pages.ts';
import { SOURCE_CONDITION } from '@better-effect/tools-lint-api';
import type { ApiEntry } from '@better-effect/tools-lint-api';
import { ManifestError, buildManifest, main, renderLlms, renderNameTable } from '../llms.ts';
import { baseCompilerOptions, programOf } from '@better-effect/tools-io/typescript-source';
import type { ApiManifest, ManifestExport } from '../llms.ts';
import { entriesOk } from './support/lint-api-entries.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import type { FixturePackage } from '@better-effect/tools-test-support/lint-api-root';
import { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const GUIDE = 'docs/agent-guide/llms-migration.txt';
const CHILD_TIMEOUT_MS = 30_000;
const LOAD_VALUES = [
  'const [url, names] = [process.argv[1], JSON.parse(process.argv[2])];',
  'const loaded = await import(url);',
  'process.stdout.write(JSON.stringify(names.map((name) => JSON.stringify(loaded[name]) ?? null)));',
].join('\n');
const GUIDE_TEXT = '# Migrating\r\nkeep every byte: é\n';
const RELEASE_FILES = [
  'anti-hallucination-table.md',
  'api-manifest.json',
  'llms-migration.txt',
  'llms.txt',
];
const DEFAULT_OUT = 'dist/llms';
const KERNEL = '@better-effect/kernel';
const KERNEL_SOURCE = 'export const DEFAULT_HOOKS = { run: (): number => 1 };\n';
const NO_LISTED_PACKAGE = `llms: no published package is left to list; the internal packages (${KERNEL}) are left out`;
const SUMMARY =
  'Typed errors, typed dependencies, structured concurrency and cancellation on native async/await.';
const NOTE =
  'note: @better-effect/alpha DEFAULT_HOOKS has no static value; the manifest marks it computed';
const GUIDE_MISSING = `${GUIDE} not found: llms.txt links to it`;
const VERSION_CLASH =
  'published packages have different versions: @better-effect/alpha 0.1.0, @better-effect/beta 0.2.0; one release has one version (Q93.2)';
const BAD_VERSIONS: readonly (readonly [string, string | undefined, string])[] = [
  ['without a version', undefined, 'none'],
  ['at ""', '', '""'],
  ['at "1.0"', '1.0', '"1.0"'],
  ['at "00.1.0"', '00.1.0', '"00.1.0"'],
  ['at "0.1.0-alpha.03"', '0.1.0-alpha.03', '"0.1.0-alpha.03"'],
];

const MAIN_DECLARATIONS: readonly string[] = [
  'export class Late extends Error {}',
  "export type { Example } from './errors.ts';",
  '/** Runs it. Then more. */\nexport function retry(): number {\n  return 1;\n}',
  '/** Tries. */\nexport const RETRY_TIMES = 3;',
  "export const DEFAULTS = { times: 3, label: 'x' } as const;",
  'export const handler: () => number = retry;',
  'export interface Options {\n  readonly times: number;\n}',
  "export type Mode = 'a' | 'b';",
];

const SHADOW = [
  'const Object = { freeze: (value: { readonly size: number }) => ({ size: value.size * 2 }) };',
  'export const DOUBLED = Object.freeze({ size: 3 });',
  '',
].join('\n');

const LOCAL_PROXY = [
  'const Proxy = class {',
  '  readonly size = 4;',
  '  constructor(_target: object, _handler: object) {}',
  '};',
  'export const FAKE = new Proxy({ size: 1 }, { set: (): boolean => false });',
  '',
].join('\n');

const valueIndex = (limit: number): string =>
  [
    'const BASE = { start: 2 } as const;',
    'const WRITES = { set: (): boolean => false };',
    `export const LIMITS: { readonly size: number } = Object.freeze({ size: ${String(limit)} });`,
    'export const STEPS = [...[1, 2], BASE.start, -1] satisfies readonly number[];',
    'export const SEALED = new Proxy(Object.freeze({ size: 1 }), WRITES);',
    'export const VIEW = new Proxy({ size: 1 }, { get: (): number => 2 });',
    'export const DEFAULT_HOOKS = { run: (): number => 1 };',
    'export const STAMP = Date.now();',
    "export { DOUBLED } from './shadow.ts';",
    "export { FAKE } from './proxy.ts';",
    '',
  ].join('\n');

const EXAMPLE: ApiManifest = {
  format: 1,
  release: '0.1.0',
  packages: [
    {
      name: '@better-effect/alpha',
      version: '0.1.0',
      description: 'Alpha tools.',
      entries: [
        { subpath: '.', exports: [{ name: 'retry', kind: 'function', summary: 'Runs it.' }] },
        { subpath: './extra', exports: [{ name: 'Extra', kind: 'class', summary: '' }] },
      ],
    },
    {
      name: '@better-effect/beta',
      version: '0.1.0',
      description: '',
      entries: [{ subpath: '.', exports: [{ name: 'Mode', kind: 'type', summary: '' }] }],
    },
  ],
};

const EXAMPLE_TEXT = `# better-effect

> ${SUMMARY} Release 0.1.0.

Every package is published under \`@better-effect/*\` and shares one version. \`api-manifest.json\` next to this file lists every export as JSON, with the value of each constant.

**@better-effect/alpha**: Alpha tools.

- \`retry\` (function): Runs it.
- \`Extra\` (class, from \`@better-effect/alpha/extra\`)

**@better-effect/beta**

- \`Mode\` (type)

## Optional

- [Migrating from Effect](llms-migration.txt): the upgrade and check commands, their exit codes and the migrate-from-effect rules
`;

const TABLE_EXAMPLE: ApiManifest = {
  ...EXAMPLE,
  packages: [
    ...EXAMPLE.packages,
    {
      name: '@better-effect/aaa',
      version: '0.1.0',
      description: '',
      entries: [
        {
          subpath: '.',
          exports: [
            { name: 'all', kind: 'function', summary: 'Waits for each one.' },
            { name: 'retry', kind: 'type', summary: '' },
          ],
        },
      ],
    },
  ],
};

const TABLE_TEXT = `# Anti-hallucination table

Every public name of release 0.1.0, generated from \`api-manifest.json\`. A name that is not in this table is not an export of this release: do not import it.

| Name | Kind | Import from |
| --- | --- | --- |
| \`Extra\` | class | \`@better-effect/alpha/extra\` |
| \`Mode\` | type | \`@better-effect/beta\` |
| \`all\` | function | \`@better-effect/aaa\` |
| \`retry\` | type | \`@better-effect/aaa\` |
| \`retry\` | function | \`@better-effect/alpha\` |
`;

const tempDirs: string[] = [];

afterEach(() => {
  removeFixtureRoots();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  rs.restoreAllMocks();
});

function readRecord(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isRecord(parsed)) return panic(new TypeError(`${file} is not a JSON object`));
  return parsed;
}

function outFolder(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'llms-out-'));
  tempDirs.push(dir);
  return path.join(dir, 'out');
}

function versioned(source: string, version: string | undefined): FixturePackage {
  return { files: { 'src/index.ts': source }, fields: version === undefined ? {} : { version } };
}

const ONE = 'export function one(): number {\n  return 1;\n}\n';

function alphaAt(version: string | undefined): string {
  return createFixtureRoot({ alpha: versioned(ONE, version) });
}

function clashRoot(): string {
  return createFixtureRoot({ alpha: versioned(ONE, '0.1.0'), beta: versioned(ONE, '0.2.0') });
}

function mainRoot(declarations: readonly string[] = MAIN_DECLARATIONS): string {
  return createFixtureRoot({
    alpha: {
      files: {
        'src/index.ts': `${declarations.join('\n')}\n`,
        'src/errors.ts': 'export class Example extends Error {}\n',
      },
      fields: { version: '0.1.0', description: 'Alpha tools.' },
    },
  });
}

function writeGuide(root: string): string {
  mkdirSync(path.join(root, path.dirname(GUIDE)), { recursive: true });
  writeFileSync(path.join(root, GUIDE), GUIDE_TEXT);
  return root;
}

function valueRoot(limit = 10): string {
  return createFixtureRoot({
    alpha: {
      files: {
        'src/index.ts': valueIndex(limit),
        'src/shadow.ts': SHADOW,
        'src/proxy.ts': LOCAL_PROXY,
      },
      fields: { version: '0.1.0' },
    },
  });
}

function errorOf(run: () => unknown): unknown {
  const settled = settleSync(run);
  return settled.kind === 'defect' ? settled.defect : undefined;
}

function captureConsole(): { readonly out: () => string[]; readonly all: () => string } {
  const out: string[] = [];
  const all: string[] = [];
  const capture = (method: 'log' | 'error', targets: readonly string[][]): void => {
    rs.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
      for (const target of targets) target.push(parts.join(' '));
    });
  };
  capture('log', [out, all]);
  capture('error', [all]);
  return { out: () => out.join('\n').split('\n'), all: () => all.join('\n') };
}

function exportListOf(manifest: ApiManifest, name: string): readonly ManifestExport[] {
  const entry = manifest.packages
    .find((found) => found.name === name)
    ?.entries.find((found) => found.subpath === '.');
  return entry?.exports ?? [];
}

function exportsOf(manifest: ApiManifest, name: string): ReadonlyMap<string, ManifestExport> {
  return new Map(exportListOf(manifest, name).map((found) => [found.name, found]));
}

const SHAPE_SOURCE = [
  'export class Box {}',
  'export function open(): void {}',
  'export const LIMIT = 3;',
  'export interface Options {\n  readonly times: number;\n}',
  "export type Mode = 'a' | 'b';",
  '',
].join('\n');

function wildcardExports(files: Readonly<Record<string, string>>): readonly ManifestExport[] {
  const root = createFixtureRoot({ alpha: { files, fields: { version: '0.1.0' } } });
  return exportListOf(buildManifest(root), '@better-effect/alpha');
}

function valuesOf(manifest: ApiManifest): Readonly<Record<string, unknown>> {
  const found = exportsOf(manifest, '@better-effect/alpha');
  return Object.fromEntries(
    [...found.values()].map((item) => [item.name, item.computed ?? item.value]),
  );
}

function checkerNames(entries: readonly ApiEntry[]): ReadonlyMap<string, readonly string[]> {
  const program = programOf(
    entries.map((entry) => entry.file),
    baseCompilerOptions(REPO_ROOT) ?? {},
  );
  const checker = program.getTypeChecker();
  return new Map(
    entries.map((entry) => {
      const source = program.getSourceFile(entry.file);
      const symbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
      const exported = symbol === undefined ? [] : checker.getExportsOfModule(symbol);
      return [entry.file, exported.map((found) => found.name).toSorted()];
    }),
  );
}

function manifestEntry(
  manifest: ApiManifest,
  entry: ApiEntry,
): readonly ManifestExport[] | undefined {
  return manifest.packages
    .find((found) => found.name === entry.packageName)
    ?.entries.find((found) => found.subpath === entry.subpath)?.exports;
}

function shippedValues(file: string, names: readonly string[]): readonly unknown[] {
  const args = [`--conditions=${SOURCE_CONDITION}`, '--input-type=module', '-e', LOAD_VALUES];
  const child = spawnSync(execPath, [...args, pathToFileURL(file).href, JSON.stringify(names)], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
  });
  expect(child.status, child.stderr).toBe(0);
  const parsed: unknown = JSON.parse(child.stdout);
  return Array.isArray(parsed) ? parsed : [];
}

function differingValues(entry: ApiEntry, listed: readonly ManifestExport[]): readonly string[] {
  const valued = listed.filter((item) => item.value !== undefined);
  const shipped = shippedValues(
    entry.file,
    valued.map((item) => item.name),
  );
  return valued
    .filter((item, index) => item.value !== shipped[index])
    .map((item) => `${entry.packageName}${entry.subpath} ${item.name}`);
}

describe('llms manifest', () => {
  it('[LL-01] the manifest lists every export of a package with its kind, summary and value (valid) [DL-126] [CC-15]', () => {
    expect(buildManifest(mainRoot())).toStrictEqual({
      format: 1,
      release: '0.1.0',
      packages: [
        {
          name: '@better-effect/alpha',
          version: '0.1.0',
          description: 'Alpha tools.',
          entries: [
            {
              subpath: '.',
              exports: [
                {
                  name: 'DEFAULTS',
                  kind: 'constant',
                  summary: '',
                  value: '{"times":3,"label":"x"}',
                },
                { name: 'Example', kind: 'type', summary: '' },
                { name: 'Late', kind: 'class', summary: '' },
                { name: 'Mode', kind: 'type', summary: '' },
                { name: 'Options', kind: 'interface', summary: '' },
                { name: 'RETRY_TIMES', kind: 'constant', summary: 'Tries.', value: '3' },
                { name: 'handler', kind: 'constant', summary: '', computed: true },
                { name: 'retry', kind: 'function', summary: 'Runs it.' },
              ],
            },
          ],
        },
      ],
    });
  });

  it('[LL-02] packages are sorted by name, private ones are left out and each entry has its own exports (valid)', () => {
    const root = createFixtureRoot({
      gamma: {
        files: { 'src/index.ts': ONE },
        manifest: {
          name: '@better-effect/gamma',
          private: true,
          exports: { '.': './src/index.ts' },
        },
      },
      beta: versioned(ONE, '0.1.0'),
      alpha: {
        files: { 'src/index.ts': ONE, 'src/extra.ts': 'export const TWO = 2;\n' },
        exports: {
          '.': './src/index.ts',
          './extra': './src/extra.ts',
          './package.json': './package.json',
        },
        fields: { version: '0.1.0' },
      },
    });
    const listed = buildManifest(root).packages;
    expect(listed.map((found) => found.name)).toEqual([
      '@better-effect/alpha',
      '@better-effect/beta',
    ]);
    expect(
      listed[0]?.entries.map((entry) => [entry.subpath, entry.exports.map((item) => item.name)]),
    ).toEqual([
      ['.', ['one']],
      ['./extra', ['TWO']],
    ]);
  });

  it('[LL-03] one release has one valid version (valid and invalid): a prerelease', () => {
    expect(buildManifest(alphaAt('0.1.0-alpha.3')).release).toBe('0.1.0-alpha.3');
  });

  for (const [label, version, found] of BAD_VERSIONS) {
    it(`[LL-03] one release has one valid version (valid and invalid): alpha ${label}`, () => {
      const root = alphaAt(version);
      const thrown = errorOf(() => buildManifest(root));
      expect(thrown).toBeInstanceOf(ManifestError);
      expect(thrown).toMatchObject({
        name: 'ManifestError',
        message: `@better-effect/alpha: package.json has no valid release version (found ${found}); write MAJOR.MINOR.PATCH with an optional -prerelease, for example 0.1.0-alpha.3`,
      });
    });
  }

  it('[LL-03] one release has one valid version (valid and invalid): two versions', () => {
    const root = clashRoot();
    const thrown = errorOf(() => buildManifest(root));
    expect(thrown).toBeInstanceOf(ManifestError);
    expect(thrown).toMatchObject({ message: VERSION_CLASH });
  });

  it('[LL-04] llms.txt lists every package and export with no heading in its body (valid)', () => {
    expect(renderLlms(EXAMPLE)).toBe(EXAMPLE_TEXT);
  });

  it('[LL-849-1] the name table has one row for each name and import path, sorted by name and then by path (valid) [CC-12] [PC-049]', () => {
    expect(renderNameTable(TABLE_EXAMPLE)).toBe(TABLE_TEXT);
  });

  it('[LL-05] the output is the same for every run and for any order of declarations (valid) [PC-049]', () => {
    const root = mainRoot();
    const manifests = [
      buildManifest(root),
      buildManifest(root),
      buildManifest(mainRoot(MAIN_DECLARATIONS.toReversed())),
    ];
    const [first] = manifests.map((manifest) => JSON.stringify(manifest, null, 2));
    const [text] = manifests.map((manifest) => renderLlms(manifest));
    for (const manifest of manifests) {
      expect(JSON.stringify(manifest, null, 2)).toBe(first);
      expect(renderLlms(manifest)).toBe(text);
    }
  });

  it('[LL-13] the internal kernel is left out of the manifest, llms.txt and the printed lines (valid)', () => {
    const withKernel = writeGuide(
      createFixtureRoot({
        alpha: versioned(ONE, '0.1.0'),
        kernel: versioned(KERNEL_SOURCE, '0.1.0'),
      }),
    );
    const manifest = buildManifest(withKernel);
    expect(manifest.packages).toEqual(
      buildManifest(createFixtureRoot({ alpha: versioned(ONE, '0.1.0') })).packages,
    );
    expect(renderLlms(manifest)).not.toContain(KERNEL);
    const out = outFolder();
    const printed = captureConsole();
    expect(main(['--out', out], { root: withKernel })).toBe(0);
    for (const file of ['api-manifest.json', 'llms.txt']) {
      expect(readFileSync(path.join(out, '0.1.0', file), 'utf8')).not.toContain('kernel');
    }
    expect(printed.all()).not.toContain('kernel');
  });

  it('[LL-14] [regression] a package whose name only starts with kernel stays listed (valid)', () => {
    const root = createFixtureRoot({
      alpha: versioned(ONE, '0.1.0'),
      'kernel-tools': versioned(ONE, '0.1.0'),
    });
    expect(buildManifest(root).packages.map((found) => found.name)).toEqual([
      '@better-effect/alpha',
      '@better-effect/kernel-tools',
    ]);
  });

  for (const [label, files] of TYPE_WILDCARD_ROUTES) {
    it(`[LL-16] a name that only a type-only wildcard gives is listed as a type (invalid): ${label}`, () => {
      expect(wildcardExports({ ...files, 'src/factory.ts': FACTORY_LINES })).toStrictEqual([
        { name: 'Factory', kind: 'type', summary: '' },
        { name: 'make', kind: 'type', summary: '' },
      ]);
    });
  }

  it('[LL-17] behind export type * only an interface keeps its own kind and no name has a value (valid and invalid)', () => {
    expect(
      wildcardExports({
        'src/index.ts': "export type * from './shapes.ts';\n",
        'src/shapes.ts': SHAPE_SOURCE,
      }),
    ).toStrictEqual([
      { name: 'Box', kind: 'type', summary: '' },
      { name: 'LIMIT', kind: 'type', summary: '' },
      { name: 'Mode', kind: 'type', summary: '' },
      { name: 'Options', kind: 'interface', summary: '' },
      { name: 'open', kind: 'type', summary: '' },
    ]);
  });

  for (const [label, files] of VALUE_WILDCARD_ROUTES) {
    it(`[LL-18] [regression] a name with a value route stays a class or a function (valid): ${label}`, () => {
      expect(wildcardExports({ ...files, 'src/factory.ts': FACTORY_LINES })).toStrictEqual([
        { name: 'Factory', kind: 'class', summary: '' },
        { name: 'make', kind: 'function', summary: '' },
      ]);
    });
  }
});

describe('llms command', () => {
  it('[LL-06] the command writes the four files of a release and prints their paths (valid)', () => {
    const root = writeGuide(valueRoot());
    const out = outFolder();
    const printed = captureConsole();
    expect(main(['--out', out], { root })).toBe(0);
    const folder = path.join(out, '0.1.0');
    expect(readdirSync(folder).toSorted()).toEqual(RELEASE_FILES);
    const manifest = buildManifest(root);
    expect(readRecord(path.join(folder, 'api-manifest.json'))).toEqual(manifest);
    expect(readFileSync(path.join(folder, 'llms.txt'), 'utf8')).toBe(renderLlms(manifest));
    expect(readFileSync(path.join(folder, 'llms-migration.txt'), 'utf8')).toBe(GUIDE_TEXT);
    expect(readFileSync(path.join(folder, 'anti-hallucination-table.md'), 'utf8')).toBe(
      renderNameTable(manifest),
    );
    const lines = printed.out();
    expect(lines.slice(0, RELEASE_FILES.length).toSorted()).toEqual(
      RELEASE_FILES.map((file) => path.join(folder, file)),
    );
    expect(lines.slice(RELEASE_FILES.length)).toEqual([NOTE]);
    expect(main([], { root })).toBe(0);
    expect(readdirSync(path.join(root, DEFAULT_OUT, '0.1.0')).toSorted()).toEqual(RELEASE_FILES);
  });

  it('[LL-849-2] a second run of the command writes the same bytes of the name table (valid) [PC-049]', () => {
    const root = writeGuide(mainRoot());
    const out = outFolder();
    const table = path.join(out, '0.1.0', 'anti-hallucination-table.md');
    captureConsole();
    expect(main(['--out', out], { root })).toBe(0);
    expect(existsSync(table)).toBe(true);
    const first = readFileSync(table);
    rmSync(table);
    expect(main(['--out', out], { root })).toBe(0);
    expect(existsSync(table)).toBe(true);
    expect(readFileSync(table)).toStrictEqual(first);
  });

  const usable = (): string => writeGuide(alphaAt('0.1.0'));
  const usage = '--out <dir>';
  const bad = (label: string): string =>
    `@better-effect/alpha: package.json has no valid release version (found ${label})`;
  const refused: readonly (readonly [
    string,
    () => string,
    (out: string) => readonly string[],
    readonly string[],
  ])[] = [
    ['--out with no value', usable, () => ['--out'], [usage]],
    ['an unknown flag', usable, () => ['--fast'], ['--fast', usage]],
    ['two versions', () => writeGuide(clashRoot()), (out) => ['--out', out], [VERSION_CLASH]],
    ['no version', () => writeGuide(alphaAt(undefined)), (out) => ['--out', out], [bad('none')]],
    [
      'version 00.1.0',
      () => writeGuide(alphaAt('00.1.0')),
      (out) => ['--out', out],
      [bad('"00.1.0"')],
    ],
    [
      'version 0.1.0-alpha.03',
      () => writeGuide(alphaAt('0.1.0-alpha.03')),
      (out) => ['--out', out],
      [bad('"0.1.0-alpha.03"')],
    ],
  ];

  for (const [label, build, args, fragments] of refused) {
    it(`[LL-07] a wrong argument or version writes nothing (invalid): ${label}`, () => {
      const root = build();
      const out = outFolder();
      const printed = captureConsole();
      expect(main(args(out), { root })).toBe(2);
      for (const fragment of fragments) expect(printed.all()).toContain(fragment);
      expect(existsSync(out)).toBe(false);
      expect(existsSync(path.join(root, 'dist'))).toBe(false);
    });
  }

  it('[LL-08] a missing migration guide writes nothing (exceptional)', () => {
    const root = alphaAt('0.1.0');
    const out = outFolder();
    const printed = captureConsole();
    expect(main(['--out', out], { root })).toBe(2);
    expect(printed.all()).toContain(GUIDE_MISSING);
    expect(existsSync(out)).toBe(false);
  });

  it('[LL-15] a root whose only published package is the kernel fails and writes nothing (exceptional)', () => {
    const root = writeGuide(createFixtureRoot({ kernel: versioned(KERNEL_SOURCE, '0.1.0') }));
    const error = errorOf(() => buildManifest(root));
    expect(error).toBeInstanceOf(ManifestError);
    expect(error).toMatchObject({ message: NO_LISTED_PACKAGE });
    const out = outFolder();
    const printed = captureConsole();
    expect(main(['--out', out], { root })).toBe(2);
    expect(printed.all()).toContain(NO_LISTED_PACKAGE);
    expect(existsSync(out)).toBe(false);
    expect(existsSync(path.join(root, 'dist'))).toBe(false);
  });
});

describe('llms on the repository', () => {
  it('[LL-09] on the repository the manifest lists the whole public surface except the internal kernel, with the shipped values (valid) [CC-15]', () => {
    const manifest = buildManifest(REPO_ROOT);
    const published = entriesOk(REPO_ROOT);
    expect(published.some((entry) => entry.packageName === KERNEL)).toBe(true);
    expect(manifest.packages.map((found) => found.name)).not.toContain(KERNEL);
    const entries = published.filter((entry) => entry.packageName !== KERNEL);
    expect(manifest.packages.map((found) => found.name)).toEqual(
      [...new Set(entries.map((entry) => entry.packageName))].toSorted(),
    );
    const expected = checkerNames(entries);
    const differing: string[] = [];
    let compared = 0;
    for (const entry of entries) {
      const listed = manifestEntry(manifest, entry) ?? [];
      expect(
        listed.map((item) => item.name),
        entry.file,
      ).toEqual(expected.get(entry.file));
      compared += listed.filter((item) => item.value !== undefined).length;
      differing.push(...differingValues(entry, listed));
    }
    expect(differing).toEqual([]);
    expect(compared).toBeGreaterThan(0);
    expect(exportsOf(manifest, '@better-effect/core').get('run')?.kind).toBe('function');
    for (const [pkg, name] of [
      ['lint', 'CHECK_DEFAULTS'],
      ['cli', 'RUNTIME_DEFAULTS'],
      ['cli', 'MIGRATION_DEFAULTS'],
      ['wire', 'WIRE_DEFAULTS'],
      ['cache', 'DEFAULT_MEMO_CAPACITY'],
    ] as const) {
      const found = exportsOf(manifest, `@better-effect/${pkg}`).get(name);
      expect(found?.value, name).toBeDefined();
      expect(found?.computed, name).toBeUndefined();
    }
    const stages = exportsOf(manifest, '@better-effect/cli').get('DEFAULT_STAGES');
    expect(stages?.computed).toBe(true);
    expect(stages?.value).toBeUndefined();
  });

  it('[LL-849-3] on the repository the name table has a row for each export of the manifest and none for a retired name (valid and invalid) [CC-12]', () => {
    const manifest = buildManifest(REPO_ROOT);
    const expected = manifest.packages.flatMap((found) =>
      found.entries.flatMap((entry) =>
        entry.exports.map(
          (item) =>
            `| \`${item.name}\` | ${item.kind} | \`${found.name}${entry.subpath.slice(1)}\` |`,
        ),
      ),
    );
    const [, , ...rows] = renderNameTable(manifest)
      .split('\n')
      .filter((line) => line.startsWith('|'));
    expect(rows.toSorted()).toEqual(expected.toSorted());
    const listed = ['run', 'runOrThrow', 'fromPromise', 'OpFailure'].filter((name) =>
      rows.some((row) => row.startsWith(`| \`${name}\` |`)),
    );
    expect(listed).toEqual(['run']);
  });

  it('[LL-10] the generator is a release step and not a gate (valid)', () => {
    const targets = readRecord(path.join(REPO_ROOT, 'tools/project.json'))['targets'];
    const target = isRecord(targets) ? targets['llms'] : undefined;
    expect(target).toMatchObject({
      cache: false,
      options: { command: 'node tools/scripts/llms.ts' },
    });
    const scripts = readRecord(path.join(REPO_ROOT, 'package.json'))['scripts'];
    const check = isRecord(scripts) ? scripts['check'] : undefined;
    expect(typeof check).toBe('string');
    expect(check).not.toContain('llms');
  });
});

describe('llms values', () => {
  it('[LL-11] values are read from the declaration, and only real built-ins are looked through (valid and invalid)', () => {
    const manifest = buildManifest(valueRoot());
    expect(valuesOf(manifest)).toStrictEqual({
      DEFAULT_HOOKS: true,
      DOUBLED: true,
      FAKE: true,
      LIMITS: '{"size":10}',
      SEALED: '{"size":1}',
      STAMP: true,
      STEPS: '[1,2,2,-1]',
      VIEW: true,
    });
    for (const item of exportsOf(manifest, '@better-effect/alpha').values()) {
      expect(item.value === undefined, item.name).toBe(item.computed === true);
    }
    const changed = buildManifest(valueRoot(11));
    expect(JSON.stringify(changed)).toBe(
      JSON.stringify(manifest).replace(
        JSON.stringify('{"size":10}'),
        JSON.stringify('{"size":11}'),
      ),
    );
  });

  it('[LL-12] the llms.txt summary is the description of the core package (valid)', () => {
    const core = readRecord(path.join(REPO_ROOT, 'packages/core/package.json'));
    expect(core['description']).toBe(SUMMARY);
    expect(renderLlms(EXAMPLE).split('\n')[2]).toBe(
      `> ${String(core['description'])} Release 0.1.0.`,
    );
  });
});

const sampleOf = (name: string): readonly string[] => ['```ts', `${name};`, '```', ''];

const sharedLines = (
  name: string,
  typeName: string,
  sample: readonly string[],
): readonly string[] => [
  `# ${name}`,
  '',
  `## \`${name}\``,
  '',
  `Runs ${name}.`,
  '',
  '```dts',
  `export declare const ${name}: number;`,
  '```',
  '',
  `## \`${typeName}\``,
  '',
  `The type of ${name}.`,
  '',
  '```dts',
  `export type ${typeName} = number;`,
  '```',
  '',
  '## Examples',
  '',
  'No examples yet.',
  '',
  ...sample,
];

const singlePage = (name: string, sample: readonly string[]): string =>
  [
    `# ${name}`,
    '',
    `Runs ${name}.`,
    '',
    '```dts',
    `export declare const ${name}: number;`,
    '```',
    '',
    '## Examples',
    '',
    'No examples yet.',
    '',
    ...sample,
  ].join('\n');

const sampledPage = (name: string): string => singlePage(name, sampleOf(name));

const TITLELESS_SHARED = sharedLines('op', 'Op', []).slice(1);

const ZED_LINE = '- [alpha Zed](https://better-effect.website/api/alpha/Zed.md)';
const OP_LINE =
  '- [alpha op](https://better-effect.website/api/alpha/op.md): placeholder, no examples yet';
const RUN_LINE = '- [beta run](https://better-effect.website/api/beta/run.md)';
const STOP_LINE =
  '- [beta stop](https://better-effect.website/api/beta/stop.md): placeholder, no examples yet';
const USE_LINE = '- [beta use](https://better-effect.website/api/beta/use.md)';
const ALL_LINES: readonly string[] = [ZED_LINE, OP_LINE, RUN_LINE, STOP_LINE, USE_LINE];
const PAGE_LINK =
  /^- \[[^\]]+\]\(https:\/\/better-effect\.website(\/api\/[^)]+)\.md\)(?:: [^\n]*)?$/gm;
const TITLE_LINE = /^# (.+)$/m;

function pagedRoot(): string {
  return writeGuide(
    createFixtureRoot({
      alpha: {
        files: {
          'src/index.ts': ONE,
          'docs/op.md': sharedLines('op', 'Op', []).join('\n'),
          'docs/zed.md': sampledPage('Zed'),
        },
        fields: { version: '0.1.0' },
      },
      beta: {
        files: {
          'src/index.ts': ONE,
          'docs/run.md': sampledPage('run'),
          'docs/stop.md': singlePage('stop', []),
          'docs/use.md': sharedLines('use', 'Use', sampleOf('use')).join('\n'),
        },
        fields: { version: '0.1.0' },
      },
      kernel: {
        files: { 'src/index.ts': KERNEL_SOURCE, 'docs/hidden.md': sampledPage('hidden') },
        fields: { version: '0.1.0' },
      },
    }),
  );
}

function withDocPages(root: string, lines: readonly string[]): string {
  const section = ['## Doc pages', '', ...lines].join('\n');
  return renderLlms(buildManifest(root)).replace(
    '\n## Optional\n',
    `\n${section}\n\n## Optional\n`,
  );
}

function writtenLlms(root: string, out: string): string {
  expect(main(['--out', out], { root })).toBe(0);
  return readFileSync(path.join(out, '0.1.0', 'llms.txt'), 'utf8');
}

function listedFolders(manifestFile: string): readonly string[] {
  const packages = readRecord(manifestFile)['packages'];
  if (!Array.isArray(packages)) return panic(new TypeError(`${manifestFile} lists no package`));
  return packages.map((entry: unknown) => {
    const name: unknown = isRecord(entry) ? entry['name'] : undefined;
    if (typeof name !== 'string') return panic(new TypeError(`${manifestFile} has no name`));
    return path.basename(name);
  });
}

function titlePathsOf(folders: readonly string[]): readonly string[] {
  return globSync('packages/*/docs/*.md', { cwd: REPO_ROOT })
    .flatMap((file) => {
      const folder = path.basename(path.dirname(path.dirname(file)));
      const text = readFileSync(path.join(REPO_ROOT, file), 'utf8');
      const [, title = ''] = TITLE_LINE.exec(text) ?? [];
      return folders.includes(folder) ? [`/api/${folder}/${title}`] : [];
    })
    .toSorted();
}

describe('llms doc pages', () => {
  it('[LL-1125-1] [regression] each listed page has one line under its title, in code-unit order of its URL, and a placeholder is marked (valid and edge) [DL-217] [DL-265]', () => {
    const root = pagedRoot();
    const out = outFolder();
    captureConsole();
    const first = writtenLlms(root, out);
    const second = writtenLlms(root, out);
    const expected = withDocPages(root, ALL_LINES);
    expect([first, second]).toStrictEqual([expected, expected]);
  });

  it('[LL-1125-2] [regression] a removed page is no longer listed and its neighbour stays (invalid)', () => {
    const root = pagedRoot();
    const out = outFolder();
    captureConsole();
    const before = writtenLlms(root, out);
    rmSync(path.join(root, 'packages/alpha/docs/zed.md'));
    const after = writtenLlms(root, out);
    expect([before, after]).toStrictEqual([
      withDocPages(root, ALL_LINES),
      withDocPages(root, [OP_LINE, RUN_LINE, STOP_LINE, USE_LINE]),
    ]);
  });

  const unreadablePages: readonly (readonly [string, string, readonly string[]])[] = [
    ['no title line', 'zed', ['Runs zed.', '', '## Examples', '', 'No examples yet.', '']],
    ['no Examples heading', 'zed', ['# zed', '', 'Runs zed.', '']],
    ['no title line, shared page', 'op', TITLELESS_SHARED],
    ['prose in place of the title, shared page', 'op', ['Runs an op.', ...TITLELESS_SHARED]],
  ];

  for (const [label, page, lines] of unreadablePages) {
    it(`[LL-1125-3] [regression] a page that cannot be listed is named and nothing is written (exceptional): ${label}`, () => {
      const file = `packages/alpha/docs/${page}.md`;
      const root = pagedRoot();
      writeFileSync(path.join(root, file), lines.join('\n'));
      const out = outFolder();
      const printed = captureConsole();
      expect(main(['--out', out], { root })).toBe(2);
      expect(printed.all()).toContain(file);
      expect(existsSync(out)).toBe(false);
    });
  }

  it('[LL-1125-4] [regression] on the repository each committed page is linked once, at a path of its page (valid)', () => {
    const out = outFolder();
    captureConsole();
    expect(main(['--out', out], { root: REPO_ROOT })).toBe(0);
    const [release = ''] = readdirSync(out);
    const text = readFileSync(path.join(out, release, 'llms.txt'), 'utf8');
    const links = [...text.matchAll(PAGE_LINK)].map(([, link]) => link ?? '');
    const expected = titlePathsOf(listedFolders(path.join(out, release, 'api-manifest.json')));
    const known = new Set(pagePathsOf(REPO_ROOT));
    expect(expected.length).toBeGreaterThan(0);
    expect({
      links,
      distinct: new Set(links).size,
      unknown: links.filter((link) => !known.has(link)),
    }).toStrictEqual({ links: expected, distinct: expected.length, unknown: [] });
  });
});
