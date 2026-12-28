import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { keepingComments } from '../../src/kit/keep-comments.ts';
import { lookup } from '../../src/mapping.ts';
import { MESSAGE_KEYS } from '../../src/mapping/site-keys.ts';
import { migrateCombinatorsRule } from '../../src/rules/migrate-combinators.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { migratePipeRule } from '../../src/rules/migrate-pipe.ts';

const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');
const CORE_ALIASES = "import { tap as change, map as mapOp } from '@better-effect/core';";
const SHIELD_ALIAS = "import { shield as protect } from '@better-effect/core';";

const valid: ValidCase[] = [
  {
    name: '[SH-08] [regression] uninterruptibleMask and its restore calls stay as written',
    code: withHeader('const run = Effect.uninterruptibleMask((restore) => restore(commit));'),
  },
  {
    name: '[SH-08] [regression] interruptibleMask stays as written',
    code: withHeader('const run = Effect.interruptibleMask((restore) => restore(commit));'),
  },
  {
    name: '[SH-08] [regression] interruptible stays as written',
    code: withHeader('const run = Effect.interruptible(commit);'),
  },
  {
    name: '[SH-17] [regression] a local object named Effect with an uninterruptible member is not core code',
    code: lines(
      'const Effect = { uninterruptible: (op: unknown) => op };',
      'Effect.uninterruptible(commit);',
    ),
  },
  {
    name: '[SH-17] [regression] a call that is already shield is left alone',
    code: withHeader('const done = shield(commit);'),
  },
];

const converted: InvalidCase[] = [
  {
    name: '[SH-01] an uninterruptible region becomes shield, so the op runs to the end and the caller then ends aborted',
    code: withHeader('const done = Effect.uninterruptible(commit);'),
    errors: [report('autoShield')],
    output: withHeader('const done = shield(commit);'),
  },
  {
    name: '[SH-02] the named import uninterruptible from effect/Effect becomes a shield call',
    code: lines(
      "import { uninterruptible } from 'effect/Effect';",
      'const done = uninterruptible(commit);',
    ),
    errors: [report('autoShield')],
    output: lines(
      "import { uninterruptible } from 'effect/Effect';",
      'const done = shield(commit);',
    ),
  },
  {
    name: '[SH-03] a sequence argument keeps its parentheses',
    code: withHeader('const done = Effect.uninterruptible((first, commit));'),
    errors: [report('autoShield')],
    output: withHeader('const done = shield((first, commit));'),
  },
  {
    name: '[SH-03] explicit type arguments are kept',
    code: withHeader('const done = Effect.uninterruptible<Done, Failed>(commit);'),
    errors: [report('autoShield')],
    output: withHeader('const done = shield<Done, Failed>(commit);'),
  },
  {
    name: '[SH-03] a comment inside the argument list is kept',
    code: withHeader('const done = Effect.uninterruptible(commit /* keep */);'),
    errors: [report('autoShield')],
    output: withHeader('const done = shield(commit /* keep */);'),
  },
  {
    name: '[SH-04] nested regions are converted from the inside out, the outer one waits first',
    code: withHeader('const done = Effect.uninterruptible(Effect.uninterruptible(commit));'),
    errors: [report('pendingInner'), report('autoShield')],
    output: withHeader('const done = Effect.uninterruptible(shield(commit));'),
    followUp: true,
  },
  {
    name: '[SH-04] a region around a finished shield becomes a second shield and is not flattened',
    code: withHeader('const done = Effect.uninterruptible(shield(commit));'),
    errors: [report('autoShield')],
    output: withHeader('const done = shield(shield(commit));'),
  },
  {
    name: '[SH-05] a region around a call that another rule rewrites first reports pendingInner only',
    code: withHeader(
      'const done = Effect.uninterruptible(Effect.gen(function* () { return yield* commit; }));',
    ),
    errors: [report('pendingInner')],
    output: null,
  },
  {
    name: '[SH-06] a region returned from a flatMap callback is rewritten there too',
    code: withHeader(
      'const done = Effect.flatMap(load, (value) => Effect.uninterruptible(save(value)));',
    ),
    errors: [report('pendingInner'), report('autoShield')],
    output: withHeader('const done = Effect.flatMap(load, (value) => shield(save(value)));'),
    followUp: true,
  },
  {
    name: '[SH-16] a region yielded in a generator and bound to a name is rewritten and the generator stays',
    code: withHeader(
      'const done = Effect.gen(function* () { const r = yield* Effect.uninterruptible(commit); return r; });',
    ),
    errors: [report('autoShield')],
    output: withHeader(
      'const done = Effect.gen(function* () { const r = yield* shield(commit); return r; });',
    ),
    followUp: true,
  },
  {
    name: '[SH-16] a region yielded as a bare statement is rewritten and the generator stays',
    code: withHeader(
      'const done = Effect.gen(function* () { yield* Effect.uninterruptible(commit); });',
    ),
    errors: [report('autoShield')],
    output: withHeader('const done = Effect.gen(function* () { yield* shield(commit); });'),
    followUp: true,
  },
];

const refused: InvalidCase[] = [
  {
    name: '[SH-07] a region with no argument is reported and not changed',
    code: withHeader('const done = Effect.uninterruptible();'),
    errors: [report('fallbackCombinator')],
    output: null,
  },
  {
    name: '[SH-07] a region with two arguments is reported and not changed',
    code: withHeader('const done = Effect.uninterruptible(first, commit);'),
    errors: [report('fallbackCombinator')],
    output: null,
  },
  {
    name: '[SH-11] a callback parameter named like the emitted shield alias stops the rewrite at that site',
    code: lines(
      HEADER.trimEnd(),
      SHIELD_ALIAS,
      'const done = (protect: unknown) => Effect.uninterruptible(commit);',
    ),
    errors: [report('fallbackCombinator')],
    output: null,
  },
  {
    name: '[SH-11] an unshadowed region in the same file reuses the existing shield alias',
    code: lines(
      HEADER.trimEnd(),
      SHIELD_ALIAS,
      'const shadowed = (protect: unknown) => Effect.uninterruptible(commit);',
      'const free = Effect.uninterruptible(commit);',
    ),
    errors: [report('fallbackCombinator'), report('autoShield')],
    output: lines(
      HEADER.trimEnd(),
      SHIELD_ALIAS,
      'const shadowed = (protect: unknown) => Effect.uninterruptible(commit);',
      'const free = protect(commit);',
    ),
    followUp: true,
  },
  {
    name: '[SH-11] a shadowed tap alias reports fallbackCombinator and changes nothing',
    code: lines(
      HEADER.trimEnd(),
      CORE_ALIASES,
      'const run = (change: unknown) => Effect.tap(load, log);',
    ),
    errors: [report('fallbackCombinator')],
    output: null,
  },
  {
    name: '[SH-11] a shadowed map alias reports fallbackCombinator and changes nothing',
    code: lines(
      HEADER.trimEnd(),
      CORE_ALIASES,
      'const run = (mapOp: unknown) => Effect.map(load, f);',
    ),
    errors: [report('fallbackCombinator')],
    output: null,
  },
  {
    name: '[SH-11] [regression] an unshadowed tap becomes the existing alias',
    code: lines(HEADER.trimEnd(), CORE_ALIASES, 'const run = Effect.tap(load, log);'),
    errors: [report('autoCombinator')],
    output: lines(HEADER.trimEnd(), CORE_ALIASES, 'const run = change(load, log);'),
  },
  {
    name: '[SH-11] a type-only declaration import of shield is not a callable name',
    code: lines(
      HEADER.trimEnd(),
      "import type { shield as protect } from '@better-effect/core';",
      'const done = Effect.uninterruptible(commit);',
    ),
    errors: [report('fallbackCombinator')],
    output: null,
  },
  {
    name: '[SH-11] a type-only specifier import of shield is not a callable name',
    code: lines(
      HEADER.trimEnd(),
      "import { type shield as protect } from '@better-effect/core';",
      'const done = Effect.uninterruptible(commit);',
    ),
    errors: [report('fallbackCombinator')],
    output: null,
  },
  {
    name: '[SH-12] a callee comment after the dot is written back in front of shield',
    code: withHeader('const done = Effect./* reason */uninterruptible(commit);'),
    errors: [report('autoShield')],
    output: withHeader('const done = /* reason */ shield(commit);'),
  },
  {
    name: '[SH-12] callee comments on both sides of the dot are all kept',
    code: withHeader('const done = Effect /* a */ . /* b */ uninterruptible(commit);'),
    errors: [report('autoShield')],
    output: withHeader('const done = /* a */ /* b */ shield(commit);'),
  },
  {
    name: '[SH-12] a line comment inside the callee withholds the fix',
    code: withHeader(
      lines('function choose() {', '  return Effect // why', '    .uninterruptible(commit);', '}'),
    ),
    errors: [report('fallbackCombinator')],
    output: null,
  },
  {
    name: '[SH-12] a block comment that spans lines inside the callee withholds the fix',
    code: withHeader(lines('const done = Effect./* first', 'second */uninterruptible(commit);')),
    errors: [report('fallbackCombinator')],
    output: null,
  },
  {
    name: '[SH-12] a lint directive inside the callee withholds the fix',
    code: withHeader(
      'const done = Effect./* eslint-disable-next-line no-undef */uninterruptible(commit);',
    ),
    errors: [report('fallbackCombinator')],
    output: null,
  },
];

const layouts: InvalidCase[] = [
  {
    name: '[SH-14] parentheses around the qualifier go with the callee',
    code: withHeader('const result = ((Effect)).uninterruptible(commit);'),
    errors: [report('autoShield')],
    output: withHeader('const result = shield(commit);'),
  },
  {
    name: '[SH-14] a line break inside the callee goes with it and the function still returns the call',
    code: withHeader(lines('function choose() { return Effect', '  .uninterruptible(commit); }')),
    errors: [report('autoShield')],
    output: withHeader('function choose() { return shield(commit); }'),
  },
  {
    name: '[SH-14] a parenthesised callee keeps its parentheses around the new name',
    code: withHeader('const result = (Effect.uninterruptible)(commit);'),
    errors: [report('autoShield')],
    output: withHeader('const result = (shield)(commit);'),
  },
  {
    name: '[SH-15] a space is added where return would join the new name',
    code: withHeader('function choose() { return((Effect)).uninterruptible(commit); }'),
    errors: [report('autoShield')],
    output: withHeader('function choose() { return shield(commit); }'),
  },
  {
    name: '[SH-15] a space keeps a division from becoming a line comment',
    code: withHeader('const ratio = total/((Effect))./* reason */uninterruptible(commit);'),
    errors: [report('autoShield')],
    output: withHeader('const ratio = total/ /* reason */ shield(commit);'),
  },
  {
    name: '[SH-15] no space is added inside call parentheses',
    code: withHeader('consume(((Effect)).uninterruptible(commit));'),
    errors: [report('autoShield')],
    output: withHeader('consume(shield(commit));'),
  },
  {
    name: '[SH-15] no space is added before a parenthesised callee',
    code: withHeader('function pick() { return(Effect.uninterruptible)(commit); }'),
    errors: [report('autoShield')],
    output: withHeader('function pick() { return(shield)(commit); }'),
  },
];

runRuleCases(
  'migrate-combinators shield',
  keepingComments(migrateCombinatorsRule),
  { valid, invalid: [...converted, ...refused, ...layouts] },
  { hosts: ['eslint', 'oxlint'] },
);

const importCases: InvalidCase[] = [
  {
    name: '[SH-08] [regression] uninterruptibleMask is reported once as a manual member',
    code: withHeader('const run = Effect.uninterruptibleMask((restore) => restore(commit));'),
    errors: [report('fallbackMember')],
    output: null,
  },
  {
    name: '[SH-08] [regression] interruptibleMask is reported once as a manual member',
    code: withHeader('const run = Effect.interruptibleMask((restore) => restore(commit));'),
    errors: [report('fallbackMember')],
    output: null,
  },
  {
    name: '[SH-08] [regression] interruptible is reported once as a manual member',
    code: withHeader('const run = Effect.interruptible(commit);'),
    errors: [report('fallbackMember')],
    output: null,
  },
];

runRuleCases(
  'migrate-imports shield neighbours',
  migrateImportsRule,
  { valid: [], invalid: importCases },
  { hosts: ['eslint', 'oxlint'] },
);

const pipeCases: InvalidCase[] = [
  {
    name: '[SH-09] [regression] uninterruptible as a pipe step becomes the direct call',
    code: withHeader('const done = commit.pipe(Effect.uninterruptible);'),
    errors: [report('autoPipe')],
    output: withHeader('const done = Effect.uninterruptible(commit);'),
  },
];

runRuleCases(
  'migrate-pipe shield step',
  migratePipeRule,
  { valid: [], invalid: pipeCases },
  { hosts: ['eslint', 'oxlint'] },
);

describe('the mapping row of Effect.uninterruptible', () => {
  it('[SH-10] is an automatic rewrite to shield owned by migrate-combinators and keyed for the report', () => {
    const entry = lookup('Effect', 'uninterruptible');
    expect(entry).toMatchObject({
      fix: 'auto',
      rule: 'migrate-combinators',
      introduces: ['shield'],
      semantics: ['SP-10'],
      decisions: ['D-38'],
    });
    expect(MESSAGE_KEYS['migrate-combinators/autoShield']).toBe('Effect.uninterruptible');
  });

  it('[SH-10] [regression] the other interruption members keep a manual row', () => {
    for (const member of ['uninterruptibleMask', 'interruptibleMask']) {
      expect(lookup('Effect', member)?.fix, member).not.toBe('auto');
    }
  });
});
