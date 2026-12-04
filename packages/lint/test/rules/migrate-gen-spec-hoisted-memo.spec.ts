import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEADER = lines(
  "import { Cache, Effect } from 'effect';",
  "import { fetchItem } from './deps';",
);
const MAKE = 'Cache.make({ lookup: (key: string) => fetchItem(key), capacity: 10 })';
const MAPPED = `Effect.map(${MAKE}, (cache) => (key: string) => Cache.get(cache, key))`;
const q = (name: string): string => `ReturnType<typeof ${name}>`;
const entries = (query: string): string => `<{ errors: ErrorOf<${query}>; deps: Deps<${query}> }>`;

/** A body line as written in the generator and as migrated (`yield*` becomes `await use(...)`). */
type BodyLine = readonly [source: string, migrated: string];

function bound(keyword: string, name: string, operand: string, indent = '  '): BodyLine {
  return [
    `${indent}${keyword} ${name} = yield* ${operand};`,
    `${indent}${keyword} ${name} = await use(${operand});`,
  ];
}

function returns(operand: string, indent = '  '): BodyLine {
  return [`${indent}return yield* ${operand};`, `${indent}return await use(${operand});`];
}

function kept(line: string): BodyLine {
  return [line, line];
}

/** Generator `name` with `body`, as source and as the migrated `op<spec>('<name>')` (an empty spec is `op('<name>')`). */
function generator(name: string, body: readonly BodyLine[], spec: string): BodyLine {
  return [
    lines(`const ${name} = Effect.gen(function* () {`, ...body.map(([source]) => source), '});'),
    lines(
      `const ${name} = op${spec}('${name}')(async ({ use }) => {`,
      ...body.map(([, migrated]) => migrated),
      '});',
    ),
  ];
}

function fileCase(title: string, generators: readonly BodyLine[]): InvalidCase {
  return {
    name: `[migrate-gen] ${title}`,
    filename: 'src/sample.ts',
    code: lines(HEADER, ...generators.map(([source]) => source)),
    errors: generators.map(() => report('autoGen')),
    output: lines(HEADER, ...generators.map(([, migrated]) => migrated)),
  };
}

const invalid: InvalidCase[] = [
  fileCase(
    'an Effect.map over a cache construction that the hoist takes keeps the later call entries',
    [
      generator(
        'alpha',
        [bound('const', 'getA', MAPPED), returns("getA('a')")],
        entries(q('getA')),
      ),
    ],
  ),
  fileCase('a cache construction that the hoist takes keeps the later call entries', [
    generator('bravo', [bound('const', 'cache', MAKE), returns("cache('a')")], entries(q('cache'))),
  ]),
  fileCase(
    'a construction reading a body local is not hoisted and the later call adds no entry (invalid)',
    [
      generator(
        'charlie',
        [
          kept('  const size = 10;'),
          bound(
            'const',
            'cache',
            'Cache.make({ lookup: (key: string) => fetchItem(key), capacity: size })',
          ),
          returns("cache('a')"),
        ],
        '',
      ),
    ],
  ),
  fileCase('a name two generators declare is hoisted from neither and adds no entry (invalid)', [
    generator('delta', [bound('const', 'cache', MAKE), returns("cache('a')")], ''),
    generator('echo', [bound('const', 'cache', MAKE), returns("cache('b')")], ''),
  ]),
  fileCase(
    'an Effect.flatMap over a construction is not hoisted and the later call adds no entry (invalid)',
    [
      generator(
        'foxtrot',
        [
          bound(
            'const',
            'getA',
            `Effect.flatMap(${MAKE}, (cache) => Effect.succeed((key: string) => Cache.get(cache, key)))`,
          ),
          returns("getA('a')"),
        ],
        '',
      ),
    ],
  ),
  fileCase(
    'a construction in a block of the body is not hoisted and the later call adds no entry (exceptional)',
    [
      generator(
        'golf',
        [
          kept('  if (fetchItem) {'),
          bound('const', 'cache', MAKE, '    '),
          returns("cache('a')", '    '),
          kept('  }'),
          kept('  return 0;'),
        ],
        '',
      ),
    ],
  ),
  fileCase(
    'a construction bound with let is not hoisted and the later call adds no entry (exceptional)',
    [generator('hotel', [bound('let', 'cache', MAKE), returns("cache('a')")], '')],
  ),
];

runRuleCases(
  'migrate-gen-spec-hoisted-memo',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
