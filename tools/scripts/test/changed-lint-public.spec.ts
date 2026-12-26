import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { PUBLIC_ENTRIES } from '../../config/lint/public-entries.ts';
import { NO_PUBLIC_EXPORTS, publicExportsOf } from '../changed-lint-public.ts';
import { isRecord } from '@better-effect/kernel/guards';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';

const ENTRY = 'packages/kernel/src/index.ts';
const INTERNAL_ENTRY = 'packages/kernel/src/internal/index.ts';
const SRC = 'packages/kernel/src';
const CACHE_ENTRY = 'packages/cache/src/index.ts';
const CORE_ENTRY = 'packages/core/src/index.ts';
const LINT_ENTRY = 'packages/lint/src/lint.plugin.ts';
const SCHEDULE_ENTRY = 'packages/schedule/src/index.ts';
const SCHEMA_ENTRY = 'packages/schema/src/index.ts';
const SYNC_ENTRY = 'packages/sync/src/index.ts';
const TEST_ENTRY = 'packages/test/src/index.ts';
const TRACING_CHANNEL_ENTRY = 'packages/tracing-channel/src/index.ts';
const WIRE_ENTRY = 'packages/wire/src/index.ts';
const CLI_FOLDER = 'packages/cli/';
const SOURCE_CONDITION = '@better-effect/source';
const RETRY_FILE = 'packages/schedule/src/retry.ts';
const RETRY_NAMES = ['DEFAULT_RETRY_AFTER', 'RetryOptions', 'RetrySafe', 'retry'];
const LINT_PRESETS_FILE = 'packages/lint/src/presets.ts';
const LINT_PRESETS_NAMES = [
  'BORROWED_TYPESCRIPT_FILES',
  'FlatConfigEntry',
  'OXLINT_PRESET_FILES',
  'PLUGIN_PREFIX',
  'PresetRules',
  'YagniPlugin',
  'buildPresets',
  'configs',
  'plugin',
  'presetRowIds',
  'presets',
  'renderOxlintPreset',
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
const OK_LINE = "export { ok } from './ok.ts';\n";
const OK_ONLY = { [`${SRC}/ok.ts`]: ['ok'] };

const temporary: string[] = [];

function rootWith(files: Readonly<Record<string, string>>): string {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'changed-lint-public-')));
  temporary.push(folder);
  writeTree(folder, files);
  return folder;
}

function entryRoot(text: string): string {
  return rootWith({ [ENTRY]: text });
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

describe('[changed-lint-public] the public exports of an entry', () => {
  it('[CLP-1] every re-exporting source file is listed with the names as declared in it', () => {
    const root = entryRoot(
      [
        "export { a, b as c } from './x.ts';",
        "export type { T } from './internal/y.ts';",
        "export { default as d } from './z.ts';",
        '',
      ].join('\n'),
    );
    expect(publicExportsOf(root)).toEqual({
      [`${SRC}/x.ts`]: ['a', 'b'],
      [`${SRC}/internal/y.ts`]: ['T'],
      [`${SRC}/z.ts`]: ['default'],
    });
  });

  it('[CLP-2] the entry lists the names it declares and exports itself, not the others', () => {
    const root = entryRoot(
      [
        'export function f(): void {}',
        'export const k = 1;',
        'export type U = string;',
        'const hidden = 2;',
        '',
      ].join('\n'),
    );
    const found = publicExportsOf(root);
    expect(Object.keys(found)).toEqual([ENTRY]);
    expect(found[ENTRY]?.toSorted()).toEqual(['U', 'f', 'k']);
  });

  it('[CLP-3] a file re-exported twice with a repeated name is listed once, with unique sorted names', () => {
    const root = entryRoot("export { b, a } from './x.ts';\nexport { a } from './x.ts';\n");
    const expected = { [`${SRC}/x.ts`]: ['a', 'b'] };
    expect(publicExportsOf(root)).toEqual(expected);
    expect(publicExportsOf(root)).toEqual(expected);
  });

  it.each([
    ['a namespace re-export', "export * from './x.ts';\n"],
    ['a named namespace re-export', "export * as ns from './x.ts';\n"],
    ['a re-export from a package', "export { q } from 'some-package';\n"],
    ['an export list without a source', 'const r = 1;\nexport { r };\n'],
  ] as const)('[CLP-4] %s adds no path and the supported statements still count', (_what, line) => {
    expect(publicExportsOf(entryRoot(`${line}${OK_LINE}`))).toEqual(OK_ONLY);
  });

  it('[CLP-4] a missing entry file is skipped without a throw and the existing entry still counts', () => {
    const root = entryRoot(OK_LINE);
    expect(publicExportsOf(root, [`${SRC}/missing.ts`, ENTRY])).toEqual(OK_ONLY);
  });

  it('[CLP-5] [regression] the default entries are the package entries of cache, core, kernel, kernel internal, lint, schedule, schema, sync, test, tracing-channel and wire, and a root without them lists nothing', () => {
    expect(PUBLIC_ENTRIES).toEqual([
      CACHE_ENTRY,
      CORE_ENTRY,
      ENTRY,
      INTERNAL_ENTRY,
      LINT_ENTRY,
      SCHEDULE_ENTRY,
      SCHEMA_ENTRY,
      SYNC_ENTRY,
      TEST_ENTRY,
      TRACING_CHANNEL_ENTRY,
      WIRE_ENTRY,
    ]);
    expect(publicExportsOf(rootWith({ 'unrelated.txt': 'x\n' }))).toEqual(NO_PUBLIC_EXPORTS);
  });

  it('[CLP-6] the Standard Schema mirror types of this repository are public exports', () => {
    expect(publicExportsOf(REPOSITORY)['packages/schema/src/types.ts']).toEqual(
      expect.arrayContaining(MIRROR_TYPES),
    );
  });

  it('[CLP-13] the preset module of the lint package lists each name that its entry exports [regression]', () => {
    expect(publicExportsOf(REPOSITORY)[LINT_PRESETS_FILE]).toEqual(LINT_PRESETS_NAMES);
  });

  it('[CLP-7] the schedule retry exports of this repository are public exports', () => {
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

  it('[CLP-11] the CoreCallee type of the lint package is a public export', () => {
    expect(publicExportsOf(REPOSITORY)['packages/lint/src/kit/core-callee.ts']).toEqual([
      'CoreCallee',
    ]);
  });
});
