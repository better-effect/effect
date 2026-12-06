import { describe, expect, it } from '@rstest/core';
import { COMPILE_TIMEOUT_MS, compileOnce } from './support/compile-scratch.ts';
import type { Compiled, Diagnostic } from './support/compile-scratch.ts';

const ACCEPTED_NAME = 'accepted.ts';

const REFUSED_NAME = 'refused.ts';

const SENTENCE =
  "wire: these factories read a missing dep, a dep of the wrong type, or the reserved key 'background'";

const ACCEPTED_SOURCE = `import { op, run } from '@better-effect/core';
import { wire } from '../../src/index.ts';
import type { BadInputs, Factories, FactoryRecord, InputOf } from '../../src/index.ts';
import type { WireInputError, WireResult } from '../../src/index.ts';
import { expectMutual } from '../../test/support/types.ts';

interface Db {
  query(sql: string): number;
}
const app = wire({ db: (): Db => ({ query: () => 1 }), users: (deps: { db: Db }) => deps.db.query('x') });
export const built = run(app.deps);

const needsClock = op<{ deps: { clock: number } }>('needsClock')((ctx) => Promise.resolve(ctx.deps.clock));
const complete = wire({ clock: () => 7, client: () => needsClock });
export const builtComplete = run(complete.deps);

interface AppDeps {
  readonly db: Db;
  readonly users: number;
}
const typed = wire({ db: (): Db => ({ query: () => 1 }), users: (deps) => deps.db.query('x') } satisfies Factories<AppDeps>);
export const builtTyped = run(typed.deps);

type Sentence = "${SENTENCE}";
expectMutual<keyof WireInputError<'users'>, Sentence>();
expectMutual<WireInputError<'users'>[Sentence], 'users'>();
expectMutual<InputOf<(deps: { db: Db }) => number>, { db: Db }>();
expectMutual<BadInputs<{ users: (deps: { db: Db }) => number }>, 'users'>();
export type Named = [FactoryRecord, WireResult<{ a: () => number }>];
`;

const REFUSED_SOURCE = `import { wire } from '../../src/index.ts';
import type { AnyFactory } from '../../src/index.ts'; // refuse:retired-any
import type { CheckedFactories } from '../../src/index.ts'; // refuse:retired-checked
export type Retired = [AnyFactory, CheckedFactories<object>];

interface Db {
  query(sql: string): number;
}
const missing = wire({ users: (deps: { db: Db }) => deps.db.query('x') });
export const m = missing.deps; // refuse:missing

const wrong = wire({ db: () => 5, users: (deps: { db: Db }) => deps.db.query('x') });
export const w = wrong.deps; // refuse:wrong

const reserved = wire({ background: () => 1 });
export const b = reserved.deps; // refuse:background

const two = wire({ users: (deps: { db: Db }) => deps.db.query('u'), orders: (deps: { db: Db }) => deps.db.query('o') });
export const t = two.deps; // refuse:two

export const untyped = wire({
  db: (): Db => ({ query: () => 1 }),
  users: (deps) => deps.db, // refuse:unannotated
});

declare const eitherMap: { users: (deps: { db: Db }) => number } | { ping: () => number };
const missingInOne = wire(eitherMap);
export const um = missingInOne.deps; // refuse:union-map

declare const eitherReserved: { background: () => number } | { ping: () => number };
const reservedInOne = wire(eitherReserved);
export const ub = reservedInOne.deps; // refuse:union-background

declare const eitherUsers: ((deps: { db: Db }) => number) | ((deps: { clock: number }) => number);
const oneSignature = wire({ db: (): Db => ({ query: () => 1 }), users: eitherUsers });
export const uf = oneSignature.deps; // refuse:union-factory

declare const flag: boolean;
const inferredMissing = wire(flag ? { users: (deps: { db: Db }) => deps.db.query('x') } : { ping: () => 1 });
export const im = inferredMissing.deps; // refuse:inferred-missing

declare const indexedReserved: Record<string, () => number> & { background: () => number };
const hidden = wire(indexedReserved);
export const hb = hidden.deps; // refuse:indexed-background
`;

const accepted = (): Compiled => compileOnce(ACCEPTED_NAME, ACCEPTED_SOURCE);

const refused = (): Compiled => compileOnce(REFUSED_NAME, REFUSED_SOURCE);

function lineEnding(source: string, ending: string): number {
  const index = source.split('\n').findIndex((line) => line.endsWith(ending));
  expect(index, `no line ends with ${ending}`).toBeGreaterThanOrEqual(0);
  return index + 1;
}

const markedLine = (source: string, id: string): number => lineEnding(source, `// refuse:${id}`);

function refusedAt(line: number): readonly Diagnostic[] {
  return refused().diagnostics.filter(
    (found) => found.file === REFUSED_NAME && found.line === line,
  );
}

function namedKeys(message: string): readonly string[] {
  const argument = /on type 'WireInputError<([^<>]*)>'/.exec(message)?.[1] ?? '';
  return argument.split(' | ').toSorted((left, right) => left.localeCompare(right));
}

function expectRefusedUse(id: string, ...keys: readonly string[]): void {
  const found = refusedAt(markedLine(REFUSED_SOURCE, id));
  expect(found.map((diagnostic) => diagnostic.code)).toEqual(['TS2339']);
  const expected = keys
    .map((key) => `"${key}"`)
    .toSorted((left, right) => left.localeCompare(right));
  expect(namedKeys(found[0]?.message ?? '')).toEqual(expected);
}

function expectCleanCall(id: string): void {
  expect(refusedAt(markedLine(REFUSED_SOURCE, id) - 1)).toEqual([]);
}

function expectRetired(id: string, name: string): void {
  const found = refusedAt(markedLine(REFUSED_SOURCE, id));
  expect(found).toHaveLength(1);
  expect(['TS2305', 'TS2724']).toContain(found[0]?.code);
  expect(found[0]?.message).toContain(name);
}

describe('wire/wire-inputs', () => {
  it(
    '[wire-inputs:1] a sound map and its exported check types compile clean',
    () => {
      expect(accepted().diagnostics).toEqual([]);
      expect(accepted().unlocated).toEqual([]);
      expect(accepted().status).toBe(0);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:2] a factory that reads a missing dep is refused where the wiring is used',
    () => {
      expectCleanCall('missing');
      expectRefusedUse('missing', 'users');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:3] a factory that reads a dep of the wrong type is refused',
    () => {
      expectRefusedUse('wrong', 'users');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:4] the reserved key background is refused',
    () => {
      expectRefusedUse('background', 'background');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:5] every bad key is named',
    () => {
      expectRefusedUse('two', 'users', 'orders');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:7] the retired helper names are not exported',
    () => {
      expectRetired('retired-any', 'AnyFactory');
      expectRetired('retired-checked', 'CheckedFactories');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:8] only the marked uses are refused, every diagnostic is in the refused file, and the compiler ran',
    () => {
      expect(accepted().status).toBe(0);
      expect(accepted().diagnostics).toEqual([]);
      expect(refused().status).toEqual(expect.any(Number));
      expect(refused().status).not.toBe(0);
      for (const compiled of [accepted(), refused()]) {
        expect(compiled.stderr).toBe('');
        expect(compiled.unlocated).toEqual([]);
      }
      const marked = REFUSED_SOURCE.split('\n').flatMap((text, index) =>
        text.includes('// refuse:') ? [index + 1] : [],
      );
      const stray = refused().diagnostics.filter(
        (found) => found.file !== REFUSED_NAME || !marked.includes(found.line),
      );
      expect(stray).toEqual([]);
    },
    COMPILE_TIMEOUT_MS * 2,
  );

  it(
    '[wire-inputs:9] [regression] an unannotated dependency read is refused on the read',
    () => {
      const found = refusedAt(markedLine(REFUSED_SOURCE, 'unannotated'));
      expect(found.map((diagnostic) => diagnostic.code)).toEqual(['TS2339']);
      expect(found[0]?.message).toContain("Property 'db' does not exist on type 'never'");
      expect(refusedAt(lineEnding(REFUSED_SOURCE, 'export const untyped = wire({'))).toEqual([]);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:11] a union of factory maps with a missing dep is refused where the wiring is used',
    () => {
      expectCleanCall('union-map');
      expectRefusedUse('union-map', 'users');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:12] a union of factory maps with the reserved key is refused where the wiring is used',
    () => {
      expectCleanCall('union-background');
      expectRefusedUse('union-background', 'background');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:13] a factory typed as a union is refused when one of its signatures reads a missing dep',
    () => {
      expectCleanCall('union-factory');
      expectRefusedUse('union-factory', 'users');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:17] an inferred union of maps names only the key with a missing dep',
    () => {
      expectCleanCall('inferred-missing');
      expectRefusedUse('inferred-missing', 'users');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:18] the reserved key background is refused behind a string index signature',
    () => {
      expectCleanCall('indexed-background');
      expectRefusedUse('indexed-background', 'background');
    },
    COMPILE_TIMEOUT_MS,
  );
});
