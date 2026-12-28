import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../../src/lint.plugin.ts';
import { rules } from '../../src/rules/index.ts';
import { rulesOf } from '../harness.ts';

interface Settled {
  readonly code: string;
  readonly left: string;
}

interface CallbackCase extends Settled {
  readonly name: string;
  readonly names: readonly string[];
  readonly shape: string;
}

const FOUR = ['migrate-pipe', 'migrate-combinators', 'migrate-gen', 'migrate-imports'];
const ALL = Object.keys(rules).filter((name) => name.startsWith('migrate-'));
const PASSES = 5;

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

function settled(names: readonly string[], shape: string): Settled {
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { be: { rules: rulesOf(plugin) } },
      rules: Object.fromEntries(names.map((name) => [`be/${name}`, 'error' as const])),
    },
  ];
  let code = lines("import { Cause, Effect } from 'effect';", `export const done = ${shape};`);
  let left = '';
  for (let pass = 0; pass < PASSES; pass += 1) {
    const result = new Linter().verifyAndFix(code, config, 'src/sample.ts');
    code = result.output;
    left = result.messages.map((message) => String(message.messageId)).join(' ');
  }
  return { code, left };
}

const TYPES = "import type { Deps, ErrorOf } from '@better-effect/core';";
const OP_TYPES = "import type { Deps, ErrorOf, Op } from '@better-effect/core';";
const OP = "import { op } from '@better-effect/core';";
const OR_ELSE = "import { op, orElse } from '@better-effect/core';";
const LOAD = 'typeof load';
const SAVE = 'ReturnType<typeof save>';
const SEND = 'ReturnType<typeof send>';
const IGNORED = "orElse(save(x), () => op('sample_L2')(async () => undefined))";

const body = (errors: string, deps: string, returned: string): readonly string[] => [
  `export const done = op<{ errors: ErrorOf<${LOAD}>${errors}; deps: Deps<${LOAD}>${deps} }>('done')(async ({ use }) => {`,
  '  const x = await use(load);',
  `  return await use(${returned});`,
  '});',
];
const swallowed = lines(TYPES, OR_ELSE, ...body('', ` & Deps<${SAVE}>`, IGNORED));
const INNER = `{ errors: ErrorOf<${SAVE}>; deps: Deps<${SAVE}> & Deps<${SEND}> }`;
const INNER_OP = `ReturnType<ReturnType<typeof op<${INNER}>>>`;
const CONSTANT = `Op<unknown, never, Deps<${SAVE}>>`;
const RESCUED = `Op<unknown, ErrorOf<${SEND}>, Deps<${LOAD}> & Deps<${SEND}>>`;

const CASES: readonly CallbackCase[] = [
  {
    name: '[CBR-01] flatMap returns ignore',
    names: FOUR,
    shape: 'Effect.flatMap(load, (x) => Effect.ignore(save(x)))',
    code: swallowed,
    left: '',
  },
  {
    name: '[CBR-02] andThen returns ignore',
    names: FOUR,
    shape: 'Effect.andThen(load, (x) => Effect.ignore(save(x)))',
    code: swallowed,
    left: '',
  },
  {
    name: '[CBR-03] flatMap returns map',
    names: FOUR,
    shape: 'Effect.flatMap(load, (x) => Effect.map(save(x), f))',
    code: lines(
      TYPES,
      "import { map, op } from '@better-effect/core';",
      ...body(` | ErrorOf<${SAVE}>`, ` & Deps<${SAVE}>`, 'map(save(x), f)'),
    ),
    left: '',
  },
  {
    name: '[CBR-04] flatMap returns a flatMap that returns ignore',
    names: FOUR,
    shape: 'Effect.flatMap(load, (x) => Effect.flatMap(save(x), (y) => Effect.ignore(send(y))))',
    code: lines(
      OR_ELSE,
      TYPES,
      ...body(
        ` | ErrorOf<${INNER_OP}>`,
        ` & Deps<${INNER_OP}>`,
        [
          `op<${INNER}>('sample_L2Op')(async ({ use: use2 }) => {`,
          '  const y = await use2(save(x));',
          "  return await use2(orElse(send(y), () => op('sample_L2')(async () => undefined)));",
          '})',
        ].join('\n'),
      ),
    ),
    left: '',
  },
  {
    name: '[CBR-05] catchAll returns ignore',
    names: ALL,
    shape: 'Effect.catchAll(load, (e) => Effect.ignore(save(e)))',
    code: lines(
      OR_ELSE,
      "export const done = orElse(load, (e) => orElse(save(e), () => op('sample_L2')(async () => undefined)));",
    ),
    left: '',
  },
  {
    name: '[CBR-06] flatMap with a block body returns ignore',
    names: FOUR,
    shape: 'Effect.flatMap(load, (x) => { return Effect.ignore(save(x)); })',
    code: lines(
      "import { Effect } from 'effect';",
      OR_ELSE,
      `export const done = Effect.flatMap(load, (x) => { return ${IGNORED}; });`,
    ),
    left: 'fallbackCombinator',
  },
  {
    name: '[CBR-07] [regression] catchTag reads a returned succeed',
    names: ALL,
    shape: 'Effect.catchTag(load, `A`, (e) => Effect.succeed(e.id))',
    code: lines(
      "import { recover } from '@better-effect/core';",
      'export const done = recover(load, { [`A`]: (e) => e.id });',
    ),
    left: '',
  },
  {
    name: '[CBR-08] [regression] catchTag reads a returned fail',
    names: ALL,
    shape: 'Effect.catchTag(load, `A`, () => Effect.fail(new Gone()))',
    code: lines(
      OR_ELSE,
      "export const done = orElse(load, (e) => e.name === `A` ? (() => op<{ errors: Gone }>('sample_L2')(async ({ fail }) => fail(new Gone())))() : op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
    ),
    left: '',
  },
  {
    name: '[CBR-09] [regression] catchCause reads a returned fail',
    names: ALL,
    shape: 'Effect.catchCause(load, (cause) => Effect.fail(new Gone(Cause.squash(cause))))',
    code: lines(
      "import type { Deps } from '@better-effect/core';",
      "import { causeOf, op, settle } from '@better-effect/core';",
      "export const done = op<{ errors: Gone; deps: Deps<typeof load> }>('done')(async ({ use, fail }) => {",
      '  const o = await use(settle(load));',
      "  if (o.kind === 'ok') return o.value;",
      '  return fail(new Gone(causeOf(o)));',
      '});',
    ),
    left: '',
  },
  {
    name: '[CBR-10] [regression] migrate-combinators alone leaves a returned succeed',
    names: ['migrate-combinators'],
    shape: 'Effect.catchTag(load, `A`, (e) => Effect.succeed(e.id))',
    code: lines(
      "import { Cause, Effect } from 'effect';",
      'export const done = Effect.catchTag(load, `A`, (e) => Effect.succeed(e.id));',
    ),
    left: '',
  },
  {
    name: '[CBR-11] flatMap returns orDie',
    names: FOUR,
    shape: 'Effect.flatMap(load, (x) => Effect.orDie(save(x)))',
    code: lines(
      TYPES,
      OR_ELSE,
      ...body(
        '',
        ` & Deps<${SAVE}>`,
        "orElse(save(x), (e) => op('sample_L2')(async () => { throw e; }))",
      ),
    ),
    left: '',
  },
  {
    name: '[CBR-12] flatMap returns as over ignore',
    names: FOUR,
    shape: 'Effect.flatMap(load, (x) => Effect.as(Effect.ignore(save(x)), 1))',
    code: lines(
      OP_TYPES,
      "import { map, op, orElse } from '@better-effect/core';",
      ...body(` | ErrorOf<${CONSTANT}>`, ` & Deps<${CONSTANT}>`, `map(${IGNORED}, () => 1)`),
    ),
    left: '',
  },
  {
    name: '[CBR-13] flatMap returns sync',
    names: FOUR,
    shape: 'Effect.flatMap(load, (x) => Effect.sync(() => note(x)))',
    code: lines(TYPES, OP, ...body('', '', "op('sample_L2')(async () => note(x))")),
    left: '',
  },
  {
    name: '[CBR-14] [regression] a returned flip stays pending',
    names: FOUR,
    shape: 'Effect.flatMap(load, (x) => Effect.flip(save(x)))',
    code: lines(
      "import { Effect } from 'effect';",
      'export const done = Effect.flatMap(load, (x) => Effect.flip(save(x)));',
    ),
    left: 'pendingInner',
  },
  {
    name: '[CBR-15] [regression] a returned tap stays pending',
    names: FOUR,
    shape: 'Effect.flatMap(load, (x) => Effect.tap(save(x), (y) => audit(y)))',
    code: lines(
      "import { Effect } from 'effect';",
      'export const done = Effect.flatMap(load, (x) => Effect.tap(save(x), (y) => audit(y)));',
    ),
    left: 'pendingInner',
  },
  {
    name: '[CBR-16] flatMap returns catchTag',
    names: ALL,
    shape: "Effect.flatMap(load, (x) => Effect.catchTag(save(x), 'Gone', () => Effect.succeed(0)))",
    code: lines(
      TYPES,
      "import { op, recover } from '@better-effect/core';",
      ...body(
        ` | Exclude<ErrorOf<${SAVE}>, { readonly name: 'Gone' }>`,
        ` & Deps<${SAVE}>`,
        'recover(save(x), { Gone: () => 0 })',
      ),
    ),
    left: '',
  },
  {
    name: '[CBR-17] flatMap over catchAll states the types of the operand',
    names: ALL,
    shape: 'Effect.flatMap(Effect.catchAll(load, send), (x) => save(x))',
    code: lines(
      OP_TYPES,
      OR_ELSE,
      `export const done = op<{ errors: ErrorOf<${RESCUED}> | ErrorOf<${SAVE}>; deps: Deps<${RESCUED}> & Deps<${SAVE}> }>('done')(async ({ use }) => {`,
      '  const x = await use(orElse(load, send));',
      '  return await use(save(x));',
      '});',
    ),
    left: '',
  },
  {
    name: '[CBR-18] [regression] flatMap returns a plain call',
    names: ALL,
    shape: 'Effect.flatMap(load, (x) => save(x))',
    code: lines(TYPES, OP, ...body(` | ErrorOf<${SAVE}>`, ` & Deps<${SAVE}>`, 'save(x)')),
    left: '',
  },
];

describe('a combinator returned from an Effect callback', () => {
  for (const { name, names, shape, code, left } of CASES) {
    it(name, () => {
      expect(settled(names, shape)).toStrictEqual({ code, left });
    });
  }
});
