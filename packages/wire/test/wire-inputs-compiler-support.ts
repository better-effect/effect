import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from '@rstest/core';
import { COMPILE_TIMEOUT_MS, compileFixture } from '../../kernel/test/support/scratch-compile.ts';
import type { ScratchProject } from '../../kernel/test/support/scratch-compile.ts';

export { COMPILE_TIMEOUT_MS };

const TEST_DIR = fileURLToPath(new URL('.', import.meta.url));
const REPOSITORY_DIR = join(TEST_DIR, '..', '..', '..');
const PROJECT: ScratchProject = {
  scratchRoot: join(TEST_DIR, '..', 'node_modules'),
  typetestConfigPath: join(TEST_DIR, 'tsconfig.typetest.json'),
  baseConfigPath: join(REPOSITORY_DIR, 'tsconfig.base.json'),
  tscPath: join(REPOSITORY_DIR, 'node_modules', 'typescript', 'lib', 'tsc.js'),
};
const ACCEPTED_NAME = 'accepted.ts';
export const REFUSED_NAME = 'refused.ts';
const STORED_NAME = 'stored.ts';
const UNION_OP_NAME = 'union-op.ts';
const UNIONS_NAME = 'unions.ts';
const INFERRED_NAME = 'inferred.ts';
const INDEXED_NAME = 'indexed.ts';
const ERRORS_NAME = 'errors.ts';
const MIXED_NAME = 'mixed.ts';
const SENTENCE =
  "wire: these factories read a missing dep, a dep of the wrong type, or the reserved key 'background'";

export const ACCEPTED_SOURCE = `import { op, run } from '@better-effect/core';
import { wire } from '../../src/index.ts';
import type { BadInputs, Factories, FactoryRecord, InputOf } from '../../src/index.ts';
import type { WireInputError, WireResult } from '../../src/index.ts';
import { expectMutual } from '../../test/support/types.ts';

interface Db {
  query(sql: string): number;
}
const app = wire({ db: (): Db => ({ query: () => 1 }), users: (deps: { db: Db }) => deps.db.query('x') });
export const built = run(app);

const needsClock = op<{ deps: { clock: number } }>('needsClock')((ctx) => Promise.resolve(ctx.deps.clock));
const complete = wire({ clock: () => 7, client: () => needsClock });
export const builtComplete = run(complete);

interface AppDeps {
  readonly db: Db;
  readonly users: number;
}
const typed = wire({ db: (): Db => ({ query: () => 1 }), users: (deps) => deps.db.query('x') } satisfies Factories<AppDeps>);
export const builtTyped = run(typed);

type Sentence = "${SENTENCE}";
expectMutual<keyof WireInputError<'users'>, Sentence>();
expectMutual<WireInputError<'users'>[Sentence], 'users'>();
expectMutual<InputOf<(deps: { db: Db }) => number>, { db: Db }>();
expectMutual<BadInputs<{ users: (deps: { db: Db }) => number }>, 'users'>();
export type Named = [FactoryRecord, WireResult<{ a: () => number }>];
`;

export const REFUSED_SOURCE = `import { wire } from '../../src/index.ts';
import type { AnyFactory } from '../../src/index.ts'; // refuse:retired-any
import type { CheckedFactories } from '../../src/index.ts'; // refuse:retired-checked
export type Retired = [AnyFactory, CheckedFactories<object>];

interface Db {
  query(sql: string): number;
}
const missing = wire({ users: (deps: { db: Db }) => deps.db.query('x') });
export const m = missing.built; // refuse:missing

const wrong = wire({ db: () => 5, users: (deps: { db: Db }) => deps.db.query('x') });
export const w = wrong.built; // refuse:wrong

const reserved = wire({ background: () => 1 });
export const b = reserved.built; // refuse:background

const two = wire({ users: (deps: { db: Db }) => deps.db.query('u'), orders: (deps: { db: Db }) => deps.db.query('o') });
export const t = two.built; // refuse:two

export const untyped = wire({
  db: (): Db => ({ query: () => 1 }),
  users: (deps) => deps.db, // refuse:unannotated
});

declare const eitherMap: { users: (deps: { db: Db }) => number } | { ping: () => number };
const missingInOne = wire(eitherMap);
export const um = missingInOne.built; // refuse:union-map

declare const eitherReserved: { background: () => number } | { ping: () => number };
const reservedInOne = wire(eitherReserved);
export const ub = reservedInOne.built; // refuse:union-background

declare const eitherUsers: ((deps: { db: Db }) => number) | ((deps: { clock: number }) => number);
const oneSignature = wire({ db: (): Db => ({ query: () => 1 }), users: eitherUsers });
export const uf = oneSignature.built; // refuse:union-factory

declare const flag: boolean;
const inferredMissing = wire(flag ? { users: (deps: { db: Db }) => deps.db.query('x') } : { ping: () => 1 });
export const im = inferredMissing.built; // refuse:inferred-missing

declare const indexedReserved: Record<string, () => number> & { background: () => number };
const hidden = wire(indexedReserved);
export const hb = hidden.built; // refuse:indexed-background

declare const indexedMissing: Record<string, (deps: never) => unknown> & {
  users: (deps: { clock: number }) => number;
};
const missingIndexed = wire(indexedMissing);
export const indexedMissingDeps = missingIndexed.deps; // refuse:indexed-missing

declare const namedFirstMissing: { users: (deps: { clock: number }) => number } & Record<
  string,
  (deps: never) => unknown
>;
const missingNamedFirst = wire(namedFirstMissing);
export const namedFirstMissingDeps = missingNamedFirst.deps; // refuse:indexed-missing-first

declare const indexedWrong: Record<string, (deps: never) => unknown> & {
  clock: () => string;
  users: (deps: { clock: number }) => number;
};
const wrongIndexed = wire(indexedWrong);
export const indexedWrongDeps = wrongIndexed.deps; // refuse:indexed-wrong
`;

export const STORED_SOURCE = `import { op } from '@better-effect/core';
import { wire } from '../../src/index.ts';
import type { Wiring } from '../../src/index.ts';
import { expectMutual } from '../../test/support/types.ts';

const needsClock = op<{ deps: { clock: number } }>('needsClock')((ctx) => Promise.resolve(ctx.deps.clock));
const noClock = wire({ client: () => needsClock });
export const o = noClock;
expectMutual<typeof noClock, Wiring<{ readonly client: () => typeof needsClock }>>();
`;

export const UNION_OP_SOURCE = `import { op } from '@better-effect/core';
import { wire } from '../../src/index.ts';

const needsClock = op<{ deps: { clock: number } }>('needsClock')((ctx) => Promise.resolve(ctx.deps.clock));
declare const eitherClient: (() => number) | (() => typeof needsClock);
const oneReturn = wire({ client: eitherClient });
export const uo = oneReturn;
`;

export const UNIONS_SOURCE = `import { run } from '@better-effect/core';
import { wire } from '../../src/index.ts';

interface Db {
  query(sql: string): number;
}
declare const eitherUsers: ((deps: { db: Db }) => number) | ((deps: { clock: number }) => number);
const both = wire({ db: (): Db => ({ query: () => 1 }), clock: () => 7, users: eitherUsers });
export const builtBoth = run(both);

declare const eitherMap: { ping: () => number } | { pong: () => number };
export const builtEither = run(wire(eitherMap));
`;

export const INFERRED_SOURCE = `import { run } from '@better-effect/core';
import { wire } from '../../src/index.ts';

declare const flag: boolean;
const map = flag ? { ping: () => 1 } : { pong: () => 2 };
export const builtHeld = run(wire(map));
export const builtInline = run(wire(flag ? { ping: () => 1 } : { pong: () => 2 }));
`;

export const INDEXED_SOURCE = `import { op, run } from '@better-effect/core';
import { wire } from '../../src/index.ts';
import type { BadInputs } from '../../src/index.ts';
import { expectMutual } from '../../test/support/types.ts';

declare const indexed: Record<string, () => number>;
export const builtIndexed = run(wire(indexed));

declare const soundIndexed: Record<string, () => number> & {
  clock: () => number;
  users: (deps: { clock: number }) => number;
};
const sound = wire(soundIndexed);
export const builtSoundIndexed = run(sound);
expectMutual<BadInputs<typeof soundIndexed>, never>();

const needsClock = op<{ deps: { clock: number } }>('needsClock')((ctx) =>
  Promise.resolve(ctx.deps.clock),
);
declare const indexedOp: Record<string, () => unknown> & {
  clock: () => number;
  client: () => typeof needsClock;
};
const opMap = wire(indexedOp);
export const builtIndexedOp = run(opMap);
expectMutual<BadInputs<typeof indexedOp>, never>();
`;

export const KEYS_SOURCE = `import type { BadInputs } from '../../src/index.ts';
import { expectMutual } from '../../test/support/types.ts';

declare const indexedMissing: Record<string, (deps: never) => unknown> & {
  users: (deps: { clock: number }) => number;
};
expectMutual<BadInputs<typeof indexedMissing>, 'users'>();

declare const namedFirstMissing: { users: (deps: { clock: number }) => number } & Record<
  string,
  (deps: never) => unknown
>;
expectMutual<BadInputs<typeof namedFirstMissing>, 'users'>();

declare const indexedWrong: Record<string, (deps: never) => unknown> & {
  clock: () => string;
  users: (deps: { clock: number }) => number;
};
expectMutual<BadInputs<typeof indexedWrong>, 'users'>();
`;

export const ERRORS_SOURCE = `import type { ErrorOf, Op } from '@better-effect/core';
import { wire } from '../../src/index.ts';
import type { FactoryContext } from '../../src/index.ts';
import { expectMutual } from '../../test/support/types.ts';

declare const failing: Op<number, 'unavailable'>;
declare const eitherFailing:
  | { remote: (deps: object, context: FactoryContext<'unavailable'>) => Promise<number> }
  | { local: () => number };
const wiring = wire(eitherFailing);
expectMutual<ErrorOf<typeof wiring>, 'unavailable'>();
`;

export const MIXED_SOURCE = `import type { ErrorOf, Op } from '@better-effect/core';
import { wire } from '../../src/index.ts';
import type { FactoryContext, FactoryRecord } from '../../src/index.ts';
import { expectMutual } from '../../test/support/types.ts';

declare const failing: Op<number, 'unavailable'>;
export const record: FactoryRecord = {
  first: (_deps: never, context: FactoryContext<'first'>) => context.fail('first'),
  second: (_deps: never, context: FactoryContext<'second'>) => context.fail('second'),
  third: (_deps: never, context: FactoryContext<'unavailable'>) => context.use(failing),
};
const wiring = wire({
  first: (_deps: object, { fail }: FactoryContext<'first'>) => fail('first'),
  second: (_deps: object, { use }: FactoryContext<'unavailable'>) => use(failing),
});
expectMutual<ErrorOf<typeof wiring>, 'first' | 'unavailable'>();
`;

interface Diagnostic {
  readonly file: string;
  readonly line: number;
  readonly code: string;
  readonly message: string;
}

interface Compiled {
  readonly status: number | null;
  readonly stderr: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly unlocated: readonly string[];
}

function parseLocated(text: string): Diagnostic | undefined {
  const match = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/.exec(text);
  if (match === null) return undefined;
  const [, file = '', line = '', code = '', message = ''] = match;
  return { file, line: Number(line), code, message };
}

function parseOutput(output: string): Pick<Compiled, 'diagnostics' | 'unlocated'> {
  const diagnostics: Diagnostic[] = [];
  const unlocated: string[] = [];
  let open = false;
  for (const text of output.split('\n').filter((line) => line.trim() !== '')) {
    const located = parseLocated(text);
    const previous = diagnostics.at(-1);
    if (located !== undefined) {
      diagnostics.push(located);
      open = true;
    } else if (open && previous !== undefined && /^\s/.test(text)) {
      diagnostics[diagnostics.length - 1] = {
        ...previous,
        message: `${previous.message}\n${text}`,
      };
    } else {
      unlocated.push(text);
      open = false;
    }
  }
  return { diagnostics, unlocated };
}

interface CompiledResult {
  readonly status: number | null;
  readonly stderr: string;
  readonly stdout: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly unlocated: readonly string[];
}

const compiles = new Map<string, CompiledResult>();
function compileOnce(name: string, source: string): CompiledResult {
  const existing = compiles.get(name);
  if (existing !== undefined) return existing;
  const result = compileFixture(PROJECT, { fileName: name, source });
  const parsed = parseOutput(result.stdout);
  const diagnostics = parsed.diagnostics.map((diagnostic) => ({
    ...diagnostic,
    file: basename(diagnostic.file),
  }));
  const compiled = { ...result, ...parsed, diagnostics };
  compiles.set(name, compiled);
  return compiled;
}

export const accepted = (): CompiledResult => compileOnce(ACCEPTED_NAME, ACCEPTED_SOURCE);
export const refused = (): CompiledResult => compileOnce(REFUSED_NAME, REFUSED_SOURCE);
export const stored = (): CompiledResult => compileOnce(STORED_NAME, STORED_SOURCE);
export const unionOp = (): CompiledResult => compileOnce(UNION_OP_NAME, UNION_OP_SOURCE);
export const unions = (): CompiledResult => compileOnce(UNIONS_NAME, UNIONS_SOURCE);
export const inferred = (): CompiledResult => compileOnce(INFERRED_NAME, INFERRED_SOURCE);
export const indexed = (): CompiledResult => compileOnce(INDEXED_NAME, INDEXED_SOURCE);
export const badKeys = (): CompiledResult => compileOnce('keys.ts', KEYS_SOURCE);
export const errors = (): CompiledResult => compileOnce(ERRORS_NAME, ERRORS_SOURCE);
export const mixed = (): CompiledResult => compileOnce(MIXED_NAME, MIXED_SOURCE);

export function expectClean(compiled: Compiled): void {
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.unlocated).toEqual([]);
  expect(compiled.stderr).toBe('');
  expect(compiled.status).toBe(0);
}

export function lineEnding(source: string, ending: string): number {
  const index = source.split('\n').findIndex((line) => line.endsWith(ending));
  expect(index, `no line ends with ${ending}`).toBeGreaterThanOrEqual(0);
  return index + 1;
}
export const markedLine = (source: string, id: string): number =>
  lineEnding(source, `// refuse:${id}`);

export function refusedAt(line: number): readonly Diagnostic[] {
  return refused().diagnostics.filter(
    (found) => found.file === REFUSED_NAME && found.line === line,
  );
}

function namedKeys(message: string): readonly string[] {
  const argument = /on type 'WireInputError<([^<>]*)>'/.exec(message)?.[1] ?? '';
  return argument.split(' | ').toSorted((left, right) => left.localeCompare(right));
}

export function expectRefusedUse(id: string, ...keys: readonly string[]): void {
  const found = refusedAt(markedLine(REFUSED_SOURCE, id));
  expect(found.map((diagnostic) => diagnostic.code)).toEqual(['TS2339']);
  const expected = keys
    .map((key) => `"${key}"`)
    .toSorted((left, right) => left.localeCompare(right));
  expect(namedKeys(found[0]?.message ?? '')).toEqual(expected);
}

export function expectCleanCall(id: string): void {
  expect(refusedAt(markedLine(REFUSED_SOURCE, id) - 1)).toEqual([]);
}

export function expectRetired(id: string, name: string): void {
  const found = refusedAt(markedLine(REFUSED_SOURCE, id));
  expect(found).toHaveLength(1);
  expect(['TS2305', 'TS2724']).toContain(found[0]?.code);
  expect(found[0]?.message).toContain(name);
}
