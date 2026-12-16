import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEADER = lines(
  "import { Effect } from 'effect';",
  "import { recover, settle } from '@better-effect/core';",
  "import { fanOut, lookup, onBoom, store } from './deps';",
);
const q = (name: string): string => `ReturnType<typeof ${name}>`;
const FAN = q('fanOut');
const operandOnly = `<{ deps: Deps<${FAN}> }>`;

interface Parts {
  readonly errors: string;
  readonly deps: string;
}

function recovered(tags: string, queries: readonly string[]): Parts {
  return {
    errors: [
      `Exclude<ErrorOf<${FAN}>, { readonly name: ${tags} }>`,
      ...queries.map((query) => `ErrorOf<${query}>`),
    ].join(' | '),
    deps: [`Deps<${FAN}>`, ...queries.map((query) => `Deps<${query}>`)].join(' & '),
  };
}

function valueRecovered(tags: string): Parts {
  return {
    errors: `Exclude<ErrorOf<${FAN}>, { readonly name: ${tags} }>`,
    deps: `Deps<${FAN}>`,
  };
}

function specOf(parts: Parts): string {
  return `<{ errors: ${parts.errors}; deps: ${parts.deps} }>`;
}

function siteCase(
  title: string,
  name: string,
  site: {
    readonly prelude?: readonly string[];
    readonly body: readonly string[];
    readonly migrated: readonly string[];
  },
  spec: string,
): InvalidCase {
  const prelude = site.prelude ?? [];
  return {
    name: `[migrate-gen] ${title}`,
    filename: 'src/sample.ts',
    code: lines(
      HEADER,
      ...prelude,
      `const ${name} = Effect.gen(function* () {`,
      ...site.body,
      '});',
    ),
    errors: [report('autoGen')],
    output: lines(
      HEADER,
      ...prelude,
      `const ${name} = op${spec}('${name}')(async ({ use }) => {`,
      ...site.migrated,
      '});',
    ),
  };
}

function genCase(title: string, name: string, operand: string, spec: string): InvalidCase {
  return siteCase(
    title,
    name,
    { body: [`  return yield* ${operand};`], migrated: [`  return await use(${operand});`] },
    spec,
  );
}

const oneHandler = specOf(recovered("'Boom'", [q('onBoom')]));
const nested = valueRecovered("'Missing'");
const nestedOp = `Op<unknown, never, Deps<Op<unknown, ${nested.errors}, ${nested.deps}>>>`;

const invalid: InvalidCase[] = [
  genCase(
    'recover with two inline arrows over module names states the recovered errors and the handler entries',
    'alpha',
    "recover(fanOut(e), { Boom: (b) => onBoom(b), Missing: () => lookup('k') })",
    specOf(valueRecovered("'Boom' | 'Missing'")),
  ),
  genCase(
    'Effect.catchTags with an inline arrow states the handler entries',
    'bravo',
    'Effect.catchTags(fanOut(e), { Boom: (b) => onBoom(b) })',
    oneHandler,
  ),
  genCase(
    'Effect.catchTag with an inline arrow states the handler entries',
    'charlie',
    "Effect.catchTag(fanOut(e), 'Boom', (b) => onBoom(b))",
    oneHandler,
  ),
  genCase(
    'a named handler next to an inline arrow over an imported member reads both',
    'delta',
    "recover(fanOut(e), { Boom: onBoom, Missing: () => store.lookup('k') })",
    specOf(valueRecovered("'Boom' | 'Missing'")),
  ),
  genCase(
    'an inline arrow returning a core combinator is read as its op type',
    'foxtrot',
    "recover(fanOut(e), { Missing: () => settle(lookup('k')) })",
    specOf(valueRecovered("'Missing'")),
  ),
  siteCase(
    'an inline arrow calling a top-level function of the module is read',
    'golf',
    {
      prelude: ["const retry = () => lookup('k');"],
      body: ['  return yield* recover(fanOut(e), { Missing: () => retry() });'],
      migrated: ['  return await use(recover(fanOut(e), { Missing: () => retry() }));'],
    },
    specOf(valueRecovered("'Missing'")),
  ),
  genCase(
    'an inline arrow calling a member of its parameter states the recovered errors only',
    'hotel',
    'recover(fanOut(e), { Boom: (b) => b.retry() })',
    specOf(valueRecovered("'Boom'")),
  ),
  genCase(
    'an inline arrow parameter shadowing an import states the recovered errors only',
    'india',
    "recover(fanOut(e), { Missing: (lookup) => lookup('k') })",
    specOf(valueRecovered("'Missing'")),
  ),
  siteCase(
    'an inline arrow calling a local of the generator body states the recovered errors only',
    'juliet',
    {
      body: [
        "  const again = () => lookup('k');",
        '  return yield* recover(fanOut(e), { Missing: () => again() });',
      ],
      migrated: [
        "  const again = () => lookup('k');",
        '  return await use(recover(fanOut(e), { Missing: () => again() }));',
      ],
    },
    specOf(valueRecovered("'Missing'")),
  ),
  siteCase(
    'an import shadowed by a local of a block around the recover states the recovered errors only',
    'kilo',
    {
      body: [
        '  if (e) {',
        '    const lookup = make();',
        "    return yield* recover(fanOut(e), { Missing: () => lookup('k') });",
        '  }',
        '  return 0;',
      ],
      migrated: [
        '  if (e) {',
        '    const lookup = make();',
        "    return await use(recover(fanOut(e), { Missing: () => lookup('k') }));",
        '  }',
        '  return 0;',
      ],
    },
    specOf(valueRecovered("'Missing'")),
  ),
  genCase(
    'a block-bodied inline arrow states the recovered errors only',
    'lima',
    'recover(fanOut(e), { Boom: (b) => { return onBoom(b); } })',
    specOf(valueRecovered("'Boom'")),
  ),
  genCase(
    'an async inline arrow states the recovered errors only',
    'mike',
    'recover(fanOut(e), { Boom: async (b) => onBoom(b) })',
    specOf(valueRecovered("'Boom'")),
  ),
  genCase(
    'an inline arrow calling a name the module neither declares nor imports states the recovered errors only',
    'november',
    'recover(fanOut(e), { Boom: () => undeclared() })',
    specOf(valueRecovered("'Boom'")),
  ),
  genCase(
    'an inline arrow returning an effect member call is not read (exceptional)',
    'oscar',
    'Effect.catchTags(fanOut(e), { Boom: () => Effect.succeed(1) })',
    operandOnly,
  ),
  genCase(
    'a recover by an inline arrow inside settle is read as an op type (exceptional)',
    'papa',
    "settle(recover(fanOut(e), { Missing: () => lookup('k') }))",
    `<{ errors: ErrorOf<${nestedOp}>; deps: Deps<${nestedOp}> }>`,
  ),
];

runRuleCases(
  'migrate-gen-inline-recover-handlers',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
