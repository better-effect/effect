import { describe, expect, it } from '@rstest/core';
import type { Page, PageSpec } from '../doc-pages-model.ts';
import {
  buildPages,
  examplesOf,
  firstSentence,
  generatedPartOf,
  isInsideFolder,
  isPlaceholderExamples,
  isSupportedPageName,
  namesOnPage,
  pageFileName,
  pageFileNameFor,
  pageUrlPath,
  renderPage,
  titleOf,
} from '../doc-pages-render.ts';

const NOTICE = 'Exported as a type only: it cannot be used as a value.';
const PLACEHOLDER = '## Examples\n\nNo examples yet.\n';
const WRITTEN = '## Examples\n\n```ts\nhttpServer();\n```\n';
const CODE_SPAN = '```` ``` ```` represents the opening fence.';
const NO_PAGE =
  'has no page: its name is not a plain identifier (letters, digits, _ and $) or is a reserved file name';

const specOf = (changes: Partial<PageSpec>): PageSpec => ({
  name: 'run',
  kind: 'function',
  typeOnly: false,
  summary: 'Runs.',
  signature: ['export declare function run(): void;'],
  ...changes,
});

const RUN_SIGNATURE = 'export declare function run(): void;';
const CLOCK = specOf({
  name: 'fakeClock',
  summary: 'Makes a clock.',
  signature: ['export declare function fakeClock(): number;'],
});
const CLOCK_TYPE = specOf({
  name: 'FakeClock',
  kind: 'type',
  summary: 'A clock.',
  signature: ['export type FakeClock = number;'],
});

const singleOf = (changes: Partial<PageSpec>): Page => {
  const spec = specOf(changes);
  return { fileName: 'any.md', title: spec.name, specs: [spec] };
};

const pairOf = (first: PageSpec, second: PageSpec): Page => ({
  fileName: 'any.md',
  title: first.name,
  specs: [first, second],
});

const pageOf = (...lines: readonly string[]): string => [...lines, '', PLACEHOLDER].join('\n');

const serverHead = (summary: string, signature: string): string =>
  [
    '# httpServer',
    '',
    '## `httpServer`',
    '',
    summary,
    '',
    '```dts',
    signature,
    '```',
    '',
    '## `Httpserver`',
    '',
    'A server.',
    '',
    '```dts',
    'export type Httpserver = number;',
    '```',
    '',
    '',
  ].join('\n');

const expectSplit = (head: string, names: readonly string[]): void => {
  const text = `${head}${WRITTEN}`;
  expect([...new Set(namesOnPage(text))], head).toEqual(names);
  expect(generatedPartOf(text), head).toBe(head);
  expect(examplesOf(text), head).toBe(WRITTEN);
};

describe('tools/doc-pages-render', () => {
  it('[DP-01] a function page holds the title, the summary, the signature and the placeholder', () => {
    const signature = 'export declare function add(a: number, b: number): number;';
    expect(
      renderPage(singleOf({ name: 'add', summary: 'Adds two numbers.', signature: [signature] })),
    ).toBe(pageOf('# add', '', 'Adds two numbers.', '', '```dts', signature, '```'));
  });

  it('[DP-01] an interface page and a constant page use the same layout', () => {
    const shape = 'export interface Pair {\n    readonly left: number;\n}';
    expect(renderPage(singleOf({ name: 'Pair', summary: 'A pair.', signature: [shape] }))).toBe(
      pageOf('# Pair', '', 'A pair.', '', '```dts', shape, '```'),
    );
    const constant = 'export declare const ZERO = 0;';
    expect(renderPage(singleOf({ name: 'ZERO', summary: 'Zero.', signature: [constant] }))).toBe(
      pageOf('# ZERO', '', 'Zero.', '', '```dts', constant, '```'),
    );
  });

  it('[DP-01] several signature statements are separated by one blank line', () => {
    const first = 'export type Result = boolean;';
    const second = 'export declare const Result: number;';
    expect(renderPage(singleOf({ name: 'Result', signature: [first, second] }))).toBe(
      pageOf('# Result', '', 'Runs.', '', '```dts', first, '', second, '```'),
    );
  });

  it('[DP-01] the signature fence is one backtick longer than any run inside the signature', () => {
    const signature = 'export declare const run: "```";';
    expect(renderPage(singleOf({ signature: [signature] }))).toBe(
      pageOf('# run', '', 'Runs.', '', '````dts', signature, '````'),
    );
    expect(renderPage(singleOf({}))).toBe(
      pageOf('# run', '', 'Runs.', '', '```dts', RUN_SIGNATURE, '```'),
    );
  });

  it('[DP-01] a summary that would open a Markdown block is written as a paragraph', () => {
    const rows: readonly (readonly [string, string])[] = [
      ['````dts', '\\`\\`\\`\\`dts'],
      ['~~~ marks the fence.', '\\~\\~\\~ marks the fence.'],
      [CODE_SPAN, CODE_SPAN],
      ['## `run`', '\\## `run`'],
      ['> quoted words.', '\\> quoted words.'],
      ['- one item.', '\\- one item.'],
      ['+ one item.', '\\+ one item.'],
      ['* * *', '\\* * *'],
      ['---', '\\---'],
      ['12. Twelfth step.', '12\\. Twelfth step.'],
      ['1) First step.', '1\\) First step.'],
      ['[name]: target', '\\[name]: target'],
      ['<div> opens.', '\\<div> opens.'],
      ['`run` starts.', '`run` starts.'],
      ['1.5 times faster.', '1.5 times faster.'],
      ['-1 means none.', '-1 means none.'],
      ['[name] stays.', '[name] stays.'],
    ];
    for (const [summary, line] of rows) {
      expect(renderPage(singleOf({ summary })), summary).toBe(
        pageOf('# run', '', line, '', '```dts', RUN_SIGNATURE, '```'),
      );
    }
  });

  it('[DP-01] a summary that repeats the section heading of its own name does not move the split', () => {
    const page = renderPage(
      singleOf({
        name: 'httpServer',
        summary: '## `httpServer`',
        signature: ['export declare function httpServer(): `a\n## Examples\nb`;'],
      }),
    );
    expectSplit(page.slice(0, -PLACEHOLDER.length), ['httpServer']);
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
    expect(renderPage(singleOf({ summary: firstSentence('') }))).toContain(
      '# run\n\nNo summary yet.\n\n```dts\n',
    );
  });

  it('[DP-06] the file name is the export name in lower case with dashes', () => {
    const expected: readonly (readonly [string, string])[] = [
      ['fakeClock', 'fake-clock.md'],
      ['MAX_SIZE', 'max-size.md'],
      ['HTTPServer', 'http-server.md'],
      ['toJSON', 'to-json.md'],
      ['base64URL', 'base64-url.md'],
      ['DEFAULT_MEMO_CAPACITY', 'default-memo-capacity.md'],
      ['_internal', 'internal.md'],
      ['op', 'op.md'],
      ['$op', '$op.md'],
    ];
    for (const [name, file] of expected) {
      expect(pageFileName(name), name).toBe(file);
    }
  });

  it('[DP-06] a function and a type that differ only in case share the page of the function', () => {
    const server = specOf({ name: 'httpServer' });
    const serverType = specOf({ name: 'Httpserver', kind: 'type' });
    const other = specOf({ name: 'op' });
    expect(buildPages([serverType, other, CLOCK_TYPE, server, CLOCK])).toEqual({
      pages: [
        { fileName: 'fake-clock.md', title: 'fakeClock', specs: [CLOCK, CLOCK_TYPE] },
        { fileName: 'http-server.md', title: 'httpServer', specs: [server, serverType] },
        { fileName: 'op.md', title: 'op', specs: [other] },
      ],
      problems: [],
    });
  });

  it('[DP-06] a pair page has one section for each half and one examples block', () => {
    expect(renderPage(pairOf(CLOCK, CLOCK_TYPE))).toBe(
      pageOf(
        '# fakeClock',
        '',
        '## `fakeClock`',
        '',
        'Makes a clock.',
        '',
        '```dts',
        'export declare function fakeClock(): number;',
        '```',
        '',
        '## `FakeClock`',
        '',
        'A clock.',
        '',
        '```dts',
        'export type FakeClock = number;',
        '```',
      ),
    );
    const { pages } = buildPages([CLOCK, CLOCK_TYPE]);
    expect(pageFileNameFor(pages, 'fakeClock')).toBe('fake-clock.md');
    expect(pageFileNameFor(pages, 'FakeClock')).toBe('fake-clock.md');
    expect(pageFileNameFor(pages, 'unknown')).toBeUndefined();
  });

  it('[DP-06] names that share a file give one problem and no page', () => {
    const rows: readonly (readonly [readonly PageSpec[], string, string])[] = [
      [
        [specOf({ name: 'maxSize', kind: 'other' }), specOf({ name: 'MAX_SIZE', kind: 'other' })],
        'MAX_SIZE, maxSize',
        'max-size.md',
      ],
      [
        [specOf({ name: 'borrowed', kind: 'other' }), specOf({ name: 'Borrowed', kind: 'type' })],
        'Borrowed, borrowed',
        'borrowed.md',
      ],
      [[specOf({ name: 'toJson' }), specOf({ name: 'toJSON' })], 'toJSON, toJson', 'to-json.md'],
      [
        [specOf({ name: 'clock' }), specOf({ name: 'Clock', kind: 'other' })],
        'Clock, clock',
        'clock.md',
      ],
      [
        [
          specOf({ name: 'http_server' }),
          specOf({ name: 'httpServer' }),
          specOf({ name: 'Httpserver', kind: 'type' }),
        ],
        'Httpserver, httpServer, http_server',
        'http-server.md',
      ],
    ];
    const bystander = specOf({ name: 'zed' });
    for (const [specs, names, file] of rows) {
      expect(buildPages([...specs, bystander]), names).toEqual({
        pages: [{ fileName: 'zed.md', title: 'zed', specs: [bystander] }],
        problems: [
          `exports ${names} share the page file ${file}; each file needs one export, or one function and its type (DL-265)`,
        ],
      });
    }
  });

  it('[DP-06] the names on a page are its title and its section headings above the examples', () => {
    expect([...new Set(namesOnPage(renderPage(singleOf({}))))]).toEqual(['run']);
    expect([...new Set(namesOnPage(renderPage(pairOf(CLOCK, CLOCK_TYPE))))]).toEqual([
      'fakeClock',
      'FakeClock',
    ]);
    expect([...new Set(namesOnPage(`${renderPage(singleOf({}))}\n## \`ghost\`\n`))]).toEqual([
      'run',
    ]);
    expect(namesOnPage('A clock.\n\n## Examples\n')).toEqual([]);
    expect(namesOnPage('# run\n\nRuns.\n')).toEqual([]);
  });

  it('[DP-06] a heading line inside a signature is neither the boundary nor a name', () => {
    expectSplit(
      serverHead(
        'Starts.',
        'export declare function httpServer(): `a\n## Examples\n## `ghost`\nb`;',
      ),
      ['httpServer', 'Httpserver'],
    );
  });

  it('[DP-06] a summary line that looks like a fence is never read as one', () => {
    for (const summary of [CODE_SPAN, '```dts', '````dts', '~~~ marks the fence.']) {
      expectSplit(serverHead(summary, 'export declare function httpServer(): number;'), [
        'httpServer',
        'Httpserver',
      ]);
    }
  });

  it('[DP-06] the title of a page names its owner, and a text without a title line is rejected', () => {
    expect(titleOf('# FakeClock\n\nA clock.\n')).toBe('FakeClock');
    expect(() => titleOf('A clock.\n\n# FakeClock\n')).toThrow('the page has no title line');
    expect(() => titleOf('')).toThrow('the page has no title line');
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

  it('[DP-18] a type-only export says so between its summary and its signature', () => {
    expect(renderPage(singleOf({ typeOnly: true }))).toBe(
      pageOf('# run', '', 'Runs.', '', NOTICE, '', '```dts', RUN_SIGNATURE, '```'),
    );
    expect(renderPage(pairOf(CLOCK, { ...CLOCK_TYPE, typeOnly: true }))).toContain(
      `## \`FakeClock\`\n\nA clock.\n\n${NOTICE}\n\n\`\`\`dts\n`,
    );
    expect(renderPage(pairOf(CLOCK, CLOCK_TYPE))).not.toContain(NOTICE);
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
      '_',
      '__',
      '_con',
      'Con_',
    ];
    for (const name of rejected) {
      expect(isSupportedPageName(name), JSON.stringify(name)).toBe(false);
      expect(pageFileName(name), JSON.stringify(name)).toBeUndefined();
    }
  });

  it('[DP-20] an unsupported name is a problem and the other pages are still built', () => {
    const kept = specOf({ name: 'op' });
    expect(buildPages([specOf({ name: 'status/ready' }), kept])).toEqual({
      pages: [{ fileName: 'op.md', title: 'op', specs: [kept] }],
      problems: [`export status/ready ${NO_PAGE}`],
    });
  });

  it('[DP-20] identifiers that only look like a reserved name have a page', () => {
    for (const name of ['$', '$a', 'a1', '_1', 'com0', 'com10', 'lpt0', 'conf', 'nullable']) {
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
