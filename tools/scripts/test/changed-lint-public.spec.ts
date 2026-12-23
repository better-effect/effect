import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { NO_PUBLIC_EXPORTS, PUBLIC_ENTRIES, publicExportsOf } from '../changed-lint-public.ts';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';

const ENTRY = 'packages/kernel/src/index.ts';
const INTERNAL_ENTRY = 'packages/kernel/src/internal/index.ts';
const SRC = 'packages/kernel/src';
const SCHEMA_ENTRY = 'packages/schema/src/index.ts';
const SYNC_ENTRY = 'packages/sync/src/index.ts';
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

  it('[CLP-5] the default entries are the kernel root, the kernel internal barrel, the schema index and the sync index, and a root without them lists nothing', () => {
    expect(PUBLIC_ENTRIES).toEqual([ENTRY, INTERNAL_ENTRY, SCHEMA_ENTRY, SYNC_ENTRY]);
    expect(publicExportsOf(rootWith({ 'unrelated.txt': 'x\n' }))).toEqual(NO_PUBLIC_EXPORTS);
  });

  it('[CLP-6] the Standard Schema mirror types of this repository are public exports', () => {
    expect(publicExportsOf(REPOSITORY)['packages/schema/src/types.ts']).toEqual(
      expect.arrayContaining(MIRROR_TYPES),
    );
  });
});
