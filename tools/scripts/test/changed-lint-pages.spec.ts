import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';
import { API_PATH_SHAPE } from '../../../packages/lint/src/rules/see-link-resolves/judge.ts';
import { pagePathsOf } from '../changed-lint-pages.ts';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const EXAMPLES = '## Examples\n\nNo examples yet.\n';
const REAL_PAGES: readonly string[] = [
  '/api/core/runMain',
  '/api/schedule/retry',
  '/api/test/FakeClock',
  '/api/test/fakeClock',
];

const temporary: string[] = [];

function rootWith(files: Readonly<Record<string, string>>): string {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'changed-lint-pages-')));
  temporary.push(folder);
  writeTree(folder, files);
  return folder;
}

function pageOf(name: string): string {
  return `# ${name}\n\nNo summary yet.\n\n${EXAMPLES}`;
}

function sharedPageOf(title: string, names: readonly string[]): string {
  const sections = names.map((name) => `## \`${name}\`\n\nNo summary yet.\n\n`).join('');
  return `# ${title}\n\n${sections}${EXAMPLES}`;
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('[changed-lint-pages] the URL paths of the committed doc pages', () => {
  it('[CGP-1] each export name on a page gives one path under its package folder, in sorted order', () => {
    const root = rootWith({
      'packages/beta/docs/run.md': pageOf('run'),
      'packages/alpha/docs/clock.md': sharedPageOf('clock', ['clock', 'Clock']),
    });
    const expected = ['/api/alpha/Clock', '/api/alpha/clock', '/api/beta/run'];
    expect(pagePathsOf(root)).toStrictEqual(expected);
    expect(pagePathsOf(root)).toStrictEqual(expected);
  });

  it('[CGP-2] a page with no Examples heading, another file type, a nested page and a package with no docs folder add no path', () => {
    const root = rootWith({
      'packages/alpha/docs/run.md': pageOf('run'),
      'packages/alpha/docs/draft.md': '# draft\n\nNo summary yet.\n',
      'packages/alpha/docs/notes.txt': pageOf('notes'),
      'packages/alpha/docs/more/deep.md': pageOf('deep'),
      'packages/beta/package.json': '{}\n',
      'packages/README.md': pageOf('readme'),
    });
    expect(pagePathsOf(root)).toStrictEqual(['/api/alpha/run']);
  });

  it('[CGP-3] a root with no packages folder gives an empty list and does not throw', () => {
    expect(pagePathsOf(rootWith({ 'unrelated.txt': 'x\n' }))).toStrictEqual([]);
  });

  it('[CGP-4] the pages of this repository give paths that see-link-resolves accepts', () => {
    const found = pagePathsOf(REPOSITORY);
    expect(found).toStrictEqual(expect.arrayContaining([...REAL_PAGES]));
    expect(found.filter((page) => !API_PATH_SHAPE.test(page))).toStrictEqual([]);
  });
});
