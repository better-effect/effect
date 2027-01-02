import { unlinkSync } from 'node:fs';
import { beforeEach, describe, expect, it } from '@rstest/core';
import { readPageSpecs } from '../../../../tools/scripts/doc-pages-exports.ts';
import { buildPages, renderPage } from '../../../../tools/scripts/doc-pages-render.ts';
import { generatePages } from '../../../../tools/scripts/doc-pages.ts';
import {
  agedSnapshot,
  ALPHA,
  at,
  decoyOf,
  expectRefused,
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

interface Transition {
  readonly title: string;
  readonly server: string;
  readonly shown: string;
}

const TWO_NAMES = 'export const add = 1;\nexport const gone = 2;\n';
const SAMPLES = '## Examples\n\n```ts\nuse();\n```\n';
const SERVER_TYPE = 'export type Httpserver = number;\n';
const SERVER = 'export const httpServer = (): number => 0;\n';
const CODE_SPAN = '```` ``` ```` represents the opening fence.';
const TYPE_PAGE = [
  '# Httpserver',
  '',
  'No summary yet.',
  '',
  '```dts',
  'export type Httpserver = number;',
  '```',
  '',
  SAMPLES,
].join('\n');
const documented = (summary: string): string => `/** ${summary} */\n${SERVER}`;
const TRANSITIONS: readonly Transition[] = [
  { title: 'with a plain function', server: SERVER, shown: 'httpServer: () => number' },
  {
    title: 'with a signature that holds the examples heading',
    server:
      "export function httpServer(): `a\n## Examples\nb` {\n  return 'a\\n## Examples\\nb';\n}\n",
    shown: '`a\n## Examples\nb`',
  },
  {
    title: 'with a summary that starts with a code span',
    server: documented(CODE_SPAN),
    shown: CODE_SPAN,
  },
  {
    title: 'with a summary of four backticks',
    server: documented('````dts'),
    shown: '\\`\\`\\`\\`dts',
  },
  {
    title: 'with a summary that starts with tildes',
    server: documented('~~~ marks the fence.'),
    shown: '\\~\\~\\~ marks the fence.',
  },
];

let root = '';

const writeSamples = (file: string, samples: string): string => {
  const page = read(file);
  const written = `${page.slice(0, page.lastIndexOf('## Examples'))}${samples}`;
  write(file, written);
  return written;
};

const stale = (file: string, state: 'missing' | 'stale' | 'orphaned'): RegExp =>
  new RegExp(`docs/${file} is ${state}; run pnpm nx run tools:doc-pages -- --package alpha$`, 'm');

describe('tools/doc-pages', () => {
  beforeEach(() => {
    ({ root } = pageFolders());
  });

  it('[DP-01] write mode makes one page for every export, in the rendered text', () => {
    packageOf('alpha', ALPHA);
    expect(generatePages(root, ['alpha'])).toEqual([]);
    expect(pagesOf('alpha')).toEqual(['add.md', 'pair.md', 'zero.md']);
    const { specs } = readPageSpecs(at('packages/alpha'), at('packages/alpha/src/index.ts'));
    const { pages } = buildPages(specs);
    expect(pages.map((page) => page.fileName)).toEqual(['add.md', 'pair.md', 'zero.md']);
    for (const page of pages) {
      expect(read(`packages/alpha/docs/${page.fileName}`)).toBe(renderPage(page));
    }
    expect(read('packages/alpha/docs/add.md')).toContain('# add\n\nAdds two numbers.\n\n```dts\n');
  });

  for (const { title, server, shown } of TRANSITIONS) {
    it(`[DP-06] samples follow the pair when its function leaves and returns, ${title}`, () => {
      packageOf('alpha', `${server}${SERVER_TYPE}`);
      generate('alpha');
      expect(pagesOf('alpha')).toEqual(['http-server.md']);
      const paired = writeSamples('packages/alpha/docs/http-server.md', SAMPLES);
      expect(paired).toContain(shown);

      sourceOf('alpha', SERVER_TYPE);
      const checked = run('--check', '--package', 'alpha');
      expect(checked.code).toBe(1);
      expect(checked.errors).toHaveLength(2);
      expect(checked.errors.join('\n')).toMatch(stale('httpserver\\.md', 'missing'));
      expect(checked.errors.join('\n')).toMatch(stale('http-server\\.md', 'orphaned'));
      expect(pagesOf('alpha')).toEqual(['http-server.md']);
      generate('alpha');
      expect(pagesOf('alpha')).toEqual(['httpserver.md']);
      expect(read('packages/alpha/docs/httpserver.md')).toBe(TYPE_PAGE);

      sourceOf('alpha', `${server}${SERVER_TYPE}`);
      generate('alpha');
      expect(pagesOf('alpha')).toEqual(['http-server.md']);
      expect(read('packages/alpha/docs/http-server.md')).toBe(paired);
    });
  }

  it('[DP-06] samples of a type that stood alone move to the pair when the function joins', () => {
    packageOf('alpha', SERVER_TYPE);
    generate('alpha');
    expect(writeSamples('packages/alpha/docs/httpserver.md', SAMPLES)).toBe(TYPE_PAGE);
    sourceOf('alpha', `${SERVER}${SERVER_TYPE}`);
    generate('alpha');
    expect(pagesOf('alpha')).toEqual(['http-server.md']);
    const page = read('packages/alpha/docs/http-server.md');
    expect(page.startsWith('# httpServer\n')).toBe(true);
    expect(page.endsWith(`\`\`\`\n\n${SAMPLES}`)).toBe(true);
  });

  it('[DP-06] two former pages with samples stop the run and both are kept', () => {
    packageOf('alpha', SERVER_TYPE);
    generate('alpha');
    writeSamples('packages/alpha/docs/httpserver.md', SAMPLES);
    write('packages/alpha/docs/old-server.md', decoyOf('httpServer'));
    writeSamples('packages/alpha/docs/old-server.md', SAMPLES);
    sourceOf('alpha', `${SERVER}${SERVER_TYPE}`);
    const line =
      /alpha: \S*httpserver\.md and \S*old-server\.md both hold samples for httpServer; keep one/;
    expectRefused(line, ['--package', 'alpha']);
    expectRefused(line, ['--check', '--package', 'alpha']);
  });

  it('[DP-06] a page whose title names another export stops the run and nothing changes', () => {
    packageOf('alpha', TWO_NAMES);
    generate('alpha');
    write('packages/alpha/docs/add.md', read('packages/alpha/docs/add.md').replace('add', 'other'));
    sourceOf('alpha', "export const add = 'one';\nexport const gone = 'two';\n");
    const before = agedSnapshot(root);
    const result = run('--package', 'alpha');
    expect(result.code).toBe(1);
    expect(result.errors.join('\n')).toContain('add.md');
    expect(snapshot(root)).toEqual(before);
  });

  it('[DP-07] a second write changes no byte', () => {
    packageOf('alpha', ALPHA);
    generate('alpha');
    const before = agedSnapshot(root);
    generate('alpha');
    expect(snapshot(root)).toEqual(before);
  });

  it('[DP-08] hand-written samples survive when the signature changes', () => {
    packageOf('alpha', ALPHA);
    generate('alpha');
    writeSamples('packages/alpha/docs/add.md', SAMPLES);
    sourceOf(
      'alpha',
      ALPHA.replace('a: number, b: number): number {', 'a: number): number {').replace(
        'a + b',
        'a',
      ),
    );
    generate('alpha');
    const page = read('packages/alpha/docs/add.md');
    expect(page).toContain('add(a: number): number');
    expect(page).not.toContain('b: number');
    expect(page.slice(page.indexOf('## Examples'))).toBe(SAMPLES);
  });

  it('[DP-09] an orphan page with the placeholder is reported by check and deleted by write', () => {
    packageOf('alpha', TWO_NAMES);
    generate('alpha');
    sourceOf('alpha', ONE_NAME);
    const checked = run('--check', '--package', 'alpha');
    expect(checked.code).toBe(1);
    expect(checked.errors.join('\n')).toMatch(stale('gone\\.md', 'orphaned'));
    expect(pagesOf('alpha')).toEqual(['add.md', 'gone.md']);
    generate('alpha');
    expect(pagesOf('alpha')).toEqual(['add.md']);
  });

  it('[DP-10] an orphan page with samples is kept and reported while the other pages are written', () => {
    packageOf('alpha', TWO_NAMES);
    generate('alpha');
    const orphan = writeSamples('packages/alpha/docs/gone.md', SAMPLES);
    sourceOf('alpha', "export const add = 'one';\n");
    const written = run('--package', 'alpha');
    expect(written.code).toBe(1);
    expect(written.errors.join('\n')).toMatch(/docs\/gone\.md.*orphaned/);
    expect(read('packages/alpha/docs/gone.md')).toBe(orphan);
    expect(read('packages/alpha/docs/add.md')).toContain('"one"');
    expect(run('--check', '--package', 'alpha').code).toBe(1);
    expect(read('packages/alpha/docs/gone.md')).toBe(orphan);
  });

  it('[DP-11] check mode lists missing, stale and orphaned pages and writes nothing', () => {
    packageOf('alpha', `${TWO_NAMES}export const other = 3;\n`);
    generate('alpha');
    unlinkSync(at('packages/alpha/docs/add.md'));
    sourceOf('alpha', "export const add = 1;\nexport const other = 'three';\n");
    const before = agedSnapshot(root);
    const result = run('--check', '--package', 'alpha');
    expect(result.code).toBe(1);
    expect(result.errors).toHaveLength(3);
    expect(result.errors.join('\n')).toMatch(stale('add\\.md', 'missing'));
    expect(result.errors.join('\n')).toMatch(stale('other\\.md', 'stale'));
    expect(result.errors.join('\n')).toMatch(stale('gone\\.md', 'orphaned'));
    expect(result.out).toEqual(['doc-pages: 3 problems']);
    expect(snapshot(root)).toEqual(before);
  });

  it('[DP-11] check mode accepts current pages', () => {
    packageOf('alpha', ALPHA);
    generate('alpha');
    const result = run('--check', '--package', 'alpha');
    expect(result).toEqual({ code: 0, out: ['doc-pages: 0 problems'], errors: [] });
  });
});
