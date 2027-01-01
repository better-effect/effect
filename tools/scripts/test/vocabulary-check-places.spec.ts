import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

import { docOccurrences, subpathOccurrences } from '../vocabulary-docs.ts';
import { findBanned } from '../vocabulary-match.ts';
import { parseVocabulary } from '../vocabulary-parse.ts';
import { surfaceOccurrences } from '../vocabulary-surface.ts';
import { renderTable } from '../vocabulary-table.ts';
import {
  INDEX,
  MCP_ERROR,
  RUN_OPTIONS,
  vocabularyOf,
  checkRoot,
  entry,
  find,
  makeRoot,
  places,
  run,
  useVocabularyFixtures,
} from './support/vocabulary-check.ts';

useVocabularyFixtures();

function lineOf(text: string, part: string): number {
  return text.split('\n').findIndex((line) => line.includes(part)) + 1;
}

describe('finding names', () => {
  it('[V-13] code blocks of documents are checked for declarations and imports (valid)', () => {
    const text = [
      '# Guide',
      '',
      '```ts',
      'class RunContext {}',
      "const failure = new Error('x');",
      'Effect.Queue;',
      'clock.set(1);',
      '```',
      '',
      '```text',
      'traced(op)',
      '```',
      '',
      '```ts',
      "import { traced } from '@better-effect/core';",
      '```',
      '',
    ].join('\n');
    const entries = [
      RUN_OPTIONS,
      entry('Error', [{ kind: 'class' }]),
      entry('Queue', [{ kind: 'export' }]),
      entry('set', [{ kind: 'member', of: ['FakeClock'] }]),
      entry('traced', [{ kind: 'export' }]),
    ];

    expect(places(find(entries, docOccurrences('docs/guide.md', text)))).toEqual([
      'docs/guide.md:4 RunContext',
      'docs/guide.md:15 traced',
    ]);
  });

  it('[DOCI-17] acceptance DC-17: a ts reference block gives no name, and an ordinary block of the same page still does', () => {
    const block = ['class RunContext {}', "import { traced } from '@better-effect/core';", '```'];
    const text = [
      '# Guide',
      '',
      '```ts reference',
      ...block,
      '',
      '```ts',
      ...block,
      '',
      '```ts references',
      ...block,
      '',
    ].join('\n');
    const entries = [RUN_OPTIONS, entry('traced', [{ kind: 'export' }])];

    expect(places(find(entries, docOccurrences('docs/guide.md', text)))).toEqual([
      'docs/guide.md:9 RunContext',
      'docs/guide.md:10 traced',
      'docs/guide.md:14 RunContext',
      'docs/guide.md:15 traced',
    ]);
  });

  it('[V-14] export keys of published packages are checked (valid)', () => {
    const root = makeRoot({
      demo: {
        files: {
          'src/index.ts': 'export function unstable_run(): void {}\n',
          'src/types.ts': 'export const one = 1;\n',
          'src/unstable.ts': 'export const two = 2;\n',
        },
        exports: {
          '.': './src/index.ts',
          './types': './src/types.ts',
          './unstable': './src/unstable.ts',
        },
      },
      hidden: {
        files: { 'src/index.ts': 'export const three = 3;\n' },
        manifest: {
          name: '@better-effect/hidden',
          private: true,
          exports: { './unstable': { '@better-effect/source': './src/index.ts' } },
        },
      },
    });
    const manifest = readFileSync(path.join(root, 'packages/demo/package.json'), 'utf8');
    const findings = find(
      [
        entry('@better-effect/demo/types', [{ kind: 'subpath' }]),
        entry('x', [{ kind: 'subpath' }, { kind: 'export' }], {
          banned: [],
          bannedPattern: '(^unstable_|/unstable(/|$))',
        }),
      ],
      [...subpathOccurrences(root), ...surfaceOccurrences(root)],
    );

    expect(
      findings
        .map((found) => `${found.kind} ${found.file}:${String(found.line)} ${found.name}`)
        .toSorted(),
    ).toEqual([
      `export ${INDEX}:1 unstable_run`,
      `subpath packages/demo/package.json:${String(lineOf(manifest, '"./types"'))} @better-effect/demo/types`,
      `subpath packages/demo/package.json:${String(lineOf(manifest, '"./unstable"'))} @better-effect/demo/unstable`,
    ]);
  });

  it('[V-15] an entry with an empty place list is for review only (valid)', async () => {
    const vocabulary = vocabularyOf([MCP_ERROR]);
    const root = checkRoot({
      vocabulary,
      files: { [INDEX]: 'export class UnsupportedError {}\n' },
    });

    expect(renderTable(parseVocabulary(vocabulary))).toContain('review only');
    expect(findBanned(parseVocabulary(vocabulary), surfaceOccurrences(root))).toEqual([]);
    const done = await run(root);
    expect(done.code).toBe(0);
    expect(done.out).toContain('1 entries are review only');
  });

  it('[V-1239-5] [regression] a subpath finding names the line of its key in exports, also when an earlier value repeats the key (valid)', () => {
    const root = makeRoot({
      demo: {
        files: {},
        manifest: {
          name: '@better-effect/demo',
          description: './types',
          publishConfig: { exports: { './types': './dist/types.js' } },
          exports: { '.': './types', './types': './src/types.ts' },
        },
      },
    });
    const manifest = readFileSync(path.join(root, 'packages/demo/package.json'), 'utf8');
    const line = lineOf(manifest, '"./types": "./src/types.ts"');
    const types = entry('@better-effect/demo/types', [{ kind: 'subpath' }]);

    expect(line).toBeGreaterThan(lineOf(manifest, './types'));
    expect(places(find([types], subpathOccurrences(root)))).toEqual([
      `packages/demo/package.json:${String(line)} @better-effect/demo/types`,
    ]);
  });

  it('[V-1239-6] [regression] a fence under a list item is read from the content column of the item, with a tab or two spaces after the marker (valid)', () => {
    const fence = ['       ```ts', '       class RunContext {}', '       ```', ''];
    for (const item of ['1.\titem', '1.  item']) {
      const text = [item, '', ...fence].join('\n');
      expect(places(find([RUN_OPTIONS], docOccurrences('docs/guide.md', text)))).toEqual([
        'docs/guide.md:4 RunContext',
      ]);
    }
  });

  it('[V-1239-7] [regression] a top-level fence opens at three spaces, and at four spaces the block stays code (valid)', () => {
    const found = (indent: string): readonly string[] => {
      const lines = ['```ts', 'class RunContext {}', '```', ''];
      const text = lines.map((line) => `${indent}${line}`).join('\n');
      return places(find([RUN_OPTIONS], docOccurrences('docs/guide.md', text)));
    };

    expect(found('   ')).toEqual(['docs/guide.md:2 RunContext']);
    expect(found('    ')).toEqual([]);
  });
});
