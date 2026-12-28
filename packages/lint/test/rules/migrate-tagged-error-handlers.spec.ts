import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateTaggedErrorRule } from '../../src/rules/migrate-tagged-error.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const EFFECT = "import { Effect } from 'effect';";
const CORE = "import { orElse } from '@better-effect/core';";

const effectCode = (...rows: string[]): string => lines(EFFECT, ...rows);

const renamed = (name: string, code: string, messageId = 'autoErrorTagRead'): InvalidCase => ({
  name,
  code,
  errors: [report(messageId)],
  output: code.replace('_tag', 'name'),
});

const left = (name: string, code: string): ValidCase => ({ name, code });

const invalid: InvalidCase[] = [
  renamed(
    '[TEH-01] a compared _tag read of the parameter of a data-first catchAll handler uses name',
    effectCode("Effect.catchAll(load, (e) => e._tag === 'A');"),
  ),
  renamed(
    '[TEH-02] the same holds for a data-last catchAll handler inside a pipe',
    effectCode("load.pipe(Effect.catchAll((e) => (e._tag === 'A' ? one : two)));"),
  ),
  renamed(
    '[TEH-03] a catch handler written as a function expression with a switch over the read',
    effectCode("Effect.catch(load, function (e) { switch (e._tag) { case 'A': return one; } });"),
    'autoErrorTagSwitch',
  ),
  renamed(
    '[TEH-04] a catchTag handler for two tags uses name',
    effectCode("Effect.catchTag(load, 'A', 'B', (e) => e._tag === 'A');"),
  ),
  renamed(
    '[TEH-05] a catchTags handler in the object of handlers uses name',
    effectCode("Effect.catchTags(load, { A: (e) => e._tag === 'A' });"),
  ),
  renamed(
    '[TEH-06] a nested callback that reads the handler parameter uses name',
    effectCode("Effect.catchAll(load, (e) => xs.map(() => e._tag === 'A'));"),
  ),
  renamed(
    '[TEH-07] a catchAll that is imported by name from effect/Effect is a catch handler too',
    lines("import { catchAll } from 'effect/Effect';", "catchAll(load, (e) => e._tag === 'A');"),
  ),
  {
    name: '[TEH-08] JSON.stringify of a handler parameter gets the wire note and no rewrite',
    code: effectCode('Effect.catchAll(load, (e) => JSON.stringify(e));'),
    errors: [report('noteErrorWire')],
    output: null,
  },
  renamed(
    '[TEH-16] the inline call that the codemod emits inside a core orElse handler uses name',
    lines(
      CORE,
      "orElse(load, (e) => (e.name === 'A' ? ((e) => (e._tag === 'A' ? one : two))(e) : rest));",
    ),
  ),
];

const valid: ValidCase[] = [
  left(
    '[TEH-09][regression] a map callback keeps its _tag read',
    effectCode("xs.map((e) => { switch (e._tag) { case 'A': return 1; } });"),
  ),
  left(
    '[TEH-10][regression] a catchAll of another object keeps its _tag read',
    effectCode("other.catchAll(load, (e) => e._tag === 'A');"),
  ),
  left(
    '[TEH-11][regression] a parameter with an annotation that is no failure keeps its _tag read',
    effectCode("Effect.catchAll(load, (e: Plain) => e._tag === 'A');"),
  ),
  left(
    '[TEH-12][regression] an inner callback parameter of the same name hides the handler parameter',
    effectCode("Effect.catchAll(load, (e) => xs.map((e) => e._tag === 'A'));"),
  ),
  left(
    '[TEH-13][regression] an inner binding of the same name hides the handler parameter',
    effectCode("Effect.catchAll(load, (e) => { { const e = pick(); return e._tag === 'A'; } });"),
  ),
  left(
    '[TEH-14][regression] catchAllCause, mapError and a second parameter keep their _tag read',
    effectCode(
      "Effect.catchAllCause(load, (e) => e._tag === 'Fail'); Effect.mapError(load, (e) => e._tag === 'A'); Effect.catchAll(load, (_, e) => e._tag === 'A');",
    ),
  ),
  left(
    '[TEH-15][regression] a kept instanceof narrows only its own branch',
    effectCode(
      "class Gone extends NamedError('Gone') {} const code = (e: unknown) => (e instanceof Gone ? 1 : e._tag === 'Gone');",
    ),
  ),
  left(
    '[TEH-17][regression] an inline function that is called with a value of unknown origin keeps its _tag read',
    lines(
      CORE,
      "((e) => e._tag === 'A')(value); orElse(load, (e) => ((x) => x._tag === 'A')(value)); other.orElse(load, (e) => ((x) => x._tag === 'A')(e));",
    ),
  ),
  left(
    '[TEH-18] a parameter that hides the core orElse makes no failure handler',
    lines(CORE, "const f = (orElse: Local) => orElse(load, (e) => ((e) => e._tag === 'A')(e));"),
  ),
];

runRuleCases(
  'migrate-tagged-error',
  migrateTaggedErrorRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
