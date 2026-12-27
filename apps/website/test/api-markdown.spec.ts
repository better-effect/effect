import { existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { buildSite, createSiteCopies } from './support/site-copy.ts';

const BUILD_TIMEOUT_MS = 120_000;
const PAGES = '*/docs/*.md';
const REMOVED_PAGE = 'cache/docs/memo-key.md';
const REMOVED_NAME = 'MemoKey';
const KEPT_PAGE = 'cache/docs/memo.md';
const KEPT_NAME = 'memo';
const PROBE_FOLDER = 'probe';
const PROBE_PAGE = 'probe/docs/probe-run.md';
const TITLE_NAME = /^# (.+)$/gm;
const SECTION_NAME = /^## `([^`]+)`$/gm;
const EXAMPLES_LINE = /^## Examples$/m;
const PROBE_TEXT = `# probeRun

## \`probeRun\`

Runs a probe.

\`\`\`dts
export declare const probeRun: number;
## \`ghost\`
\`\`\`

## \`ProbeRun\`

The type of a probe.

\`\`\`dts
export type ProbeRun = number;
\`\`\`

## Examples

### Basics

\`\`\`ts
probeRun;
\`\`\`
`;

interface CommittedPage {
  readonly folder: string;
  readonly text: string;
  readonly names: readonly string[];
}

const FULL_PATTERN = /packages\/\*\/docs\/\*\.md(?!\w)/;

const copies = createSiteCopies('api-');
let pages: readonly CommittedPage[] = [];
let differing: readonly string[] = [];
let removedText = '';
let keptText = '';
let removedBefore: string | undefined;
let outDir = '';

const capturesOf = (pattern: RegExp, text: string): readonly string[] =>
  [...text.matchAll(pattern)].map(([, capture]) => capture ?? '');

const namesIn = (text: string): readonly string[] => {
  const [head = ''] = text.split(EXAMPLES_LINE);
  return [...new Set([...capturesOf(TITLE_NAME, head), ...capturesOf(SECTION_NAME, head)])];
};

const committedPages = (packagesDir: string): readonly CommittedPage[] =>
  globSync(PAGES, { cwd: packagesDir }).map((file) => {
    const text = readFileSync(path.join(packagesDir, file), 'utf8');
    const folder = path.basename(path.dirname(path.dirname(file)));
    return { folder, text, names: namesIn(text) };
  });

const urlPathOf = (folder: string, name: string): string => `api/${folder}/${name}.md`;

const servedOf = (folder: string, name: string): string | undefined => {
  const file = path.join(outDir, urlPathOf(folder, name));
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
};

const differingPaths = (): readonly string[] =>
  pages.flatMap((page) =>
    page.names
      .filter((name) => servedOf(page.folder, name) !== page.text)
      .map((name) => urlPathOf(page.folder, name)),
  );

beforeAll(async () => {
  const { root, packagesDir } = copies.copy();
  removedText = readFileSync(path.join(packagesDir, REMOVED_PAGE), 'utf8');
  keptText = readFileSync(path.join(packagesDir, KEPT_PAGE), 'utf8');
  pages = committedPages(packagesDir);
  const probe = path.join(packagesDir, PROBE_PAGE);
  mkdirSync(path.dirname(probe), { recursive: true });
  writeFileSync(probe, PROBE_TEXT);
  outDir = path.join(root, 'dist');
  await buildSite(root, outDir);
  differing = differingPaths();
  removedBefore = servedOf('cache', REMOVED_NAME);
  rmSync(path.join(packagesDir, REMOVED_PAGE));
  await buildSite(root, outDir);
}, 2 * BUILD_TIMEOUT_MS);

afterAll(() => {
  copies.removeAll();
});

describe('website doc pages as markdown', () => {
  it('[AM-01] every export name of every committed page serves the text of its page (valid) [DL-217]', () => {
    expect(pages.length).toBeGreaterThan(0);
    expect(differing).toStrictEqual([]);
  });

  it('[AM-02] a function and its type serve the same text and no other heading gets a URL (valid) [DL-265]', () => {
    const names = ['probeRun', 'ProbeRun', 'Basics', 'Examples', 'ghost'];
    const served = names.map((name) => [name, servedOf(PROBE_FOLDER, name)]);
    expect(served).toStrictEqual([
      ['probeRun', PROBE_TEXT],
      ['ProbeRun', PROBE_TEXT],
      ['Basics', undefined],
      ['Examples', undefined],
      ['ghost', undefined],
    ]);
  });

  it('[AM-03] a removed page is not served and another page of its package is (invalid)', () => {
    const served = [removedBefore, servedOf('cache', REMOVED_NAME), servedOf('cache', KEPT_NAME)];
    expect(served).toStrictEqual([removedText, undefined, keptText]);
  });

  const emptied: readonly (readonly [string, (packagesDir: string) => void])[] = [
    [
      'no packages folder',
      (packagesDir) => {
        rmSync(packagesDir, { recursive: true });
      },
    ],
    [
      'no page file in the packages folder',
      (packagesDir) => {
        for (const file of globSync(PAGES, { cwd: packagesDir })) {
          rmSync(path.join(packagesDir, file));
        }
      },
    ],
  ];

  for (const [label, empty] of emptied) {
    it(
      `[AM-04] a site with no doc page fails its build and names the pattern (exceptional): ${label}`,
      async () => {
        const { root, packagesDir } = copies.copy();
        empty(packagesDir);
        await expect(buildSite(root, path.join(root, 'dist'))).rejects.toThrow(FULL_PATTERN);
      },
      BUILD_TIMEOUT_MS,
    );
  }
});
