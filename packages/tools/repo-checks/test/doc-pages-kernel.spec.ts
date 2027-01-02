import { unlinkSync } from 'node:fs';
import { beforeEach, describe, expect, it } from '@rstest/core';
import {
  agedSnapshot,
  at,
  generate,
  ONE_NAME,
  packageOf,
  pageFolders,
  pagesOf,
  read,
  run,
  snapshot,
  sourceOf,
  write,
} from './support/doc-pages-fixture.ts';

interface ClockCase {
  readonly shared: string;
  readonly source: string;
  readonly kept: string;
}

interface NamelessPage {
  readonly title: string;
  readonly text: string;
}

const OP_NAME = 'export const op = 1;\n';
const CLOCK = 'export const fakeClock = (): number => 0;\n';
const CLOCK_TYPE = 'export interface FakeClock { readonly now: number }\n';
const KERNEL_ONLY = 'export const notImplemented = 1;\n';
const CLOCK_CASES: readonly ClockCase[] = [
  { shared: 'fakeClock', source: CLOCK, kept: 'FakeClock' },
  { shared: 'FakeClock', source: CLOCK_TYPE, kept: 'fakeClock' },
];
const NAMELESS_LINE =
  'core: docs/op.md names no export; restore its title line and its ## Examples heading';
const NAMELESS_PAGES: readonly NamelessPage[] = [
  { title: 'no text', text: '' },
  { title: 'no title line', text: 'op\n\n## Examples\n' },
  { title: 'no examples heading', text: '# op\n' },
  { title: 'an empty title', text: '# \n\n## Examples\n' },
  { title: 'a title of spaces and Windows line ends', text: '#   \r\n\r\n## Examples\r\n' },
  { title: 'a title that is no identifier', text: '# invalid name!\n\n## Examples\n' },
  { title: 'a title that is a reserved file name', text: '# con\n\n## Examples\n' },
  { title: 'a section of spaces and no title', text: '\n## ` `\n\n## Examples\n' },
  { title: 'two broken sections', text: '# \n\n## `a b`\n\n## `a b`\n\n## Examples\n' },
];

let root = '';

const sharedFixture = (): void => {
  packageOf('core', OP_NAME);
  packageOf('test', `${CLOCK}${CLOCK_TYPE}`);
  packageOf('kernel', `${OP_NAME}${CLOCK}${CLOCK_TYPE}${KERNEL_ONLY}`);
  generate('core', 'test');
};

const kernelLine = (file: string, state: 'missing' | 'orphaned'): string =>
  `kernel: docs/${file} is ${state}; run pnpm nx run tools:doc-pages -- --package kernel`;

describe('tools/doc-pages', () => {
  beforeEach(() => {
    ({ root } = pageFolders());
  });

  it('[DP-27] the kernel gets a page only for a name that no other package page covers', () => {
    sharedFixture();
    const others = ['packages/core', 'packages/test'].map((folder) => at(folder));
    const before = others.map((folder) => agedSnapshot(folder));
    generate('kernel');
    expect(pagesOf('kernel')).toEqual(['not-implemented.md']);
    expect(others.map((folder) => snapshot(folder))).toEqual(before);
  });

  for (const { shared, source, kept } of CLOCK_CASES) {
    it(`[DP-28] ${kept} keeps its kernel page when another package documents only ${shared}`, () => {
      sharedFixture();
      sourceOf('test', source);
      generate('test');
      generate('kernel');
      expect(pagesOf('kernel')).toEqual(['fake-clock.md', 'not-implemented.md']);
      const page = read('packages/kernel/docs/fake-clock.md');
      expect(page.startsWith(`# ${kept}\n`)).toBe(true);
      expect(page).not.toContain(shared);
    });
  }

  it('[DP-29] check and write agree on the kernel pages, also on a second run', () => {
    sharedFixture();
    const missing = [kernelLine('not-implemented.md', 'missing')];
    expect(run('--check', '--package', 'kernel').errors).toEqual(missing);
    generate('kernel');
    const before = agedSnapshot(root);
    expect(run('--check', '--package', 'kernel').errors).toEqual([]);
    generate('kernel');
    expect(snapshot(root)).toEqual(before);
    unlinkSync(at('packages/kernel/docs/not-implemented.md'));
    expect(run('--check', '--package', 'kernel').errors).toEqual(missing);
  });

  for (const { title, text } of NAMELESS_PAGES) {
    it(`[DP-30] a page of another package with ${title} stops the kernel run`, () => {
      sharedFixture();
      write('packages/core/docs/op.md', text);
      const before = agedSnapshot(root);
      for (const mode of [[], ['--check']]) {
        const result = run(...mode, '--package', 'kernel');
        expect(result.code).toBe(1);
        expect(result.errors).toEqual([NAMELESS_LINE]);
        expect(snapshot(root)).toEqual(before);
      }
    });
  }

  it('[DP-31] [regression] two other packages keep a page each for the same name', () => {
    packageOf('core', ONE_NAME);
    packageOf('test', ONE_NAME);
    generate('core', 'test');
    expect(pagesOf('core')).toEqual(['add.md']);
    expect(pagesOf('test')).toEqual(['add.md']);
    expect(run('--check').errors).toEqual([]);
  });

  it('[DP-32] the kernel pages follow the names that the other packages document', () => {
    sharedFixture();
    sourceOf('kernel', `${OP_NAME}${KERNEL_ONLY}export const fresh = 2;\n`);
    generate('kernel');
    expect(pagesOf('kernel')).toEqual(['fresh.md', 'not-implemented.md']);
    sourceOf('core', `${OP_NAME}${KERNEL_ONLY}`);
    generate('core');
    const orphaned = [kernelLine('not-implemented.md', 'orphaned')];
    expect(run('--check', '--package', 'kernel').errors).toEqual(orphaned);
    generate('kernel');
    expect(pagesOf('kernel')).toEqual(['fresh.md']);
  });

  it('[DP-34] a page with one export name and a broken heading covers that name', () => {
    sharedFixture();
    write('packages/core/docs/op.md', '# op\r\n\r\n## ` `\r\n\r\n## `op`\r\n\r\n## Examples\r\n');
    generate('kernel');
    expect(pagesOf('kernel')).toEqual(['not-implemented.md']);
  });
});
