import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { PUBLIC_ENTRIES } from '../../config/lint/public-entries.ts';
import { publicExportsOf } from '../changed-lint-public.ts';
import { isRecord } from '@better-effect/kernel/guards';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';

const ENTRY = 'packages/kernel/src/index.ts';
const INTERNAL_ENTRY = 'packages/kernel/src/internal/index.ts';
const CACHE_ENTRY = 'packages/cache/src/index.ts';
const CORE_ENTRY = 'packages/core/src/index.ts';
const LINT_ENTRY = 'packages/lint/src/lint.plugin.ts';
const SCHEDULE_ENTRY = 'packages/schedule/src/index.ts';
const SCHEMA_ENTRY = 'packages/schema/src/index.ts';
const SQL_PG_ENTRY = 'packages/sql-pg/src/index.ts';
const SYNC_ENTRY = 'packages/sync/src/index.ts';
const TEST_ENTRY = 'packages/test/src/index.ts';
const WIRE_ENTRY = 'packages/wire/src/index.ts';
const CLI_FOLDER = 'packages/cli/';
const SOURCE_CONDITION = '@better-effect/source';
const RETRY_FILE = 'packages/schedule/src/retry.ts';
const RETRY_NAMES = ['DEFAULT_RETRY_AFTER', 'RetryOptions', 'RetrySafe', 'retry'];
const LINT_PRESETS_FILE = 'packages/lint/src/presets.ts';
const LINT_PRESETS_NAMES = [
  'FlatConfigEntry',
  'PLUGIN_PREFIX',
  'PresetRules',
  'YagniPlugin',
  'plugin',
  'presets',
];
const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const MIRROR_TYPES = [
  'StandardPathSegment',
  'StandardIssue',
  'StandardResult',
  'StandardSchema',
  'StandardJSONSchemaOptions',
  'StandardJSONSchema',
];

const temporary: string[] = [];

function rootWith(files: Readonly<Record<string, string>>): string {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'changed-lint-public-')));
  temporary.push(folder);
  writeTree(folder, files);
  return folder;
}

function packageManifest(exports: unknown): string {
  return JSON.stringify({ name: 'fixture', exports });
}

function packageOf(entry: string): string {
  return entry.split('/').slice(0, 2).join('/');
}

function sourceEntriesOf(folder: string): readonly string[] {
  const manifest: unknown = JSON.parse(
    readFileSync(path.join(REPOSITORY, folder, 'package.json'), 'utf8'),
  );
  const exported = isRecord(manifest) ? manifest['exports'] : undefined;
  if (!isRecord(exported)) return [];
  return Object.values(exported).flatMap((target) => {
    const source = isRecord(target) ? target[SOURCE_CONDITION] : undefined;
    return typeof source === 'string' ? [path.posix.join(folder, source)] : [];
  });
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('[repo-public-exports] the public exports of the package entries', () => {
  it('[RPE-01] lists each declaring file of each package entry with its sorted names (valid)', () => {
    const root = rootWith({
      'packages/alpha/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/alpha/src/index.ts': 'export function hello(): void {}\nexport const b = 1;\n',
      'packages/beta/package.json': packageManifest({
        './internal': { '@better-effect/source': './src/internal.ts', default: './dist/i.js' },
      }),
      'packages/beta/src/internal.ts': 'export interface Shape {}\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({
      'packages/alpha/src/index.ts': ['b', 'hello'],
      'packages/beta/src/internal.ts': ['Shape'],
    });
  });

  it('[RPE-14] each subpath of one manifest lists its own file (valid)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({
        '.': './src/index.ts',
        './other': './src/other.ts',
      }),
      'packages/a/src/index.ts': 'export const a = 1;\n',
      'packages/a/src/other.ts': 'export const b = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({
      'packages/a/src/index.ts': ['a'],
      'packages/a/src/other.ts': ['b'],
    });
  });

  it.each([
    ['exports that is one string', './src/index.ts'],
    ['a target with only the default condition', { '.': { default: './src/index.ts' } }],
  ] as const)('[RPE-15] %s is an entry (valid)', (_what, exported) => {
    const root = rootWith({
      'packages/a/package.json': packageManifest(exported),
      'packages/a/src/index.ts': 'export const a = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/a/src/index.ts': ['a'] });
  });

  it('[RPE-16] a declaration without export beside a public one is not listed (invalid input)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts': 'export const a = 1;\nconst hidden = 2;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/a/src/index.ts': ['a'] });
  });

  it('[RPE-02] [regression] two calls on the same root give equal results with sorted keys (valid)', () => {
    const root = rootWith({
      'packages/zeta/package.json': packageManifest({ '.': './src/z.ts' }),
      'packages/zeta/src/z.ts': 'export const z = 1;\n',
      'packages/alpha/package.json': packageManifest({ '.': './src/a.ts' }),
      'packages/alpha/src/a.ts': 'export const a = 1;\n',
    });
    const first = publicExportsOf(root);
    expect(first).toStrictEqual(publicExportsOf(root));
    expect(Object.keys(first)).toStrictEqual(Object.keys(first).toSorted());
  });

  const IMPL = 'packages/a/src/impl.ts';
  const START = "export { default as start } from './impl.ts';\n";
  const RUN_DEFAULT = 'export default function run(): void {}\n';
  const implRoot = (entry: string, impl: string): string =>
    rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts': entry,
      [IMPL]: impl,
    });

  it.each([
    ['a named default function', START, RUN_DEFAULT, ['default', 'run']],
    ['an anonymous default function', START, 'export default function (): void {}\n', ['default']],
    ['a named default class', START, 'export default class Runner {}\n', ['Runner', 'default']],
    ['an anonymous default class', START, 'export default class {}\n', ['default']],
    ['a default expression', START, 'export default 1;\n', ['default']],
    ['a default export of a local name', START, 'const run = 1;\nexport default run;\n', ['run']],
    [
      'a default import',
      "import f from './impl.ts';\nexport { f as start };\n",
      RUN_DEFAULT,
      ['default', 'run'],
    ],
    [
      'an import of default by name',
      "import { default as f } from './impl.ts';\nexport { f as start };\n",
      RUN_DEFAULT,
      ['default', 'run'],
    ],
    [
      'a default function in a list',
      "export { run } from './impl.ts';\n",
      `${RUN_DEFAULT}export { run };\n`,
      ['default', 'run'],
    ],
  ] as const)('[RPE-18] %s is listed under its file (valid)', (_what, entry, impl, names) => {
    expect(publicExportsOf(implRoot(entry, impl))).toStrictEqual({ [IMPL]: names });
  });

  it.each([
    ['a named default function', RUN_DEFAULT, ['default', 'run']],
    ['an anonymous default function', 'export default function (): void {}\n', ['default']],
    ['a named default class', 'export default class Runner {}\n', ['Runner', 'default']],
    ['an anonymous default class', 'export default class {}\n', ['default']],
    ['a default expression', 'export default 1;\n', ['default']],
    ['a default expression in parentheses', 'const run = 1;\nexport default (run);\n', ['default']],
    ['a default export of a local name', 'const run = 1;\nexport default run;\n', ['run']],
    [
      'a default expression beside a named export',
      'export const keep = 1;\nexport default 1;\n',
      ['default', 'keep'],
    ],
  ] as const)(
    '[RPE-24] %s in the entry is listed under the entry (valid)',
    (_what, entry, names) => {
      expect(publicExportsOf(implRoot(entry, ''))).toStrictEqual({
        'packages/a/src/index.ts': names,
      });
    },
  );

  it.each([
    ['a shorthand property', 'export const { run } = { run: 1 };\n'],
    ['a renamed property', 'export const { a: run } = { a: 1 };\n'],
    ['an array element after a hole', 'export const [, run] = [1, 2];\n'],
    ['a rest element', 'export const { a, ...run } = { a: 1 };\n'],
    ['a nested pattern in a local list', 'const { a: [run] } = { a: [1] };\nexport { run };\n'],
  ] as const)('[RPE-19] %s is listed under its file (valid)', (_what, impl) => {
    const root = implRoot("export { run } from './impl.ts';\n", impl);
    expect(publicExportsOf(root)).toStrictEqual({ [IMPL]: ['run'] });
  });

  it('[RPE-20] an entry lists each name that its pattern binds, and no private one (valid)', () => {
    const entry =
      'export const { run, a: [first = 1, , ...rest] } = { run: 1, a: [1, 2, 3] };\nconst { hidden } = { hidden: 1 };\n';
    expect(publicExportsOf(implRoot(entry, ''))).toStrictEqual({
      'packages/a/src/index.ts': ['first', 'rest', 'run'],
    });
  });

  const conditionRoot = (exports: unknown): string =>
    rootWith({
      'packages/a/package.json': packageManifest(exports),
      'packages/a/src/index.ts': 'export const kept = 1;\n',
      [IMPL]: 'export const other = 1;\n',
    });
  const CONDITIONS = { '@better-effect/source': './src/index.ts', default: './src/impl.ts' };
  const KEPT = { 'packages/a/src/index.ts': ['kept'] };

  it('[RPE-21] conditions at the root of exports are one target, with the source first (valid)', () => {
    expect(publicExportsOf(conditionRoot(CONDITIONS))).toStrictEqual(KEPT);
  });

  it.each([
    ['another condition before the source', { node: './src/impl.ts', ...CONDITIONS }],
    ['another condition before the default', { node: './src/impl.ts', default: './src/index.ts' }],
    [
      'the default before the source',
      { default: './src/impl.ts', '@better-effect/source': './src/index.ts' },
    ],
  ] as const)(
    '[RPE-25] root conditions with %s give the same one target (valid)',
    (_what, exported) => {
      expect(publicExportsOf(conditionRoot(exported))).toStrictEqual(KEPT);
    },
  );

  it.each([
    ['the same conditions under a subpath', { '.': CONDITIONS }],
    ['a root with only the default condition', { default: './src/index.ts' }],
  ] as const)('[RPE-22] [regression] %s are one target (valid)', (_what, exported) => {
    expect(publicExportsOf(conditionRoot(exported))).toStrictEqual(KEPT);
  });

  it.each([
    ['an entry', { '.': './src/index.ts', './bad': './src/bad.ts' }, ''],
    ['a re-export', { '.': './src/index.ts' }, "export { x } from './bad.ts';\n"],
  ] as const)(
    '[RPE-23] a folder named like a source file is skipped as %s (invalid input)',
    (_what, exported, extra) => {
      const root = rootWith({
        'packages/a/package.json': packageManifest(exported),
        'packages/a/src/index.ts': `${extra}export const kept = 1;\n`,
        'packages/a/src/bad.ts/keep.txt': 'x',
      });
      expect(() => publicExportsOf(root)).not.toThrow();
      expect(publicExportsOf(root)).toStrictEqual(KEPT);
    },
  );

  const INDEX = 'packages/a/src/index.ts';

  it.each([
    ['undefined in the entry', 'export default undefined;\n', '', { [INDEX]: ['default'] }],
    ['a global object in the entry', 'export default Math;\n', '', { [INDEX]: ['default'] }],
    [
      'a global beside a named export',
      'export const ok = 1;\nexport default JSON;\n',
      '',
      { [INDEX]: ['default', 'ok'] },
    ],
    ['a global behind a barrel', START, 'export default Math;\n', { [IMPL]: ['default'] }],
    [
      'a global behind a default import',
      "import f from './impl.ts';\nexport { f as start };\n",
      'export default Math;\n',
      { [IMPL]: ['default'] },
    ],
  ] as const)(
    '[RPE-26] a default export of %s is listed as default under its file (valid)',
    (_what, entry, impl, listed) => {
      expect(publicExportsOf(implRoot(entry, impl))).toStrictEqual(listed);
    },
  );

  it.each([
    ['a package import', "import Math from 'some-package';\n"],
    ['a namespace import', "import * as Math from './impl.ts';\n"],
    ['an import from a missing file', "import Math from './missing.ts';\n"],
    ['an import of a name that the module lacks', "import { Math } from './impl.ts';\n"],
    ['an import cycle', "import Math from './index.ts';\n"],
  ] as const)(
    '[RPE-27] [regression] a default export bound by %s adds no name (invalid input)',
    (_what, line) => {
      const entry = `${line}export const kept = 1;\nexport default Math;\n`;
      expect(publicExportsOf(implRoot(entry, ''))).toStrictEqual(KEPT);
    },
  );

  it('[RPE-28] [regression] a local declaration with the name of a global is listed by that name (valid)', () => {
    const entry = 'const Math = 1;\nexport default Math;\n';
    expect(publicExportsOf(implRoot(entry, ''))).toStrictEqual({ [INDEX]: ['Math'] });
  });

  const COMMAND = 'packages/command/src/main.ts';
  const commandRoot = (entry: string, bin: unknown): string =>
    rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      [INDEX]: `${entry}export const ok = 1;\n`,
      'packages/a/src/barrel.ts': "export { cmd } from '../../command/src/main.ts';\n",
      'packages/command/package.json': JSON.stringify({ name: 'command', bin }),
      [COMMAND]: 'export const cmd = 1;\n',
    });
  const COMMAND_PATHS = [
    ['a re-export', "export { cmd } from '../../command/src/main.ts';\n"],
    [
      'an import and a local list',
      "import { cmd } from '../../command/src/main.ts';\nexport { cmd };\n",
    ],
    ['a second barrel', "export { cmd } from './barrel.ts';\n"],
  ] as const;

  it.each(COMMAND_PATHS)(
    '[RPE-29] a name of a package with a bin that comes through %s is not listed (invalid input) @DL-268',
    (_what, entry) => {
      const root = commandRoot(entry, { command: './dist/main.js' });
      expect(publicExportsOf(root)).toStrictEqual({ [INDEX]: ['ok'] });
    },
  );

  it.each(COMMAND_PATHS)(
    '[RPE-30] [regression] a name of a package with no bin that comes through %s is listed (valid)',
    (_what, entry) => {
      const root = commandRoot(entry, undefined);
      expect(publicExportsOf(root)).toStrictEqual({ [INDEX]: ['ok'], [COMMAND]: ['cmd'] });
    },
  );

  it('[RPE-31] [regression] a package whose folder starts with the name of a command folder keeps its names (valid)', () => {
    const root = rootWith({
      'packages/command/package.json': JSON.stringify({ name: 'command', bin: './dist/main.js' }),
      'packages/command-line/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/command-line/src/index.ts': 'export const ok = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/command-line/src/index.ts': ['ok'] });
  });

  it('[RPE-13] the keys are sorted when the entry names its files in reverse order (valid)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts': "export { z } from './z.ts';\nexport { a } from './a.ts';\n",
      'packages/a/src/z.ts': 'export const z = 1;\n',
      'packages/a/src/a.ts': 'export const a = 1;\n',
    });
    expect(Object.keys(publicExportsOf(root))).toStrictEqual([
      'packages/a/src/a.ts',
      'packages/a/src/z.ts',
    ]);
  });

  it('[RPE-03] a name re-exported through two barrels is listed under the declaring file only (valid)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts': "export { Name } from './barrel.ts';\n",
      'packages/a/src/barrel.ts': "export { Name } from './impl.ts';\n",
      'packages/a/src/impl.ts': 'export interface Name {}\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/a/src/impl.ts': ['Name'] });
  });

  it('[RPE-04] an alias in a re-export lists the declared name under the declaring file (valid)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts': "export { inner as outer } from './x.ts';\n",
      'packages/a/src/x.ts': 'export const inner = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/a/src/x.ts': ['inner'] });
  });

  it('[RPE-05] an imported name in a local export list goes to the module it comes from, a local one stays in the entry (valid)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts': "import { a } from './x.ts';\nconst b = 1;\nexport { a, b };\n",
      'packages/a/src/x.ts': 'export const a = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({
      'packages/a/src/index.ts': ['b'],
      'packages/a/src/x.ts': ['a'],
    });
  });

  it('[RPE-17] an import under another local name lists the declared name under its file (valid)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts':
        "import { b as inner } from './other.ts';\nexport { inner as outer };\n",
      'packages/a/src/other.ts': 'export const b = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/a/src/other.ts': ['b'] });
  });

  it('[RPE-06] a ./package.json target, a wildcard target and a non-ts target add no entry, and a folder with no package.json is skipped (invalid input)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({
        './package.json': './package.json',
        './presets/*': './presets/*.ts',
        './data': './data.json',
      }),
      'packages/a/data.json': '{}\n',
      'packages/bare/src/index.ts': 'export const hidden = 1;\n',
      'packages/b/package.json': packageManifest({ '.': './src/main.js', './ok': './src/b.ts' }),
      'packages/b/src/main.js': 'export const hidden = 1;\n',
      'packages/b/src/b.ts': 'export const kept = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/b/src/b.ts': ['kept'] });
  });

  it('[RPE-07] an exports target whose file is missing is skipped and the other entries still count (invalid input)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/missing.ts' }),
      'packages/b/package.json': packageManifest({ '.': './src/b.ts' }),
      'packages/b/src/b.ts': 'export const kept = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/b/src/b.ts': ['kept'] });
  });

  it('[RPE-08] a package.json that is not valid JSON throws an error that names the file, with no partial list (exceptional)', () => {
    const root = rootWith({
      'packages/a/package.json': '{',
      'packages/b/package.json': packageManifest({ '.': './src/b.ts' }),
      'packages/b/src/b.ts': 'export const kept = 1;\n',
    });
    expect(() => publicExportsOf(root)).toThrow(/packages\/a\/package\.json/);
  });

  it('[RPE-09] a re-export cycle ends and drops its name without a throw, and the other entries still count (exceptional)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts': "export { x } from './b.ts';\n",
      'packages/a/src/b.ts': "export { x } from './index.ts';\n",
      'packages/c/package.json': packageManifest({ '.': './src/c.ts' }),
      'packages/c/src/c.ts': 'export const ok = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/c/src/c.ts': ['ok'] });
  });

  it.each([
    ['a namespace re-export', "export * from './x.ts';\n"],
    ['a named namespace re-export', "export * as ns from './x.ts';\n"],
  ] as const)('[RPE-10] %s adds no name and the other exports still count', (_what, line) => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts': `${line}export { ok } from './ok.ts';\n`,
      'packages/a/src/x.ts': 'export const x = 1;\n',
      'packages/a/src/ok.ts': 'export const ok = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/a/src/ok.ts': ['ok'] });
  });

  it('[RPE-11] a re-export from a package adds no name and the other exports still count', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts':
        "export { q } from 'some-package';\nexport { ok } from './ok.ts';\n",
      'packages/a/src/ok.ts': 'export const ok = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/a/src/ok.ts': ['ok'] });
  });

  it('[RPE-12] a package with a bin has no public export, and a package without one keeps its exports @DL-268', () => {
    const exported = { '.': { '@better-effect/source': './src/index.ts' } };
    const root = rootWith({
      'packages/a/package.json': JSON.stringify({
        name: 'fixture',
        bin: { a: './dist/main.js' },
        exports: exported,
      }),
      'packages/a/src/index.ts': 'export const command = 1;\n',
      'packages/b/package.json': packageManifest(exported),
      'packages/b/src/index.ts': 'export const library = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/b/src/index.ts': ['library'] });
  });
});

describe('[changed-lint-public] the public exports of this repository', () => {
  it('[CLP-5] [regression] the default entries are the package entries of cache, core, kernel, kernel internal, lint, schedule, schema, sql-pg, sync, test and wire, and a root without them lists nothing', () => {
    expect(PUBLIC_ENTRIES).toEqual([
      CACHE_ENTRY,
      CORE_ENTRY,
      ENTRY,
      INTERNAL_ENTRY,
      LINT_ENTRY,
      SCHEDULE_ENTRY,
      SCHEMA_ENTRY,
      SQL_PG_ENTRY,
      SYNC_ENTRY,
      TEST_ENTRY,
      WIRE_ENTRY,
    ]);
    expect(publicExportsOf(rootWith({ 'unrelated.txt': 'x\n' }))).toEqual({});
  });

  it('[CLP-6] [regression] the Standard Schema mirror types of this repository are public exports', () => {
    expect(publicExportsOf(REPOSITORY)['packages/schema/src/types.ts']).toEqual(
      expect.arrayContaining(MIRROR_TYPES),
    );
  });

  it('[CLP-13] the preset module of the lint package lists each name that its entry exports', () => {
    expect(publicExportsOf(REPOSITORY)[LINT_PRESETS_FILE]).toEqual(LINT_PRESETS_NAMES);
  });

  it('[CLP-7] [regression] the schedule retry exports of this repository are public exports', () => {
    expect(publicExportsOf(REPOSITORY)[RETRY_FILE]).toEqual(RETRY_NAMES);
  });

  it.each(['cache', 'core', 'lint', 'test', 'wire'])(
    '[CLP-8] the package %s lists at least one public source file [regression]',
    (name) => {
      const files = Object.keys(publicExportsOf(REPOSITORY));
      expect(files.filter((file) => file.startsWith(`packages/${name}/src/`))).not.toEqual([]);
    },
  );

  it('[CLP-9] each default entry is the source entry of an exports key of its package [regression]', () => {
    for (const entry of PUBLIC_ENTRIES) {
      expect(sourceEntriesOf(packageOf(entry)), entry).toContain(entry);
    }
  });

  it('[CLP-12] the lint presets and the borrowed rules of this repository are public exports', () => {
    const found = publicExportsOf(REPOSITORY);
    expect(found['packages/lint/src/presets.ts']).toContain('plugin');
    expect(found['packages/lint/src/presets/borrowed.ts']).toEqual(['BorrowedRule', 'borrowed']);
  });

  it('[CLP-10] no default entry belongs to the cli package [regression] @DL-268', () => {
    expect(PUBLIC_ENTRIES.filter((entry) => entry.startsWith(CLI_FOLDER))).toEqual([]);
  });

  it('[CLP-11] [regression] the CoreCallee type of the lint package is a public export', () => {
    expect(publicExportsOf(REPOSITORY)['packages/lint/src/kit/core-callee.ts']).toEqual([
      'CoreCallee',
    ]);
  });

  it('[CLP-14] [regression] RuleHints is listed under the file that declares it, and the lint entry that re-exports it is not listed', () => {
    const found = publicExportsOf(REPOSITORY);
    expect(found['packages/lint/src/kit/cross-file-hints.ts']).toEqual(['RuleHints']);
    expect(Object.keys(found)).not.toContain(LINT_ENTRY);
  });

  it('[CLP-15] [regression] the hand list names each package that has a public export', () => {
    const listed = new Set(PUBLIC_ENTRIES.map(packageOf));
    const generated = Object.keys(publicExportsOf(REPOSITORY)).map(packageOf);
    expect(generated).not.toEqual([]);
    expect(generated.filter((folder) => !listed.has(folder))).toEqual([]);
  });

  it('[CLP-16] [regression] no public export belongs to the cli package @DL-268', () => {
    const files = Object.keys(publicExportsOf(REPOSITORY));
    expect(files.filter((file) => file.startsWith(CLI_FOLDER))).toEqual([]);
  });

  it('[CLP-941-1] tracing-channel is the sole public entry for its package', () => {
    expect(
      PUBLIC_ENTRIES.filter((entry) => entry === 'packages/tracing-channel/src/index.ts'),
    ).toStrictEqual(['packages/tracing-channel/src/index.ts']);
  });
});
