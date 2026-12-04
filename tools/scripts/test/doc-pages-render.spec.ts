import { describe, expect, it } from '@rstest/core';
import type { PageSpec } from '../doc-pages-model.ts';
import {
  examplesOf,
  firstSentence,
  generatedPartOf,
  isInsideFolder,
  isPlaceholderExamples,
  isSupportedPageName,
  pageFileName,
  pageFileNameFor,
  pageUrlPath,
  renderPage,
  titleOf,
} from '../doc-pages-render.ts';

const NOTICE = 'Exported as a type only: it cannot be used as a value.';
const PLACEHOLDER = '## Examples\n\nNo examples yet.\n';

const specOf = (changes: Partial<PageSpec>): PageSpec => ({
  name: 'run',
  typeOnly: false,
  others: [],
  summary: 'Runs.',
  signature: ['export declare function run(): void;'],
  ...changes,
});

const pageOf = (...lines: readonly string[]): string => [...lines, '', PLACEHOLDER].join('\n');

describe('tools/doc-pages-render', () => {
  it('[DP-01] a function page holds the title, the summary, the signature and the placeholder', () => {
    const signature = 'export declare function add(a: number, b: number): number;';
    expect(
      renderPage(specOf({ name: 'add', summary: 'Adds two numbers.', signature: [signature] })),
    ).toBe(pageOf('# add', '', 'Adds two numbers.', '', '```dts', signature, '```'));
  });

  it('[DP-01] an interface page and a constant page use the same layout', () => {
    const shape = 'export interface Pair {\n    readonly left: number;\n}';
    expect(renderPage(specOf({ name: 'Pair', summary: 'A pair.', signature: [shape] }))).toBe(
      pageOf('# Pair', '', 'A pair.', '', '```dts', shape, '```'),
    );
    const constant = 'export declare const ZERO = 0;';
    expect(renderPage(specOf({ name: 'ZERO', summary: 'Zero.', signature: [constant] }))).toBe(
      pageOf('# ZERO', '', 'Zero.', '', '```dts', constant, '```'),
    );
  });

  it('[DP-01] several signature statements are separated by one blank line', () => {
    const first = 'export type Result = boolean;';
    const second = 'export declare const Result: number;';
    expect(renderPage(specOf({ name: 'Result', signature: [first, second] }))).toBe(
      pageOf('# Result', '', 'Runs.', '', '```dts', first, '', second, '```'),
    );
  });

  it('[DP-02] the summary stops after the first sentence', () => {
    expect(firstSentence('Adds two numbers. Returns the sum.')).toBe('Adds two numbers.');
    expect(firstSentence('Is it ready? Ask again.')).toBe('Is it ready?');
    expect(firstSentence('Stop now! Then leave.')).toBe('Stop now!');
  });

  it('[DP-02] a mark that no white space follows does not end the sentence', () => {
    expect(firstSentence('Reads `a.b` from the value. Fails when absent.')).toBe(
      'Reads `a.b` from the value.',
    );
    expect(firstSentence('Version 1.5 is supported')).toBe('Version 1.5 is supported');
    expect(firstSentence('No end mark here')).toBe('No end mark here');
  });

  it('[DP-02] a page without summary text says that there is none yet', () => {
    expect(renderPage(specOf({ summary: firstSentence('') }))).toContain(
      '# run\n\nNo summary yet.\n\n```dts\n',
    );
  });

  it('[DP-05] other export names are listed between the summary and the signature', () => {
    const spec = specOf({ others: [{ name: 'execute', typeOnly: false }] });
    expect(renderPage(spec)).toContain('Runs.\n\nAlso exported as: `execute`.\n\n```dts\n');
    expect(renderPage(specOf({}))).not.toContain('Also exported as');
    expect(pageFileNameFor([spec], 'run')).toBe('run.md');
    expect(pageFileNameFor([spec], 'execute')).toBe('run.md');
  });

  it('[DP-06] the file name writes each capital and underscore with an escape mark', () => {
    const expected: readonly (readonly [string, string])[] = [
      ['op', 'op.md'],
      ['Op', '_op.md'],
      ['fakeClock', 'fake_clock.md'],
      ['FakeClock', '_fake_clock.md'],
      ['Result', '_result.md'],
      ['a_b', 'a__b.md'],
      ['aB', 'a_b.md'],
    ];
    for (const [name, file] of expected) {
      expect(pageFileName(name), name).toBe(file);
    }
    expect(pageFileName('FakeClock')).toBe('_fake_clock.md');
  });

  it('[DP-06] no two of twenty names share a file name once case is ignored', () => {
    const names = [
      'op',
      'Op',
      'OP',
      'oP',
      'ok',
      'Ok',
      'err',
      'Err',
      'result',
      'Result',
      'fakeClock',
      'FakeClock',
      'fake_clock',
      'Fake_Clock',
      'fake__clock',
      'MAX_SIZE',
      'maxSize',
      'max_size',
      '$op',
      '$Op',
    ];
    const files = names.map((name) => String(pageFileName(name)));
    expect(files.filter((file) => file !== file.toLowerCase())).toEqual([]);
    expect(files.filter((file) => !file.endsWith('.md'))).toEqual([]);
    expect(new Set(files).size).toBe(names.length);
  });

  it('[DP-06] the title of a page names its owner, and a text without a title line is rejected', () => {
    expect(titleOf('# FakeClock\n\nA clock.\n')).toBe('FakeClock');
    expect(() => titleOf('A clock.\n\n# FakeClock\n')).toThrow();
    expect(() => titleOf('')).toThrow();
  });

  it('[DP-08] a page splits before the examples heading and keeps the tail byte for byte', () => {
    const head = '# run\n\nRuns.\n\n```dts\nexport declare function run(): void;\n```\n\n';
    const tail = '## Examples\n\n## Basics\n\n```ts\nrun();\n```\n\n## Examples\n\ntrailing   \n';
    expect(generatedPartOf(`${head}${tail}`)).toBe(head);
    expect(examplesOf(`${head}${tail}`)).toBe(tail);
  });

  it('[DP-08] a tail with Windows line ends is kept as it is', () => {
    const head = '# run\r\n\r\nRuns.\r\n\r\n';
    const tail = '## Examples\r\n\r\nsample\r\n';
    expect(generatedPartOf(`${head}${tail}`)).toBe(head);
    expect(examplesOf(`${head}${tail}`)).toBe(tail);
  });

  it('[DP-08] a page without the examples heading has neither part', () => {
    const text = '# run\n\nRuns.\n';
    expect(generatedPartOf(text)).toBeUndefined();
    expect(examplesOf(text)).toBeUndefined();
  });

  it('[DP-09] only the untouched placeholder section counts as having no samples', () => {
    expect(isPlaceholderExamples(PLACEHOLDER)).toBe(true);
    for (const written of [
      `${PLACEHOLDER}\nrun();\n`,
      '## Examples\n',
      '## Examples\n\n```ts\nrun();\n```\n',
      '## Examples\n\nNo examples yet. See the guide.\n',
      '',
    ]) {
      expect(isPlaceholderExamples(written), JSON.stringify(written)).toBe(false);
    }
  });

  it('[DP-14] the URL path uses the package name without its scope and the export name as it is', () => {
    expect(pageUrlPath('@better-effect/core', 'run')).toBe('/api/core/run');
    expect(pageUrlPath('@better-effect/core', 'Op')).toBe('/api/core/Op');
    expect(pageUrlPath('alpha', 'run')).toBe('/api/alpha/run');
  });

  it('[DP-18] a type-only page says so after the other names and before the signature', () => {
    expect(renderPage(specOf({ typeOnly: true }))).toContain(`Runs.\n\n${NOTICE}\n\n\`\`\`dts\n`);
    expect(
      renderPage(specOf({ typeOnly: true, others: [{ name: 'execute', typeOnly: false }] })),
    ).toContain(`Runs.\n\nAlso exported as: \`execute\`.\n\n${NOTICE}\n\n\`\`\`dts\n`);
    expect(renderPage(specOf({}))).not.toContain(NOTICE);
  });

  it('[DP-18] other names are listed in code-unit order and type-only ones are marked', () => {
    const marked = specOf({
      name: 'Direct',
      others: [
        { name: 'Public', typeOnly: true },
        { name: 'Other', typeOnly: false },
      ],
    });
    expect(renderPage(marked)).toContain('Also exported as: `Other`, `Public` (type only).\n');
    const mixedCase = specOf({
      others: [
        { name: 'beta', typeOnly: false },
        { name: 'Zed', typeOnly: true },
      ],
    });
    expect(renderPage(mixedCase)).toContain('Also exported as: `Zed` (type only), `beta`.\n');
  });

  it('[DP-18] every name of a page leads to its file and an unknown name leads nowhere', () => {
    const specs = [
      specOf({ name: 'Direct', others: [{ name: 'Public', typeOnly: true }] }),
      specOf({}),
    ];
    expect(pageFileNameFor(specs, 'Direct')).toBe('_direct.md');
    expect(pageFileNameFor(specs, 'Public')).toBe('_direct.md');
    expect(pageFileNameFor(specs, 'unknown')).toBeUndefined();
  });

  it('[DP-20] a name that is not a plain identifier or is a reserved file name has no page', () => {
    const rejected = [
      'status/ready',
      '..',
      'a b',
      'a.b',
      'a\\b',
      '',
      'a\u0000b',
      'á',
      '1a',
      'con',
      'CON',
      'Aux',
      'prn',
      'nul',
      'com1',
      'lpt9',
    ];
    for (const name of rejected) {
      expect(isSupportedPageName(name), JSON.stringify(name)).toBe(false);
      expect(pageFileName(name), JSON.stringify(name)).toBeUndefined();
    }
  });

  it('[DP-20] identifiers that only look like a reserved name have a page', () => {
    for (const name of ['$', '$a', 'a1', '_', '_1', 'com0', 'com10', 'lpt0', 'conf', 'nullable']) {
      expect(isSupportedPageName(name), name).toBe(true);
      expect(typeof pageFileName(name), name).toBe('string');
    }
  });

  it('[DP-20] only one file directly inside the folder counts as inside it', () => {
    expect(isInsideFolder('/r/docs', '/r/docs/op.md')).toBe(true);
    expect(isInsideFolder('/r/docs', '/r/docs/sub/op.md')).toBe(false);
    expect(isInsideFolder('/r/docs', '/r/op.md')).toBe(false);
    expect(isInsideFolder('/r/docs', '/r/docs/../op.md')).toBe(false);
  });
});
