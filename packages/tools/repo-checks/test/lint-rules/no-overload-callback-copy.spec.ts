import { describe, expect, it } from '@rstest/core';
import { BORROWED_ROWS } from '../../../../../tools/config/lint/borrowed.ts';
import { lintRule, reportsOfRule } from './support/local-rule-lint.ts';
import type { Report } from './support/local-rule-lint.ts';

const RULE = 'no-overload-callback-copy';
const RULE_ID = `local/${RULE}`;
const MESSAGE =
  'The implementation repeats the callback type of `predicate` from the preceding overload, which can trigger the clone check. Declare a private alias for that exact type before the first overload and its documentation, for example `type Predicate<T> = (value: T, index: number) => unknown`. Use the alias only on the implementation parameter, for example `predicate: Predicate<T>`. See https://github.com/better-effect/effect/issues/5355';
const SPLIT_MESSAGE =
  'The implementation repeats the callback type of `project` from the preceding overload, and a single alias can still trigger the clone check. Extract smaller private types before the first overload and its documentation so each copied run stays below 30 tokens, for example `type ProjectContext = { readonly signal: AbortSignal; readonly retries: number; readonly label: string }`. Declare the private callback with those types, for example `type Project<T, B> = (value: T, index: number, context: ProjectContext) => B | PromiseLike<B>`. Use the callback alias only on the implementation parameter, for example `project: Project<T, B>`. See https://github.com/better-effect/effect/issues/5355';

const text = (...lines: readonly string[]): string => lines.join('\n');

const reports = (code: string): readonly Report[] => reportsOfRule(RULE, code);

const reportsOfEach = (...sources: readonly string[]): readonly (readonly Report[])[] =>
  sources.map((code) => reports(code));

const diagnostics = (code: string) =>
  lintRule(RULE, code).map(({ ruleId, messageId, message, line, column, fix, suggestions }) => ({
    ruleId,
    messageId,
    message,
    line,
    column,
    fix,
    suggestions,
  }));

const diagnostic = (messageId: string, message: string, line: number, column: number) => ({
  ruleId: RULE_ID,
  messageId,
  message,
  line,
  column,
  fix: undefined,
  suggestions: undefined,
});

const pair = (overload: string, implementation: string = overload): string =>
  text(`${overload};`, `${implementation} { throw new Error(); }`);

const CALLBACK = '(value: T, index: number) => unknown';
const DOC = text(
  '/**',
  ' * Keeps the elements for which `predicate` gives a truthy value.',
  ' * @see https://better-effect.dev/api/stream/filter',
  ' */',
);
const BODY = text(
  '  return (source) =>',
  '    transform<T, T>(source, async (value, index) => {',
  '      const kept = Boolean(predicate(value, index));',
  "      return Promise.resolve(kept ? { kind: 'yield', value } : { kind: 'skip' });",
  '    });',
  '}',
);
const guard = (keyword = 'export function', parameter = 'predicate'): string =>
  text(
    `${keyword} filter<T, S extends T>(`,
    `  ${parameter}: (value: T, index: number) => value is S,`,
    '): Operator<T, S>',
  );
const ordinary = (
  annotation = CALLBACK,
  keyword = 'export function',
  parameter = 'predicate',
): string => `${keyword} filter<T>(${parameter}: ${annotation}): Operator<T, T>`;
const group = (
  implementation = CALLBACK,
  keyword = 'export function',
  parameter = 'predicate',
): string =>
  text(
    DOC,
    `${guard(keyword, parameter)};`,
    DOC,
    `${ordinary(CALLBACK, keyword, parameter)};`,
    `${ordinary(implementation, keyword, parameter)} {`,
    BODY,
  );
const ORIGINAL_REPORT: readonly Report[] = [['copied', 13, 27]];
const REPAIRED = text(`type Predicate<T> = ${CALLBACK};`, group('Predicate<T>'));

const separated = (separator: string): string =>
  text(`${guard()};${separator}${ordinary()};`, `${ordinary()} {`, BODY);

const WIDE_CALLBACK = text(
  '(value: T,',
  '  index: number,',
  '  page: number,',
  '  offset: number) => unknown',
);
const wide = (
  annotation = WIDE_CALLBACK,
  head = 'export function filter<T>',
  result = 'Operator<T, T>',
  parameter = 'predicate',
): string => `${head}(${parameter}: ${annotation}): ${result}`;
const WIDE_PAIR = pair(wide());
const LOCAL_WIDE_PAIR = pair(wide(WIDE_CALLBACK, 'function filter<T>'));
const WIDE_REPORT: readonly Report[] = [['copied', 5, 27]];

const CONTEXT =
  '{ readonly signal: AbortSignal; readonly retries: number; readonly label: string }';
const PROJECT = text(
  '(',
  '    value: T,',
  '    index: number,',
  `    context: ${CONTEXT},`,
  '  ) => B | PromiseLike<B>',
);
const THIRTY = text(
  '(value: T,',
  '    index: number,',
  '    context: { readonly signal: AbortSignal; readonly retries: number }',
  '  ) => B | PromiseLike<B>',
);
const SHORTER = THIRTY.replace('readonly retries', 'retries');
const COMPACT = THIRTY.replace('\n    index', ' index');
const mapSignature = (project: string): string =>
  text('export function map<T, B>(', `  project: ${project}`, '): B | PromiseLike<B>');
const mapPair = (overload: string, implementation: string = overload): string =>
  pair(mapSignature(overload), mapSignature(implementation));
const mixedSignature = (name: string, project: string): string =>
  text('export function map<T, B>(', `  next: () => void, ${name}: ${project}`, '): B');
const SPLIT_REPAIR = text(
  `type ProjectContext = ${CONTEXT};`,
  'type Project<T, B> = (value: T, index: number, context: ProjectContext) => B | PromiseLike<B>;',
  mapPair(PROJECT, 'Project<T, B>'),
);

describe('no-overload-callback-copy', () => {
  it('[OCB-01] the implementation header copied from the overload group is reported on its callback with the whole message and no edit', () => {
    expect(diagnostics(group())).toStrictEqual([diagnostic('copied', MESSAGE, 13, 27)]);
  });

  it('[OCB-02] a private alias on the implementation parameter is silent and the original group is not', () => {
    expect(reportsOfEach(REPAIRED, group())).toStrictEqual([[], ORIGINAL_REPORT]);
  });

  it('[OCB-03] headers that differ in one part are silent and identical headers are reported', () => {
    const constrained = wide(WIDE_CALLBACK, 'export function filter<T extends object>');
    expect(
      reportsOfEach(
        pair(wide(), wide(WIDE_CALLBACK, undefined, 'Operator<T, unknown>')),
        pair(wide(), constrained),
        pair(wide(), wide(WIDE_CALLBACK, 'export function keep<T>')),
        pair(wide(), wide(WIDE_CALLBACK, undefined, undefined, 'test')),
        pair(wide(), wide(WIDE_CALLBACK.replace('unknown', 'boolean'))),
        pair(wide(), wide(WIDE_CALLBACK, 'function filter<T>')),
        pair(wide(), wide(WIDE_CALLBACK, 'export async function filter<T>')),
        pair(constrained),
        WIDE_PAIR,
      ),
    ).toStrictEqual([[], [], [], [], [], [], [], [['copied', 5, 42]], WIDE_REPORT]);
  });

  it('[OCB-04] an implementation with no adjacent overload of its own in the same statement list is silent', () => {
    const local = wide(WIDE_CALLBACK, 'function filter<T>');
    const implementation = `${local} { throw new Error(); }`;
    expect(
      reportsOfEach(
        '',
        implementation,
        text(`${local};`, 'const gap = 1;', implementation),
        text('{', `${local};`, '}', '{', implementation, '}'),
        text(`${local};`, '{', implementation, '}'),
        text(`${wide()};`, `${wide()};`),
        text(`declare ${local};`, `declare ${local};`),
        text(`declare ${local};`, implementation),
        text(implementation, `${wide(WIDE_CALLBACK, 'function keep<T>')} { throw new Error(); }`),
        LOCAL_WIDE_PAIR,
      ),
    ).toStrictEqual([[], [], [], [], [], [], [], [], [], [['copied', 5, 20]]]);
  });

  it('[OCB-05] a first span of 29 tokens is silent and spans of 30 and 31 tokens are reported', () => {
    expect(
      reportsOfEach(
        group(CALLBACK, 'function'),
        group(),
        group(CALLBACK, 'export function', 'predicate?'),
      ),
    ).toStrictEqual([[], ORIGINAL_REPORT, ORIGINAL_REPORT]);
  });

  it('[OCB-06] a first span needs a distance of three lines, counted over CRLF and comment lines', () => {
    expect(
      reportsOfEach(
        separated('\n\n'),
        separated('\n\n\n'),
        separated('\n\n\n\n'),
        separated('\n\n\n').replaceAll('\n', '\r\n'),
        separated('\n// one\n// two\n'),
      ),
    ).toStrictEqual([
      [],
      [['copied', 7, 27]],
      [['copied', 8, 27]],
      [['copied', 7, 27]],
      [['copied', 7, 27]],
    ]);
  });

  it('[OCB-07] a long enough header with no earlier overload is reported and its alias repair is silent', () => {
    const repaired = text(`type Wide<T> = ${WIDE_CALLBACK};`, pair(wide(), wide('Wide<T>')));
    expect(reportsOfEach(WIDE_PAIR, repaired)).toStrictEqual([WIDE_REPORT, []]);
  });

  it('[OCB-08] a group in a deeper block or after another group is reported once on each run', () => {
    const nested = text(
      'export function before(): void;',
      'export function before(): void {}',
      'export function outer(): void {',
      '  if (ready) {',
      LOCAL_WIDE_PAIR,
      '  }',
      '}',
    );
    const mixed = text(
      `type Wide<T> = ${WIDE_CALLBACK};`,
      pair(wide(), wide('Wide<T>')),
      pair(wide(WIDE_CALLBACK, 'export function keep<T>')),
    );
    expect(reportsOfEach(nested, nested, mixed)).toStrictEqual([
      [['copied', 9, 20]],
      [['copied', 9, 20]],
      [['copied', 14, 25]],
    ]);
  });

  it('[OCB-09] quoted, commented and value uses of a signature are silent and a comment between the pair hides nothing', () => {
    const quoted = text(`const source = ${JSON.stringify(group())};`, `/* ${WIDE_PAIR} */`);
    const uses = text(
      'run(filter);',
      'const alias = filter;',
      'target = filter;',
      'type Filter = typeof filter;',
      'void filter;',
      'new filter();',
      "filter['call'](null);",
      'filter?.(null);',
      'const loose = filter as unknown;',
      'filter!(null);',
      'const checked = filter satisfies unknown;',
      'export { filter };',
    );
    const commented = text(`${wide()};`, '/* note */', `${wide()} { throw new Error(); }`);
    expect(reportsOfEach(quoted, uses, commented)).toStrictEqual([[], [], [['copied', 6, 27]]]);
  });

  it('[OCB-10] only a direct function annotation is reported, and optional or nested generic differences are silent', () => {
    const union = `(${WIDE_CALLBACK}) | string`;
    const callSignature = text(
      '{ (value: T,',
      '  index: number,',
      '  page: number,',
      '  offset: number): unknown }',
    );
    const optional = WIDE_CALLBACK.replace('offset:', 'offset?:');
    const generic = text(
      '<U>(value: U,',
      '  index: number,',
      '  page: number,',
      '  offset: T) => U',
    );
    const renamed = generic.replace('<U>(value: U,', '<V>(value: V,').replace('=> U', '=> V');
    expect(
      reportsOfEach(
        pair(wide(union)),
        pair(wide(callSignature)),
        pair(wide(), wide(optional)),
        pair(wide(generic), wide(renamed)),
        pair(wide(`(${WIDE_CALLBACK})`)),
        pair(wide(generic)),
      ),
    ).toStrictEqual([[], [], [], [], WIDE_REPORT, WIDE_REPORT]);
  });

  it('[OCB-11] empty, parameterless, bodiless and unrelated sources are silent and a syntax error stays fatal', () => {
    const parameterless = text(
      'export function pick<',
      '  A, B, C, D, E, F, G, H,',
      '  I, J, K, L, M, N, O, P,',
      '>(): Map<A, B>',
    );
    const members = text(
      'class Reader {',
      `  read(predicate: ${WIDE_CALLBACK}): void;`,
      `  read(predicate: ${WIDE_CALLBACK}): void {}`,
      '}',
    );
    expect(reportsOfEach('', pair(parameterless), `${wide()};`, members, WIDE_PAIR)).toStrictEqual([
      [],
      [],
      [],
      [],
      WIDE_REPORT,
    ]);
    expect(
      lintRule(RULE, 'export function filter<T>(predicate: ').map(({ ruleId, fatal }) => [
        ruleId,
        fatal,
      ]),
    ).toStrictEqual([[null, true]]);
  });

  it('[OCB-12] the repository runs the rule in oxlint as an error on changed sources at the root and in the changed gate', () => {
    expect(reports(group())).toStrictEqual(ORIGINAL_REPORT);
    expect(BORROWED_ROWS.filter((row) => row.id === RULE_ID)).toStrictEqual([
      {
        id: RULE_ID,
        host: ['oxlint'],
        internal: [
          { gate: 'root', level: 'error', files: ['src', 'tool-package-src'] },
          { gate: 'changed', level: 'error', files: ['src', 'tool-package-src'] },
        ],
      },
    ]);
  });

  it('[OCB-13] imports, re-exports and type positions are silent beside a real group with qualified and constrained types', () => {
    const preamble = [
      "import { filter as first } from './first.ts';",
      "import { filter as second } from './second.ts';",
      "import * as stream from './stream.ts';",
      "import operator from 'pkg/operator';",
      "import type { Shape } from './shape.ts';",
      "export { filter as third } from './third.ts';",
      "export type { Shape as Public } from './shape.ts';",
      'export const table = { nested: { first, second, operator } };',
      'export interface Box<T> extends Shape { filter?(predicate: (value: T) => T): void }',
      'export class Holder implements Shape {}',
      'export type Query = typeof stream.filter;',
    ];
    const signature = wide(
      WIDE_CALLBACK,
      'export function filter<T extends stream.Shape>',
      'typeof stream.filter<T>',
    );
    expect(reportsOfEach(text(...preamble), text(...preamble, pair(signature)))).toStrictEqual([
      [],
      [['copied', preamble.length + 5, 48]],
    ]);
  });

  it('[OCB-14] two callbacks in one header are each reported once with their own name', () => {
    const signature = text(
      'export function both<T>(keep: (value: T, index: number) => boolean,',
      '  change: <U>(value: U, index: number) => T,',
      '  depth: number,',
      '  limit: number): Operator<T, T>',
    );
    expect(diagnostics(pair(signature))).toStrictEqual([
      diagnostic('copied', MESSAGE.replaceAll('predicate', 'keep'), 5, 25),
      diagnostic('copied', MESSAGE.replaceAll('predicate', 'change'), 6, 3),
    ]);
  });

  it('[OCB-15] a callback long enough to clone alone gets the split message and both private repairs are silent', () => {
    expect(diagnostics(mapPair(PROJECT))).toStrictEqual([diagnostic('split', SPLIT_MESSAGE, 9, 3)]);
    const single = text(`type Project<T, B> = ${PROJECT};`, mapPair(PROJECT, 'Project<T, B>'));
    expect(reportsOfEach(SPLIT_REPAIR, single)).toStrictEqual([[], []]);
  });

  it('[OCB-16] the split message needs 30 callback tokens over three lines in either header', () => {
    expect(
      reportsOfEach(
        mapPair(SHORTER),
        mapPair(THIRTY),
        mapPair(COMPACT),
        mapPair(THIRTY, COMPACT),
        mapPair(COMPACT, THIRTY),
      ),
    ).toStrictEqual([
      [['copied', 8, 3]],
      [['split', 8, 3]],
      [['copied', 7, 3]],
      [['split', 8, 3]],
      [['split', 7, 3]],
    ]);
  });

  it('[OCB-17] a short and a long callback in one header get their own messages under any name', () => {
    const changed = PROJECT.replace('label: string', 'label: number');
    expect(
      reportsOfEach(
        pair(mixedSignature('project', PROJECT)),
        pair(mixedSignature('run', PROJECT)),
        pair(mixedSignature('project', PROJECT), mixedSignature('project', changed)),
      ),
    ).toStrictEqual([
      [
        ['copied', 9, 3],
        ['split', 9, 21],
      ],
      [
        ['copied', 9, 3],
        ['split', 9, 21],
      ],
      [],
    ]);
  });

  it('[OCB-18] default exports and namespace bodies are silent and the same pair in a block is reported', () => {
    expect(
      reportsOfEach(
        pair(wide(WIDE_CALLBACK, 'export default function filter<T>')),
        text('namespace Local {', WIDE_PAIR, '}'),
        text('namespace Local {', LOCAL_WIDE_PAIR, '}'),
        text('{', LOCAL_WIDE_PAIR, '}'),
      ),
    ).toStrictEqual([[], [], [], [['copied', 6, 20]]]);
  });

  it('[OCB-19] a group nested in another implementation is reported after it, and unresolved types count as written', () => {
    const inner = mapPair(PROJECT).replaceAll('export function', 'function');
    const outer = text(`${wide()};`, `${wide()} {`, inner, '}');
    const unresolved = text(
      '(value: Missing & {',
      '  [key: string]: any;',
      '  label?: T;',
      '}) => unknown',
    );
    expect(
      reportsOfEach(
        outer,
        pair(wide(unresolved)),
        pair(wide(unresolved), wide(unresolved.replace('label?: T', 'label?: string'))),
      ),
    ).toStrictEqual([
      [
        ['copied', 5, 27],
        ['split', 17, 3],
      ],
      WIDE_REPORT,
      [],
    ]);
  });
});
