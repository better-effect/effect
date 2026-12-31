import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { migrateRationalRule } from '../../src/rules/migrate-rational.ts';

const FILENAME = 'src/sample.ts';
const HEADER = "import { Rational } from 'effect';";
const FROM = "from './migrated/rational.ts';";
const SAFE = 'const s = Rational.abs(x);';

const lines = (...rows: string[]): string => rows.join('\n');
const values = (...names: string[]): string => `import { ${names.join(', ')} } ${FROM}`;
const types = `import type { Fraction } ${FROM}`;

const auto = (...names: string[]): ExpectedReport[] =>
  names.map((name) => report('autoFraction', { name }));
const mixed = (reason: string): ExpectedReport => report('fallbackMixedFile', { reason });
const kept = report('fallbackMixedFile');
const shape = report('fallbackShape');

const rewritten = (
  name: string,
  code: string,
  output: string,
  errors: ExpectedReport[],
): InvalidCase => ({ name, code, output, errors, filename: FILENAME, followUp: true });

const left = (name: string, code: string, errors: ExpectedReport[]): InvalidCase => ({
  name,
  code,
  errors,
  filename: FILENAME,
});

const silent = (name: string, code: string): ValidCase => ({ name, code, filename: FILENAME });

const oneCall = (name: string, header: string, call: string): InvalidCase =>
  rewritten(
    name,
    lines(header, `const s = ${call}(a, b);`),
    lines(header, values('addFractions'), 'const s = addFractions(a, b);'),
    auto('addFractions'),
  );

const ALL_CALLS: readonly (readonly [string, string, string])[] = [
  ['makeUnsafe', 'makeFraction', '1n, 2n'],
  ['fromBigInt', 'fractionFromBigInt', '3n'],
  ['sum', 'addFractions', 'a, b'],
  ['subtract', 'subtractFractions', 'a, b'],
  ['multiply', 'multiplyFractions', 'a, b'],
  ['divideUnsafe', 'divideFractions', 'a, b'],
  ['negate', 'negateFraction', 'a'],
  ['abs', 'absFraction', 'a'],
  ['sign', 'signOfFraction', 'a'],
  ['equals', 'areFractionsEqual', 'a, b'],
  ['isZero', 'isFractionZero', 'a'],
  ['isLessThan', 'isFractionLessThan', 'a, b'],
  ['isLessThanOrEqualTo', 'isFractionLessThanOrEqualTo', 'a, b'],
  ['isGreaterThan', 'isFractionGreaterThan', 'a, b'],
  ['isGreaterThanOrEqualTo', 'isFractionGreaterThanOrEqualTo', 'a, b'],
  ['powUnsafe', 'powFraction', 'a, 2'],
  ['nthRootUnsafe', 'nthRootOfFraction', 'a, 2'],
];

const allForms: InvalidCase = rewritten(
  '[RAT-01] each form of the table gets its new text with one import of each kind',
  lines(
    HEADER,
    'let t: Rational.Rational;',
    ...ALL_CALLS.map(([member, , args]) => `Rational.${member}(${args});`),
  ),
  lines(
    HEADER,
    types,
    values(...ALL_CALLS.map(([, name]) => name).toSorted()),
    'let t: Fraction;',
    ...ALL_CALLS.map(([, name, args]) => `${name}(${args});`),
  ),
  auto('Fraction', ...ALL_CALLS.map(([, name]) => name)),
);

const nested: InvalidCase = rewritten(
  '[RAT-02] nested calls and two type uses give one report each and one import of each kind',
  lines(
    HEADER,
    'export const total = (left: Rational.Rational, right: Rational.Rational) =>',
    '  Rational.multiply(Rational.sum(left, right), Rational.makeUnsafe(1n, 3n));',
  ),
  lines(
    HEADER,
    types,
    values('addFractions', 'makeFraction', 'multiplyFractions'),
    'export const total = (left: Fraction, right: Fraction) =>',
    '  multiplyFractions(addFractions(left, right), makeFraction(1n, 3n));',
  ),
  auto('Fraction', 'Fraction', 'multiplyFractions', 'addFractions', 'makeFraction'),
);

const found: InvalidCase[] = [
  oneCall('[RAT-03] a renamed import is found', "import { Rational as R } from 'effect';", 'R.sum'),
  oneCall(
    '[RAT-03-1] RAT-03: a namespace import of the subpath is found',
    "import * as R from 'effect/Rational';",
    'R.sum',
  ),
  oneCall(
    '[RAT-03-2] RAT-03: a named import of the subpath is found',
    "import { sum } from 'effect/Rational';",
    'sum',
  ),
  oneCall(
    '[RAT-03-3] RAT-03: a renamed import of the subpath is found',
    "import { sum as plus } from 'effect/Rational';",
    'plus',
  ),
  oneCall(
    '[RAT-03-4] RAT-03: a member of the effect namespace is found',
    "import * as E from 'effect';",
    'E.Rational.sum',
  ),
  oneCall('[RAT-03-5] RAT-03: a computed literal member is found', HEADER, "Rational['sum']"),
  rewritten(
    '[RAT-03-6] RAT-03: a type-only import is found',
    lines("import type { Rational } from 'effect';", 'let t: Rational.Rational;'),
    lines("import type { Rational } from 'effect';", types, 'let t: Fraction;'),
    auto('Fraction'),
  ),
];

const argumentsKept: InvalidCase = rewritten(
  '[RAT-04] each argument keeps its text',
  lines(
    HEADER,
    'export async function f() {',
    '  Rational.sum(/* left */ a, await b)',
    '  Rational.sum(a as Q, b!)',
    '  Rational.sum(x ? a : b, c?.d)',
    '  ;(a)',
    '  ;[b]',
    '  ;`c`',
    '}',
  ),
  lines(
    HEADER,
    values('addFractions'),
    'export async function f() {',
    '  addFractions(/* left */ a, await b)',
    '  addFractions(a as Q, b!)',
    '  addFractions(x ? a : b, c?.d)',
    '  ;(a)',
    '  ;[b]',
    '  ;`c`',
    '}',
  ),
  auto('addFractions', 'addFractions', 'addFractions'),
);

const outside: InvalidCase = left(
  '[RAT-05] a member outside the table keeps the file and only the safe uses are reported',
  lines(HEADER, SAFE, 'const n = Rational.negate(s);', 'const t = Rational.format(n);'),
  [mixed('the use Rational.format'), mixed('the use Rational.format')],
);

const UNSAFE: readonly (readonly [string, string])[] = [
  ['a curried call', 'Rational.sum(b)(a);'],
  ['a method pipe step', 'a.pipe(Rational.sum(b));'],
  ['a partial call', 'const add = Rational.sum(b);'],
  ['a spread argument', 'Rational.sum(...pair);'],
  ['too few arguments', 'Rational.sum(a);'],
  ['too many arguments', 'Rational.abs(a, b);'],
  ['type arguments on a call', 'Rational.sum<number>(a, b);'],
  ['an optional call', 'Rational.sum?.(a, b);'],
  ['an optional access', 'Rational?.sum(a, b);'],
  ['a call with no argument', 'Rational.sum();'],
  ['typeof in a type', 'type Sum = typeof Rational.sum;'],
  ['an interface that extends the type', 'interface F extends Rational.Rational {}'],
  ['a class that implements the type', 'class C implements Rational.Rational {}'],
  ['a class that extends the type', 'class C extends Rational.Rational {}'],
  ['type arguments on the type', 'type G = Rational.Rational<string>;'],
];

const shapes: InvalidCase[] = [
  ...UNSAFE.map(([title, use], index) =>
    left(
      `[RAT-06-${String(index + 1)}] RAT-06: ${title} blocks the file`,
      lines(HEADER, SAFE, use),
      [kept, shape],
    ),
  ),
  left(
    '[RAT-06] a member passed as a value blocks and is left to migrate-imports',
    lines(HEADER, SAFE, 'f(Rational.sum);'),
    [kept],
  ),
];

const names: InvalidCase[] = [
  left(
    '[RAT-07] a local constant with a required name blocks',
    lines(HEADER, 'const addFractions = 1;', 'const s = Rational.sum(a, b);'),
    [mixed('the file’s own name addFractions')],
  ),
  left(
    '[RAT-07-1] RAT-07: an inner declaration of the type name blocks',
    lines(HEADER, 'function f() { const Fraction = 1; }', 'let t: Rational.Rational;'),
    [mixed('the file’s own name Fraction')],
  ),
  left(
    '[RAT-07-2] RAT-07: a free reference that the import would capture blocks',
    lines(HEADER, 'const made = new Fraction(1, 2);', 'let t: Rational.Rational;'),
    [mixed('the existing reference Fraction')],
  ),
  left(
    '[RAT-07-3] RAT-07: an import of the name from another module blocks',
    lines(HEADER, "import { addFractions } from 'other';", 'const s = Rational.sum(a, b);'),
    [kept],
  ),
  left(
    '[RAT-07-4] RAT-07: a type-only import of a function blocks',
    lines(HEADER, `import type { addFractions } ${FROM}`, 'const s = Rational.sum(a, b);'),
    [kept],
  ),
  rewritten(
    '[RAT-07-5] RAT-07: a value import of the generated function is used again',
    lines(HEADER, values('addFractions'), 'const s = Rational.sum(a, b);'),
    lines(HEADER, values('addFractions'), 'const s = addFractions(a, b);'),
    auto('addFractions'),
  ),
  rewritten(
    '[RAT-07-6] RAT-07: a type import of the generated type is used again',
    lines(HEADER, types, 'let t: Rational.Rational;'),
    lines(HEADER, types, 'let t: Fraction;'),
    auto('Fraction'),
  ),
  left(
    '[RAT-07-7] RAT-07: an enum with the generated type name blocks',
    lines(HEADER, 'enum Fraction { Value }', 'let price: Rational.Rational;', SAFE),
    [mixed('the file’s own name Fraction'), mixed('the file’s own name Fraction')],
  ),
  left(
    '[RAT-07-8] RAT-07: a namespace with the generated type name blocks',
    lines(
      HEADER,
      'namespace Fraction { export const value = 1; }',
      'let price: Rational.Rational;',
      SAFE,
    ),
    [mixed('the file’s own name Fraction'), mixed('the file’s own name Fraction')],
  ),
  rewritten(
    '[RAT-07-9] RAT-07: an enum collision does not block a value-only use',
    lines(HEADER, 'enum Fraction { Value }', SAFE),
    lines(HEADER, values('absFraction'), 'enum Fraction { Value }', 'const s = absFraction(x);'),
    auto('absFraction'),
  ),
  rewritten(
    '[RAT-07-10] RAT-07: a namespace collision does not block a value-only use',
    lines(HEADER, 'namespace Fraction { export const value = 1; }', SAFE),
    lines(
      HEADER,
      values('absFraction'),
      'namespace Fraction { export const value = 1; }',
      'const s = absFraction(x);',
    ),
    auto('absFraction'),
  ),
];

const BLOCKING: readonly (readonly [string, string])[] = [
  ['a type-only import of Option', "import type { Option } from 'effect';"],
  ['a subpath that is not listed', "import * as Eq from 'effect/Equal';"],
  ['a platform package', "import { NodeRuntime } from '@effect/platform-node';"],
  ['a namespace member that is not listed', "import * as E from 'effect';\nE.Array.make(1);"],
  ['the effect namespace passed as a value', "import * as E from 'effect';\nf(E);"],
  ['a computed namespace member', "import * as E from 'effect';\nE[name];"],
];

const ALLOWED = lines(
  "import { Clock, Console, Context, Duration, Effect, Layer, Rational, pipe } from 'effect';",
  "import * as Fx from 'effect/Effect';",
  "import * as Time from 'effect/Duration';",
);

const imports: InvalidCase[] = [
  left(
    '[RAT-08] an import that is not listed blocks',
    lines(HEADER, "import { Array } from 'effect';", SAFE),
    [mixed('the import Array')],
  ),
  ...BLOCKING.map(([title, header], index) =>
    left(`[RAT-08-${String(index + 1)}] RAT-08: ${title} blocks`, lines(HEADER, header, SAFE), [
      kept,
    ]),
  ),
  rewritten(
    '[RAT-08-7] RAT-08: each listed import does not block',
    lines(ALLOWED, SAFE),
    lines(ALLOWED, values('absFraction'), 'const s = absFraction(x);'),
    auto('absFraction'),
  ),
  rewritten(
    '[RAT-08-8] RAT-08: a listed member of the effect namespace does not block',
    lines("import * as E from 'effect';", 'E.Effect.succeed(1);', 'const s = E.Rational.abs(x);'),
    lines(
      "import * as E from 'effect';",
      values('absFraction'),
      'E.Effect.succeed(1);',
      'const s = absFraction(x);',
    ),
    auto('absFraction'),
  ),
];

const noMember: InvalidCase[] = [
  left(
    '[RAT-20] the module bound to a constant has one report',
    lines(HEADER, 'const R = Rational;', SAFE),
    [shape, kept],
  ),
  left(
    '[RAT-20-1] RAT-20: the module passed to a call has one report',
    lines(HEADER, 'f(Rational);', SAFE),
    [shape, kept],
  ),
  left(
    '[RAT-20-2] RAT-20: the module exported by name has one report',
    lines(HEADER, 'export { Rational };', SAFE),
    [shape, kept],
  ),
  left(
    '[RAT-20-3] RAT-20: a computed member of the module has one report',
    lines(HEADER, 'Rational[name](a, b);', SAFE),
    [shape, kept],
  ),
];

const reexports: InvalidCase[] = [
  left(
    '[RAT-24] a re-export of the subpath blocks with no second report',
    lines(HEADER, "export { sum } from 'effect/Rational';", SAFE),
    [kept],
  ),
  left(
    '[RAT-24-1] RAT-24: a star re-export of effect blocks',
    lines(HEADER, "export * from 'effect';", SAFE),
    [mixed('the re-export of effect')],
  ),
  left(
    '[RAT-24-2] RAT-24: a default import of the subpath blocks',
    lines(HEADER, "import R from 'effect/Rational';", SAFE),
    [mixed('the default import of effect/Rational')],
  ),
];

const valid: ValidCase[] = [
  silent(
    '[RAT-09] a parameter that hides Rational is no use',
    lines(HEADER, 'export function f(Rational: Local) { return Rational.sum(a, b); }'),
  ),
  silent(
    '[RAT-09-1] RAT-09: a constant that hides Rational is no use',
    lines(HEADER, 'export function f() { const Rational = local; return Rational.sum(a, b); }'),
  ),
  silent(
    '[RAT-09-2] RAT-09: a nested var that hides Rational is no use',
    lines(HEADER, 'export function f() { var Rational = local; return Rational.sum(a, b); }'),
  ),
  silent(
    '[RAT-10] a file with no Rational has no finding, also with the namespace passed on',
    lines("import * as E from 'effect';", 'f(E);', 'E.Effect.succeed(1);'),
  ),
  silent(
    '[RAT-25] a string and a comment are no use',
    lines(HEADER, "const text = 'Rational.sum(a, b)';", '// Rational.sum(a, b)'),
  ),
  silent(
    '[RAT-25-1] RAT-25: a Rational from another module is no use',
    lines("import { Rational } from './local.ts';", 'Rational.sum(a, b);'),
  ),
];

const invalid: InvalidCase[] = [
  allForms,
  nested,
  ...found,
  argumentsKept,
  outside,
  ...shapes,
  ...names,
  ...imports,
  ...noMember,
  ...reexports,
];

runRuleCases(
  'migrate-rational',
  migrateRationalRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
