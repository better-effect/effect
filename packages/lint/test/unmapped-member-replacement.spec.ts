import { describe, expect, it } from '@rstest/core';
import { rowOf } from '../src/catalogue.ts';
import { MAPPING, MODULE_FATES } from '../src/mapping.ts';
import { migrateImportsRule } from '../src/rules/migrate-imports.ts';
import { reportedDiagnostics } from './support/options.ts';
import { replacementProblems } from './support/replacement-text.ts';
import type { ReplacementProblem } from './support/replacement-text.ts';

const UNKNOWN_MEMBER = 'noSuchMember';
const MEMBER_PLACEHOLDER = '`{{api}}`';
const GUIDE_LINK_TAIL = /; see `#[^`]*`$/;
const CODE_SPAN = /`[^`]+`/;

const UNLISTED_MESSAGE =
  "`unstable/http/HttpClient.get` belongs to an effect module that the migration table does not list. Fix: Write an op that does the work of `unstable/http/HttpClient.get`: `op('callService')(async ({ use }) => { … })`; see `#not-yet-covered`";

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

const BRANCHING_TEXTS: readonly (readonly [string, string])[] = [
  [
    'validate',
    "`const rs = await use(allSettled(items.map(check), { concurrency: 1 })); const errors = rs.flatMap((r) => (r.kind === 'failure' ? [r.error] : [])); if (errors.length) return fail(new Invalid({ errors })); return rs.flatMap((r) => (r.kind === 'ok' ? [r.value] : []))`",
  ],
  ['findFirst', '`for (const x of xs) if (await use(check(x))) return x; return undefined`'],
  ['findFirstFilter', '`for (const x of xs) if (await use(check(x))) return x; return undefined`'],
  [
    'fromResult',
    "`if (r.kind === 'ok') return r.value; if (r.kind === 'failure') return fail(r.error); return panic(causeOf(r))`",
  ],
  [
    'matchEffect',
    "`const r = await use(asResult(sub)); if (r.kind === 'ok') return use(onSuccess(r.value)); if (r.kind === 'failure') return use(onFailure(r.error)); return panic(causeOf(r))`",
  ],
];

function manualMessage(member: string, text: string): string {
  return `\`Effect.${member}\` has no automatic migration. Fix: Rewrite \`Effect.${member}\` by hand. Replacement: ${text}; see \`#not-yet-covered\``;
}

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
  it('[UMT-01] each manual member entry of migrate-imports is reported with its replacement', () => {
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

  it('[UMT-02] [regression] an unknown member of a module with a fate is told the replacement of the module', () => {
    const fates = MODULE_FATES.filter((fate) => fate.module !== 'ManagedRuntime');
    const source = [
      ...fates.map((fate, index) => `import * as M${String(index)} from 'effect/${fate.module}';`),
      ...fates.map((_, index) => `void M${String(index)}.${UNKNOWN_MEMBER};`),
    ].join('\n');
    const messages = messagesByLine(source);
    const unnamed = fates
      .filter(
        (fate, index) => messages.get(fates.length + index + 1)?.includes(fate.target) !== true,
      )
      .map((fate) => fate.module);

    expect(fates.length).toBeGreaterThan(0);
    expect(unnamed).toStrictEqual([]);
  });

  it('[UMT-03] a bare member with an automatic migration is told the replacement of its entry', () => {
    const messages = importMessages(
      ["import { Effect } from 'effect';", 'export const probed = Effect.ignore;'].join('\n'),
    );

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("orElse(sub, () => op('ignoreFailure')(async () => undefined))");
  });

  it('[UMT-04] no text that a finding can print has a replacement problem', () => {
    const entryTexts = MAPPING.map((entry): readonly [string, string] => [
      entry.key,
      entry.replacement,
    ]);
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

  it('[UMT-05] [regression] the text check flags each bad form and accepts good text', () => {
    const missed = BAD_TEXTS.filter(
      ([problem, text]) => !replacementProblems(text).includes(problem),
    );
    const refused = GOOD_TEXTS.filter((text) => replacementProblems(text).length > 0);

    expect(missed).toStrictEqual([]);
    expect(refused).toStrictEqual([]);
  });

  it('[UMT-06] a member of an unlisted module is told to write an op that does its work', () => {
    const source = [
      "import * as HttpClient from 'effect/unstable/http/HttpClient';",
      'HttpClient.get(url);',
    ].join('\n');

    expect(importMessages(source)).toStrictEqual([UNLISTED_MESSAGE]);
  });

  it('[UMT-07] each message that names a member gives a replacement or code in its fix', () => {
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

  it('[UMT-08] a replacement that branches reads the error of a failure only and returns on each path', () => {
    const reported = BRANCHING_TEXTS.map(([member]) => [
      member,
      importMessages(["import { Effect } from 'effect';", `void Effect.${member};`].join('\n')),
    ]);
    const expected = BRANCHING_TEXTS.map(([member, text]) => [
      member,
      [manualMessage(member, text)],
    ]);

    expect(reported).toStrictEqual(expected);
  });
});
