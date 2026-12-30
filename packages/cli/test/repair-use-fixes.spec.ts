import { describe, expect, it } from '@rstest/core';
import { widenSpecsForUses } from '../src/repair-use-fixes.ts';
import type { FixContext } from '../src/repair-fixes.ts';
import { CURRIED_AIRLOCK_SOURCE, parseErrors } from './support/repair-fixtures.ts';
import { parsedSource, useItem } from './support/use-items.ts';

const CONTEXT: FixContext = { file: 'src/a.ts', importStyle: 'packages', extension: '.ts' };
const CORE_IMPORT = "import { op } from '@better-effect/core';";
const NOT_FOUND_CLASS =
  "class NotFound extends Error { override readonly name = 'NotFound' as const; }";
const LOAD = [
  'export const load = (id: string) =>',
  "  op<{ errors: NotFound }>('load')(async ({ fail }) => fail(new NotFound(id)));",
];
const OPERAND_ERROR = 'ErrorOf<ReturnType<typeof load>>';

const source = (...rows: readonly string[]): string => [...rows, ''].join('\n');

const mainUsing = (spec: string, argument: string): readonly string[] => [
  `export const main = op${spec}('main')(async ({ use }) => {`,
  `  return await use(${argument});`,
  '});',
];

const ERROR_SOURCE = source(
  CORE_IMPORT,
  NOT_FOUND_CLASS,
  ...LOAD,
  ...mainUsing('<{ errors: never }>', "load('x')"),
);

const QUERY = [
  'export const query = (sql: string) =>',
  "  op<{ deps: { db: { run(sql: string): string } } }>('query')(async ({ deps }) => deps.db.run(sql));",
];

const DEP_SOURCE = source(
  CORE_IMPORT,
  ...QUERY,
  ...mainUsing('<{ deps: { log: { info(m: string): void } } }>', "query('select 1')"),
);

const OMITTED_DEPS_SOURCE = source(
  CORE_IMPORT,
  ...QUERY,
  ...mainUsing("<{ deps: Omit<Deps<ReturnType<typeof query>>, 'db'> }>", "query('select 1')"),
);

const BOTH_SOURCE = source(
  CORE_IMPORT,
  NOT_FOUND_CLASS,
  'export const load = (id: string) =>',
  "  op<{ errors: NotFound; deps: { db: object } }>('load')(async ({ fail }) => fail(new NotFound(id)));",
  ...mainUsing('<{ errors: never }>', "load('x')"),
);

const TERNARY_SOURCE = source(
  CORE_IMPORT,
  NOT_FOUND_CLASS,
  'declare const item: string | undefined;',
  "export const main = op<{ errors: never }>('main')(async ({ use }) => {",
  '  return await use(item === undefined',
  "    ? op<{ errors: NotFound }>('lost')(async ({ fail }) => fail(new NotFound()))",
  "    : op('one')(async () => 1));",
  '});',
);

const IMPORTED_SOURCE = source(
  "import { op, airlock } from '@better-effect/core';",
  "import { NotFound, Unavailable } from './errors.ts';",
  'declare function f(signal: AbortSignal): Promise<string>;',
  ...mainUsing(
    '<{ errors: NotFound }>',
    'airlock({ classify: () => new Unavailable() })((signal) => f(signal))',
  ),
);

const declaring = (errors: string): string =>
  source(
    "import { op, airlock } from '@better-effect/core';",
    "import { NotUnavailable, Unavailable, Unavailable2 } from './errors.ts';",
    'declare function f(signal: AbortSignal): Promise<string>;',
    ...mainUsing(
      `<{ errors: ${errors} }>`,
      'airlock({ classify: () => new Unavailable() })((signal) => f(signal))',
    ),
  );

const STORE_LOCAL_SOURCE = source(
  CORE_IMPORT,
  "import type { Op } from '@better-effect/core';",
  NOT_FOUND_CLASS,
  'interface Store { load(id: string): Op<string, NotFound, {}>; }',
  'declare function makeStore(): Store;',
  "export const main = op<{ errors: never }>('main')(async ({ use }) => {",
  '  const store = makeStore();',
  "  return await use(store.load('x'));",
  '});',
);

const CURRIED_DEPS_SOURCE = source(
  CORE_IMPORT,
  'declare function make(o: { x: number }): (a: string) => ReturnType<typeof op>;',
  ...mainUsing('<{ deps: {} }>', "make({ x: 1 })('a')"),
);

const API_LINE =
  "const api = { load: (id: string) => op<{ errors: NotFound }>('load')(async ({ fail }) => fail(new NotFound(id))) };";

const ELEMENT_SOURCE = source(
  CORE_IMPORT,
  NOT_FOUND_CLASS,
  API_LINE,
  ...mainUsing('<{ errors: never }>', "api['load']('x')"),
);

const CHAIN_SOURCE = source(
  CORE_IMPORT,
  NOT_FOUND_CLASS,
  API_LINE,
  ...mainUsing('<{ errors: never }>', "api.load('x')"),
);

const NO_SPEC_SOURCE = source(CORE_IMPORT, NOT_FOUND_CLASS, ...LOAD, ...mainUsing('', "load('x')"));

const NAMED_SPEC_SOURCE = source(
  CORE_IMPORT,
  NOT_FOUND_CLASS,
  ...LOAD,
  'type Spec = { errors: never };',
  ...mainUsing('<Spec>', "load('x')"),
);

type Item = readonly [needle: string, kind: 'error' | 'dep', name: string];

function widen(text: string, ...items: readonly Item[]): string | undefined {
  const file = parsedSource(text);
  const uses = items.map(([needle, kind, name]) => useItem(file, needle, kind, name));
  return widenSpecsForUses(file, uses, CONTEXT);
}

const occurrences = (text: string, part: string): number => text.split(part).length - 1;

const OPERAND_DEPS = 'Deps<ReturnType<typeof load>>';
const BOTH_ITEMS: readonly Item[] = [
  ["load('x')", 'error', 'NotFound'],
  ["load('x')", 'dep', 'db'],
];

type KeyPair = readonly [errors: string, deps: string];
const QUOTED_KEYS: readonly KeyPair[] = [
  ['"errors"', "'deps'"],
  ["'errors'", '"deps"'],
];
const COMPUTED_KEYS: readonly KeyPair[] = [
  ["['errors']", '["deps"]'],
  ['[`errors`]', '[`deps`]'],
];

const keyed = (members: string): string =>
  source(
    CORE_IMPORT,
    NOT_FOUND_CLASS,
    'export const load = (id: string) =>',
    "  op<{ errors: NotFound; deps: { db: object } }>('load')(async ({ fail }) => fail(new NotFound(id)));",
    ...mainUsing(`<{ ${members} }>`, "load('x')"),
  );

const widenKeys = (errors: string, deps: string): string | undefined =>
  widen(keyed(`${errors}: Lost; ${deps}: { log: object }`), ...BOTH_ITEMS);

const widenedSpec = (errors: string, deps: string): string =>
  `op<{ ${errors}: Lost | ${OPERAND_ERROR}; ${deps}: { log: object } & ${OPERAND_DEPS} }>('main')`;

const ALL_KEYS: readonly KeyPair[] = [['errors', 'deps'], ...QUOTED_KEYS, ...COMPUTED_KEYS];

const formsWithoutType = (key: string): readonly string[] => [
  `set ${key}(value: Lost)`,
  `${key}(): Lost`,
  `${key}?(): Lost`,
  `get ${key}()`,
  key,
];

describe('widenSpecsForUses', () => {
  it('[UF-01] an error item widens errors with the type of the argument', () => {
    const written = widen(ERROR_SOURCE, ["load('x')", 'error', 'NotFound']) ?? '';
    expect(written).toContain(`op<{ errors: ${OPERAND_ERROR} }>('main')`);
    expect(written).toContain("import type { ErrorOf } from '@better-effect/core';");
  });

  it('[UF-02] a dep item widens deps with the type of the argument', () => {
    const written = widen(DEP_SOURCE, ['query(', 'dep', 'db']) ?? '';
    expect(written).toMatch(
      /deps: \{ log: \{ info\(m: string\): void \} \} & Deps<ReturnType<typeof query>>/,
    );
    expect(written).toContain("import type { Deps } from '@better-effect/core';");
  });

  it('[UF-03] an error and a dep of one use are widened in one pass', () => {
    const written =
      widen(BOTH_SOURCE, ["load('x')", 'error', 'NotFound'], ["load('x')", 'dep', 'db']) ?? '';
    expect(written).toContain(OPERAND_ERROR);
    expect(written).toContain('Deps<ReturnType<typeof load>>');
    expect(parseErrors(written)).toStrictEqual([]);
  });

  it('[UF-04] two error items of one use write the operand type once', () => {
    const written =
      widen(ERROR_SOURCE, ["load('x')", 'error', 'NotFound'], ["load('x')", 'error', 'Gone']) ?? '';
    expect(occurrences(written, OPERAND_ERROR)).toBe(1);
  });

  it('[UF-05] a ternary argument declares the named failure (T-1050)', () => {
    const written = widen(TERNARY_SOURCE, ['item === undefined', 'error', 'NotFound']) ?? '';
    expect(written).toContain("op<{ errors: NotFound }>('main')");
    expect(parseErrors(written)).toStrictEqual([]);
  });

  it('[UF-06] an imported failure joins an existing errors member (T-1050)', () => {
    const written = widen(IMPORTED_SOURCE, ['airlock({', 'error', 'Unavailable']) ?? '';
    expect(written).toContain('errors: NotFound | Unavailable');
    expect(parseErrors(written)).toStrictEqual([]);
  });

  it('[UF-07] every missing failure of an inline call is added (T-1050)', () => {
    const written =
      widen(
        CURRIED_AIRLOCK_SOURCE,
        ['airlock({', 'error', 'Unavailable'],
        ['airlock({', 'error', 'Unavailable2'],
      ) ?? '';
    expect(written).toContain('errors: Unavailable | Unavailable2');
    expect(parseErrors(written)).toStrictEqual([]);
  });

  it('[UF-08] a failure name that is not declared or not a plain name is not written (T-1050)', () => {
    expect(widen(CURRIED_AIRLOCK_SOURCE, ['airlock({', 'error', 'Ghost'])).toBeUndefined();
    expect(widen(CURRIED_AIRLOCK_SOURCE, ['airlock({', 'error', '{ a: 1 }'])).toBeUndefined();
    expect(
      widen(
        CURRIED_AIRLOCK_SOURCE,
        ['airlock({', 'error', 'Unavailable'],
        ['airlock({', 'error', 'Ghost'],
      ),
    ).toBeUndefined();
  });

  it('[UF-09] a dep item of an inline call writes nothing (T-1050)', () => {
    expect(widen(CURRIED_AIRLOCK_SOURCE, ['airlock({', 'dep', 'db'])).toBeUndefined();
  });

  it('[UF-10] a service-local member call adds no out-of-scope typeof (T-877)', () => {
    const written = widen(STORE_LOCAL_SOURCE, ['store.load', 'error', 'NotFound']) ?? '';
    expect(written).toContain("op<{ errors: NotFound }>('main')");
    expect(written).not.toContain('typeof store');
  });

  it('[UF-11] a curried call argument is never wrapped in typeof (T-1001)', () => {
    const written = widen(CURRIED_AIRLOCK_SOURCE, ['airlock({', 'error', 'Unavailable']) ?? '';
    expect(written).toContain('op<{ errors: Unavailable }>()');
    expect(written).not.toContain('typeof airlock(');
    expect(written).not.toContain('ErrorOf');
    expect(widen(CURRIED_DEPS_SOURCE, ['make({', 'dep', 'db'])).toBeUndefined();
  });

  it('[UF-12] an element-access callee is not turned into typeof (T-1001)', () => {
    const written = widen(ELEMENT_SOURCE, ["api['load']", 'error', 'NotFound']) ?? '';
    expect(written).toContain("op<{ errors: NotFound }>('main')");
    expect(written).not.toContain('typeof api[');
    expect(parseErrors(written)).toStrictEqual([]);
  });

  it('[UF-13] a module-level property chain callee becomes typeof of the chain (T-1001)', () => {
    const written = widen(CHAIN_SOURCE, ['api.load', 'error', 'NotFound']) ?? '';
    expect(written).toContain('ErrorOf<ReturnType<typeof api.load>>');
    expect(parseErrors(written)).toStrictEqual([]);
  });

  it('[UF-14] an op without a spec gets one', () => {
    const written = widen(NO_SPEC_SOURCE, ["load('x')", 'error', 'NotFound']) ?? '';
    expect(written).toContain(`op<{ errors: ${OPERAND_ERROR} }>('main')`);
    expect(parseErrors(written)).toStrictEqual([]);
  });

  it('[UF-15] no item, or a second pass over the written text, changes nothing', () => {
    expect(widenSpecsForUses(parsedSource(ERROR_SOURCE), [], CONTEXT)).toBeUndefined();
    const item: Item = ["load('x')", 'error', 'NotFound'];
    const written = widen(ERROR_SOURCE, item) ?? '';
    expect(written).not.toBe('');
    expect(widen(written, item)).toBeUndefined();
  });

  it('[UF-16] an op whose spec is a named type is left alone', () => {
    expect(widen(NAMED_SPEC_SOURCE, ["load('x')", 'error', 'NotFound'])).toBeUndefined();
  });

  it('[UF-17] a failure whose name starts a declared name is added', () => {
    const written = widen(declaring('Unavailable2'), ['airlock({', 'error', 'Unavailable']) ?? '';
    expect(written).toContain('errors: Unavailable2 | Unavailable }');
    expect(parseErrors(written)).toStrictEqual([]);
  });

  it('[UF-18] [regression] a failure that is already declared changes nothing', () => {
    const item: Item = ['airlock({', 'error', 'Unavailable'];
    expect(widen(declaring('Unavailable'), item)).toBeUndefined();
    expect(widen(declaring('Unavailable2 | Unavailable'), item)).toBeUndefined();
    expect(widen(declaring('(Unavailable | Unavailable2)'), item)).toBeUndefined();
  });

  it('[UF-19] names that differ by a prefix or a suffix are matched whole', () => {
    const names = ['Unavailable', 'Unavailable2', 'NotUnavailable'];
    for (const declared of names) {
      for (const asked of names.filter((name) => name !== declared)) {
        const written = widen(declaring(declared), ['airlock({', 'error', asked]) ?? '';
        expect(written).toContain(`errors: ${declared} | ${asked} }`);
      }
    }
  });

  it('[UF-20] a dependency type inside another type is not a declared dependency', () => {
    const written = widen(OMITTED_DEPS_SOURCE, ['query(', 'dep', 'db']) ?? '';
    expect(written).toContain(
      "deps: Omit<Deps<ReturnType<typeof query>>, 'db'> & Deps<ReturnType<typeof query>> }",
    );
    expect(parseErrors(written)).toStrictEqual([]);
  });

  it('[UF-5186-1] a quoted key is widened in place and stays as written', () => {
    for (const [errors, deps] of QUOTED_KEYS) {
      const written = widenKeys(errors, deps) ?? '';
      expect(written).toContain(widenedSpec(errors, deps));
      expect(parseErrors(written)).toStrictEqual([]);
    }
  });

  it('[UF-5186-2] a computed key that is a string literal is widened in place', () => {
    for (const [errors, deps] of COMPUTED_KEYS) {
      const written = widenKeys(errors, deps) ?? '';
      expect(written).toContain(widenedSpec(errors, deps));
      expect(parseErrors(written)).toStrictEqual([]);
    }
  });

  it('[UF-5186-3] a spec with a computed key that is not a literal is left alone', () => {
    for (const members of ['[KEY]: Lost', '[errors]: Lost', 'errors: Lost; [KEY]: object']) {
      expect(widen(keyed(members), ...BOTH_ITEMS)).toBeUndefined();
    }
  });

  it('[UF-5186-4] a second pass over a widened literal key changes nothing', () => {
    for (const [errors, deps] of [...QUOTED_KEYS, ...COMPUTED_KEYS]) {
      const written = widenKeys(errors, deps) ?? '';
      expect(written).toContain(widenedSpec(errors, deps));
      expect(widen(written, ...BOTH_ITEMS)).toBeUndefined();
    }
  });

  it('[UF-5186-5] [regression] a quoted key with another name is not the member', () => {
    const written = widen(keyed('"error": Lost'), ...BOTH_ITEMS) ?? '';
    expect(written).toContain(
      `op<{ "error": Lost; errors: ${OPERAND_ERROR}; deps: ${OPERAND_DEPS} }>('main')`,
    );
  });

  it('[UF-5186-6] the type of a getter is widened in place', () => {
    for (const [errors, deps] of ALL_KEYS) {
      const members = `get ${errors}(): never; get ${deps}(): {}`;
      const written = widen(keyed(members), ...BOTH_ITEMS) ?? '';
      expect(written).toContain(
        `op<{ get ${errors}(): ${OPERAND_ERROR}; get ${deps}(): ${OPERAND_DEPS} }>('main')`,
      );
      expect(parseErrors(written)).toStrictEqual([]);
      expect(widen(written, ...BOTH_ITEMS)).toBeUndefined();
    }
  });

  it('[UF-5186-7] a getter is widened beside its setter, and the setter stays as written', () => {
    for (const [errors, deps] of ALL_KEYS) {
      const setErrors = `set ${errors}(value: Lost)`;
      const setDeps = `set ${deps}(value: object)`;
      const members = `get ${errors}(): Lost; ${setErrors}; ${setDeps}; get ${deps}(): object`;
      const written = widen(keyed(members), ...BOTH_ITEMS) ?? '';
      expect(written).toContain(
        `op<{ get ${errors}(): Lost | ${OPERAND_ERROR}; ${setErrors}; ${setDeps}; get ${deps}(): object & ${OPERAND_DEPS} }>('main')`,
      );
      expect(parseErrors(written)).toStrictEqual([]);
      expect(widen(written, ...BOTH_ITEMS)).toBeUndefined();
    }
  });

  it('[UF-5186-8] a spec whose asked member has no value type is left alone', () => {
    const members = ALL_KEYS.flat().flatMap((key) => formsWithoutType(key));
    const results = members.map((member) => widen(keyed(member), ...BOTH_ITEMS));
    expect(new Set(results)).toStrictEqual(new Set([undefined]));
  });

  it('[UF-5186-9] [regression] a method that no item asks for stops nothing', () => {
    for (const [errors, deps] of ALL_KEYS) {
      const members = `${errors}(): Lost; ${deps}: { log: object }`;
      const written = widen(keyed(members), ["load('x')", 'dep', 'db']) ?? '';
      expect(written).toContain(
        `op<{ ${errors}(): Lost; ${deps}: { log: object } & ${OPERAND_DEPS} }>('main')`,
      );
    }
  });
});
