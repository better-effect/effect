import { describe, expect, it } from '@rstest/core';
import { rowOf } from '../src/catalogue.ts';
import { lookup, MAPPING, MODULE_FATES } from '../src/mapping.ts';
import { migrateImportsRule } from '../src/rules/migrate-imports.ts';
import { reportedDiagnostics } from './support/options.ts';
import { replacementProblems } from './support/replacement-text.ts';
import type { ReplacementProblem } from './support/replacement-text.ts';

const UNKNOWN_MEMBER = 'noSuchMember';
const MEMBER_PLACEHOLDER = '`{{api}}`';
const GUIDE_LINK_TAIL = /; see `#[^`]*`$/;
const CODE_SPAN = /`[^`]+`/;

const UNLISTED_MESSAGE =
  "`unstable/http/HttpClient.get` belongs to an effect module that the migration table does not list. Fix: Write an op that does the work of `unstable/http/HttpClient.get`: `op('name')(async ({ use }) => { … })`; see `#not-yet-covered`";

const BAD_TEXTS: readonly (readonly [ReplacementProblem, string])[] = [
  ['empty', ''],
  ['empty', '   '],
  ['cut', 'the platform clock and …'],
  ['cut', 'guard it with `semaphore(1)'],
  ['link-only', '`#imports`'],
  ['link-only', 'https://example.com/guide#imports'],
  ['open-question', 'branch on the `Result` (Q-C08-02)'],
  ['other-row', 'the non-eager row of the same name; e.g. `map(sub, f)`'],
  ['op-not-used', '`const o = await settle(sub)`'],
  ['op-not-used', '`const r = await asResult(sub)`'],
  ['op-unnamed', '`op()(async () => undefined)`'],
  ['op-unnamed', '`op<{ errors: NotFound; deps: { db: Db } }>()(async ({ deps }) => { … })`'],
  ['op-unnamed', '`op<{ errors: NotFound }>()`'],
];

const GOOD_TEXTS: readonly string[] = [
  '`map(sub, f)`',
  '`scope(async (s) => { … })`: `s` is the scope handle',
  'see `#imports` and build it with `wire`',
  'sibling proposal N-C09-01',
  '`const o = await use(settle(sub))`',
  '`const r = await use(asResult(sub))`',
  "`op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e))`",
  "`op<{ errors: NotFound; deps: { db: Db } }>('loadUser')(async ({ deps }) => { … })`",
];

function diagnosticsOf(source: string) {
  return reportedDiagnostics('migrate-imports', migrateImportsRule, source, 'src/runtime.js');
}

function messagesByLine(source: string): ReadonlyMap<number, string> {
  return new Map(diagnosticsOf(source).map((diagnostic) => [diagnostic.line, diagnostic.message]));
}

function importMessages(source: string): readonly string[] {
  return diagnosticsOf(source).map((diagnostic) => diagnostic.message);
}

describe('the replacement of an unmapped member', () => {
  it('[UR-01] each manual member entry of migrate-imports is reported with its replacement', () => {
    const entries = MAPPING.filter(
      (entry) => entry.fix === 'manual' && entry.rule === 'migrate-imports' && entry.member !== '',
    );
    const modules = [...new Set(entries.map((entry) => entry.module))];
    const source = [
      `import { ${modules.join(', ')} } from 'effect';`,
      ...entries.map((entry) => `void ${entry.module}.${entry.member};`),
    ].join('\n');
    const messages = messagesByLine(source);
    const unnamed = entries
      .filter((entry, index) => messages.get(index + 2)?.includes(entry.replacement) !== true)
      .map((entry) => entry.key);

    expect(entries.length).toBeGreaterThan(0);
    expect(unnamed).toStrictEqual([]);
  });

  it('[UR-02] an unknown member of a module with a fate is told the replacement of the module', () => {
    const fates = MODULE_FATES.filter((fate) => fate.module !== 'ManagedRuntime');
    const source = [
      ...fates.map((fate, index) => `import * as M${String(index)} from 'effect/${fate.module}';`),
      ...fates.map((_, index) => `void M${String(index)}.${UNKNOWN_MEMBER};`),
    ].join('\n');
    const messages = messagesByLine(source);
    const unnamed = fates
      .filter((fate, index) => {
        const replacement = lookup(fate.module, '')?.replacement ?? fate.target;
        return messages.get(fates.length + index + 1)?.includes(replacement) !== true;
      })
      .map((fate) => fate.module);

    expect(fates.length).toBeGreaterThan(0);
    expect(unnamed).toStrictEqual([]);
  });

  it('[UR-03] an unknown member of TestClock is told to use fakeClock', () => {
    const messages = importMessages(
      ["import { TestClock } from 'effect';", `void TestClock.${UNKNOWN_MEMBER};`].join('\n'),
    );

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('fakeClock');
  });

  it('[UR-04] no text that a finding can print has a replacement problem', () => {
    const entryTexts = MAPPING.filter(
      (entry) => entry.fix === 'manual' || entry.rule === 'migrate-imports' || entry.member === '',
    ).map((entry): readonly [string, string] => [entry.key, entry.replacement]);
    const fateTexts = MODULE_FATES.map((fate): readonly [string, string] => [
      fate.module,
      fate.target,
    ]);
    const flagged = [...entryTexts, ...fateTexts]
      .map(([key, text]) => ({ key, problems: replacementProblems(text) }))
      .filter((row) => row.problems.length > 0);

    expect(entryTexts.length).toBeGreaterThan(0);
    expect(fateTexts.length).toBeGreaterThan(0);
    expect(flagged).toStrictEqual([]);
  });

  it('[UR-05] [regression] the text check flags each bad form and accepts good text', () => {
    const missed = BAD_TEXTS.filter(
      ([problem, text]) => !replacementProblems(text).includes(problem),
    );
    const refused = GOOD_TEXTS.filter((text) => replacementProblems(text).length > 0);

    expect(missed).toStrictEqual([]);
    expect(refused).toStrictEqual([]);
  });

  it('[UR-06] a member of an unlisted module is told to write an op that does its work', () => {
    const source = [
      "import * as HttpClient from 'effect/unstable/http/HttpClient';",
      'HttpClient.get(url);',
    ].join('\n');

    expect(importMessages(source)).toStrictEqual([UNLISTED_MESSAGE]);
  });

  it('[UR-07] each message that names a member gives a replacement or code in its fix', () => {
    const named = Object.entries(rowOf('migrate-imports')?.messages ?? {}).filter(([, message]) =>
      `${message.what} ${message.fix}`.includes('{{api}}'),
    );
    const linkOnly = named
      .filter(([, message]) => {
        const rest = message.fix.replaceAll(MEMBER_PLACEHOLDER, '').replace(GUIDE_LINK_TAIL, '');
        return !rest.includes('{{replacement}}') && !CODE_SPAN.test(rest);
      })
      .map(([messageId]) => messageId);

    expect(named.length).toBeGreaterThan(0);
    expect(linkOnly).toStrictEqual([]);
  });
});
