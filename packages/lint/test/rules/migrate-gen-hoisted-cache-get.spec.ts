/*
# T-1414: a read of a body-local cache states the lookup failures in the op spec

Why: `const c = yield* Cache.make(...)` followed by `yield* Cache.get(c, 'a')` ended as `op('main')` with no `errors` entry, so tsc reported `use: error not declared` as soon as the lookup could fail. migrate-cache moves such a local to module level (T-1317, T-1395 knows these names as hoisted), so after the rewrite `c` is a module memo and the op spec may name it, exactly like a module cache (T-1400).

Feature: a `Cache.get` of a local the hoist takes is typed from that local

  Background:
    Given a file that imports `Cache` and `Effect` from 'effect'

  # valid
  Scenario: a read of a cache local that migrate-cache hoists is typed from that local
    Given `const c = yield* Cache.make({ lookup: ..., capacity: 10 })` as a statement of the generator body
    And `yield* Cache.get(c, 'a')` later in the same body
    When migrate-gen runs with --fix
    Then the op spec has `errors: ErrorOf<ReturnType<typeof c>>` and `deps: Deps<ReturnType<typeof c>>`
    And the body reads `await use(Cache.get(c, 'a'))`

  # valid
  Scenario: the same holds for `Effect.map(Cache.make(...), f)` and for repeated or several reads
    Given `const c = yield* Effect.map(Cache.make(...), f)` read twice, and two hoisted caches read once each
    When migrate-gen runs with --fix
    Then each cache has one entry in the errors and deps of the spec

  # invalid
  Scenario: a local the hoist cannot take gets no entry
    Given a construction that reads a local of the body, a name two generators declare, `Effect.flatMap(Cache.make(...), f)`,
      a construction in a block, and one bound with `let`
    When migrate-gen runs with --fix
    Then the op has no spec for the read, as before, so tsc reports what is missing

  # exceptional
  Scenario: a one-argument Cache.get of a hoisted local is not a read of a cache
    Given `Cache.get(c)` over a hoisted `c`
    When migrate-gen runs with --fix
    Then it is written as before, with no entry

Unit tests are generated from this BDD description.
*/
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
const MAPPED = `Effect.map(${MAKE}, (cache) => cache)`;
const q = (name: string): string => `ReturnType<typeof ${name}>`;
const memoSpec = (...names: string[]): string =>
  `<{ errors: ${names.map((name) => `ErrorOf<${q(name)}>`).join(' | ')}; deps: ${names
    .map((name) => `Deps<${q(name)}>`)
    .join(' & ')} }>`;

/** A body line as written in the generator and as migrated (`yield*` becomes `await use(...)`). */
type BodyLine = readonly [source: string, migrated: string];

function bound(keyword: string, name: string, operand: string, indent = '  '): BodyLine {
  return [
    `${indent}${keyword} ${name} = yield* ${operand};`,
    `${indent}${keyword} ${name} = await use(${operand});`,
  ];
}

function read(local: string, key: string, indent = '  '): BodyLine {
  return [
    `${indent}return yield* Cache.get(${local}, '${key}');`,
    `${indent}return await use(Cache.get(${local}, '${key}'));`,
  ];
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
  fileCase('a Cache.get of a hoisted cache local is typed from that local', [
    generator('alpha', [bound('const', 'c', MAKE), read('c', 'a')], memoSpec('c')),
  ]),
  fileCase('a Cache.get of a hoisted Effect.map over a construction is typed from that local', [
    generator('bravo', [bound('const', 'c', MAPPED), read('c', 'a')], memoSpec('c')),
  ]),
  fileCase('repeated reads of one hoisted local give one entry', [
    generator(
      'charlie',
      [
        bound('const', 'c', MAKE),
        ["  const a = yield* Cache.get(c, 'a');", "  const a = await use(Cache.get(c, 'a'));"],
        read('c', 'b'),
      ],
      memoSpec('c'),
    ),
  ]),
  fileCase('reads of two hoisted locals give one entry per local', [
    generator(
      'delta',
      [
        bound('const', 'first', MAKE),
        bound('const', 'second', MAKE),
        [
          "  const a = yield* Cache.get(first, 'a');",
          "  const a = await use(Cache.get(first, 'a'));",
        ],
        read('second', 'b'),
      ],
      memoSpec('first', 'second'),
    ),
  ]),
  fileCase(
    'a construction reading a body local is not hoisted and the read adds no entry (invalid)',
    [
      generator(
        'echo',
        [
          kept('  const size = 10;'),
          bound(
            'const',
            'c',
            'Cache.make({ lookup: (key: string) => fetchItem(key), capacity: size })',
          ),
          read('c', 'a'),
        ],
        '',
      ),
    ],
  ),
  fileCase('a name two generators declare is hoisted from neither and adds no entry (invalid)', [
    generator('foxtrot', [bound('const', 'c', MAKE), read('c', 'a')], ''),
    generator('golf', [bound('const', 'c', MAKE), read('c', 'b')], ''),
  ]),
  fileCase('an Effect.flatMap over a construction is not hoisted and adds no entry (invalid)', [
    generator(
      'hotel',
      [
        bound('const', 'c', `Effect.flatMap(${MAKE}, (cache) => Effect.succeed(cache))`),
        read('c', 'a'),
      ],
      '',
    ),
  ]),
  fileCase('a construction in a block of the body is not hoisted and adds no entry (exceptional)', [
    generator(
      'india',
      [
        kept('  if (fetchItem) {'),
        bound('const', 'c', MAKE, '    '),
        read('c', 'a', '    '),
        kept('  }'),
        kept('  return 0;'),
      ],
      '',
    ),
  ]),
  fileCase('a construction bound with let is not hoisted and adds no entry (exceptional)', [
    generator('juliet', [bound('let', 'c', MAKE), read('c', 'a')], ''),
  ]),
  fileCase('a one-argument Cache.get of a hoisted local adds no entry (exceptional)', [
    generator(
      'kilo',
      [
        bound('const', 'c', MAKE),
        ['  return yield* Cache.get(c);', '  return await use(Cache.get(c));'],
      ],
      '',
    ),
  ]),
];

runRuleCases(
  'migrate-gen reads a Cache.get of a hoisted cache local as a memo read (T-1414)',
  migrateGenRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
