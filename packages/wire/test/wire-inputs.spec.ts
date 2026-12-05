import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { Factories, FactoryContext } from '../src/index.ts';
import { failureOf, valueOf } from './support/outcomes.ts';

const TEST_DIR = fileURLToPath(new URL('.', import.meta.url));
const TSC_PATH = join(TEST_DIR, '..', '..', '..', 'node_modules', 'typescript', 'lib', 'tsc.js');
// Outside the folders that repository-wide scans walk, so a scan running beside the tests never sees a vanishing file.
const SCRATCH_ROOT = join(TEST_DIR, '..', 'node_modules');
const COMPILE_TIMEOUT_MS = 120_000;
const ACCEPTED_NAME = 'accepted.ts';
const REFUSED_NAME = 'refused.ts';
const STORED_NAME = 'stored.ts';
const UNION_OP_NAME = 'union-op.ts';
const UNIONS_NAME = 'unions.ts';
const INFERRED_NAME = 'inferred.ts';
const INDEXED_NAME = 'indexed.ts';
const ERRORS_NAME = 'errors.ts';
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

const STORED_SOURCE = `import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { wire } from '../../src/index.ts';
import { expectMutual } from '../../test/support/types.ts';

const needsClock = op<{ deps: { clock: number } }>('needsClock')((ctx) => Promise.resolve(ctx.deps.clock));
const noClock = wire({ client: () => needsClock });
export const o = noClock.deps;
expectMutual<typeof noClock.deps, Op<{ readonly client: typeof needsClock }>>();
`;

const UNION_OP_SOURCE = `import { op } from '@better-effect/core';
import { wire } from '../../src/index.ts';

const needsClock = op<{ deps: { clock: number } }>('needsClock')((ctx) => Promise.resolve(ctx.deps.clock));
declare const eitherClient: (() => number) | (() => typeof needsClock);
const oneReturn = wire({ client: eitherClient });
export const uo = oneReturn.deps;
`;

const UNIONS_SOURCE = `import { run } from '@better-effect/core';
import { wire } from '../../src/index.ts';

interface Db {
  query(sql: string): number;
}
declare const eitherUsers: ((deps: { db: Db }) => number) | ((deps: { clock: number }) => number);
const both = wire({ db: (): Db => ({ query: () => 1 }), clock: () => 7, users: eitherUsers });
export const builtBoth = run(both.deps);

declare const eitherMap: { ping: () => number } | { pong: () => number };
export const builtEither = run(wire(eitherMap).deps);
`;

const INFERRED_SOURCE = `import { run } from '@better-effect/core';
import { wire } from '../../src/index.ts';

declare const flag: boolean;
const map = flag ? { ping: () => 1 } : { pong: () => 2 };
export const builtHeld = run(wire(map).deps);
export const builtInline = run(wire(flag ? { ping: () => 1 } : { pong: () => 2 }).deps);
`;

const INDEXED_SOURCE = `import { run } from '@better-effect/core';
import { wire } from '../../src/index.ts';

declare const indexed: Record<string, () => number>;
export const builtIndexed = run(wire(indexed).deps);
`;

const ERRORS_SOURCE = `import type { ErrorOf, Op } from '@better-effect/core';
import { wire } from '../../src/index.ts';
import type { FactoryContext } from '../../src/index.ts';
import { expectMutual } from '../../test/support/types.ts';

declare const failing: Op<number, 'unavailable'>;
declare const eitherFailing:
  | { remote: (deps: object, context: FactoryContext<'unavailable'>) => Promise<number> }
  | { local: () => number };
const wiring = wire(eitherFailing);
expectMutual<ErrorOf<typeof wiring.deps>, 'unavailable'>();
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

/** Every non-empty line ends up in a diagnostic or in `unlocated`, so nothing the compiler says is dropped. */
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

/** Compiles one source text as a file of a scratch folder under `SCRATCH_ROOT`. */
function compileScratch(name: string, source: string): Compiled {
  const dir = mkdtempSync(join(SCRATCH_ROOT, '.work-'));
  try {
    writeFileSync(join(dir, name), source);
    const config = {
      extends: '../../../../tsconfig.base.json',
      compilerOptions: {
        noEmit: true,
        emitDeclarationOnly: false,
        composite: false,
        incremental: false,
        declaration: false,
        isolatedDeclarations: false,
        rewriteRelativeImportExtensions: false,
        types: ['node'],
      },
      files: [name],
    };
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify(config));
    const child = spawnSync(
      process.execPath,
      [TSC_PATH, '-p', 'tsconfig.json', '--pretty', 'false'],
      {
        cwd: dir,
        encoding: 'utf8',
        timeout: COMPILE_TIMEOUT_MS,
      },
    );
    return { status: child.status, stderr: child.stderr, ...parseOutput(child.stdout) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const compiles: Map<string, Compiled> = new Map();
function compileOnce(name: string, source: string): Compiled {
  const compiled = compiles.get(name) ?? compileScratch(name, source);
  compiles.set(name, compiled);
  return compiled;
}
const accepted = (): Compiled => compileOnce(ACCEPTED_NAME, ACCEPTED_SOURCE);
const refused = (): Compiled => compileOnce(REFUSED_NAME, REFUSED_SOURCE);
const stored = (): Compiled => compileOnce(STORED_NAME, STORED_SOURCE);
const unionOp = (): Compiled => compileOnce(UNION_OP_NAME, UNION_OP_SOURCE);
const unions = (): Compiled => compileOnce(UNIONS_NAME, UNIONS_SOURCE);
const inferred = (): Compiled => compileOnce(INFERRED_NAME, INFERRED_SOURCE);
const indexed = (): Compiled => compileOnce(INDEXED_NAME, INDEXED_SOURCE);
const errors = (): Compiled => compileOnce(ERRORS_NAME, ERRORS_SOURCE);

/** The compiler ran, said nothing at all and succeeded. */
function expectClean(compiled: Compiled): void {
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.unlocated).toEqual([]);
  expect(compiled.stderr).toBe('');
  expect(compiled.status).toBe(0);
}

/** The 1-based line of the first line of `source` that ends with `ending`. */
function lineEnding(source: string, ending: string): number {
  const index = source.split('\n').findIndex((line) => line.endsWith(ending));
  if (index === -1) throw new Error(`no line ends with ${ending}`);
  return index + 1;
}
const markedLine = (source: string, id: string): number => lineEnding(source, `// refuse:${id}`);

function refusedAt(line: number): readonly Diagnostic[] {
  return refused().diagnostics.filter(
    (found) => found.file === REFUSED_NAME && found.line === line,
  );
}

/** The union members of the key argument of the `WireInputError` type a message names, sorted. */
function namedKeys(message: string): readonly string[] {
  const argument = /on type 'WireInputError<([^<>]*)>'/.exec(message)?.[1] ?? '';
  return argument.split(' | ').toSorted((left, right) => left.localeCompare(right));
}

/** The marked line has exactly one diagnostic, a TS2339 on `WireInputError` of exactly the given keys. */
function expectRefusedUse(id: string, ...keys: readonly string[]): void {
  const found = refusedAt(markedLine(REFUSED_SOURCE, id));
  expect(found.map((diagnostic) => diagnostic.code)).toEqual(['TS2339']);
  const expected = keys
    .map((key) => `"${key}"`)
    .toSorted((left, right) => left.localeCompare(right));
  expect(namedKeys(found[0]?.message ?? '')).toEqual(expected);
}

/** The line above the marked one holds the `wire` call, which must compile. */
function expectCleanCall(id: string): void {
  expect(refusedAt(markedLine(REFUSED_SOURCE, id) - 1)).toEqual([]);
}

function expectRetired(id: string, name: string): void {
  const found = refusedAt(markedLine(REFUSED_SOURCE, id));
  expect(found).toHaveLength(1);
  expect(['TS2305', 'TS2724']).toContain(found[0]?.code);
  expect(found[0]?.message).toContain(name);
}

interface Db {
  query(sql: string): number;
}

interface AppDeps {
  readonly db: Db;
  readonly users: number;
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
    '[wire-inputs:6] a returned op that needs a dep the map lacks is stored, so the wiring compiles',
    () => {
      expectClean(stored());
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

  it('[wire-inputs:10] [regression] a map typed with satisfies Factories<D> wires and runs', async () => {
    const db: Db = { query: () => 1 };
    const typed = wire({
      db: (): Db => db,
      users: (deps) => deps.db.query('x'),
    } satisfies Factories<AppDeps>);
    const outcome = await run(typed.deps);
    expect(outcome).toEqual({ kind: 'ok', value: { db, users: 1 } });
    expect(valueOf(outcome).db).toBe(db);
  });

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
    '[wire-inputs:14] a factory that may return an op is stored whatever it returns, so the wiring compiles',
    () => {
      expectClean(unionOp());
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:15] [regression] unions that every branch satisfies compile clean',
    () => {
      expectClean(unions());
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:16] an inferred union of sound maps compiles clean',
    () => {
      expectClean(inferred());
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

  it(
    '[wire-inputs:19] [regression] a bare string-indexed map compiles clean',
    () => {
      expectClean(indexed());
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:20] the wiring of a union of maps keeps the typed failure of a key that only one map holds',
    async () => {
      expectClean(errors());
      const failing = op<{ errors: 'unavailable' }>('remote')((ctx) => ctx.fail('unavailable'));
      const wiring = wire({
        remote: (_deps: object, { use }: FactoryContext<'unavailable'>) => use(failing),
      });
      expect(failureOf(await run(wiring.deps))).toBe('unavailable');
    },
    COMPILE_TIMEOUT_MS,
  );
});
