import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { rules } from '../src/rules/index.ts';
import { runRuleCases } from './harness.ts';
import { fileOf, lines, migrated } from './support/shadowed-name-migration.ts';
import { BINDING_ROWS, CLASS_ROWS, TYPE_ROWS, rewrittenRow } from './support/builder-rows.ts';

const BUILDER_ROWS = [...TYPE_ROWS, ...BINDING_ROWS, ...CLASS_ROWS];

const defaultBody = (param: string, local: string): string =>
  `export function sample(${param}exit = Effect.runPromiseExit(program)) { ${local}return exit; }`;

const typeNameFile = (local: string): string =>
  lines(
    "import { Effect } from 'effect';",
    "import type { ErrorOf } from '@better-effect/core';",
    `export function sample() { ${local}return Effect.gen(function* () { return yield* program; }); }`,
    '',
  );

describe('migrate rules and names that do not hide the import', () => {
  for (const { title, code, output } of BUILDER_ROWS) {
    it(`[SHN-37] migrate-gen writes the imported builder beside ${title}`, () => {
      expect(migrated('migrate-gen', code)).toStrictEqual({ output, reported: false });
    });
  }

  it('[SHN-39] a const of the function body does not hide the name from a parameter default', () => {
    const code = fileOf('run', defaultBody('', 'const start = 1; '));

    expect(migrated('migrate-run', code).output).toContain('(exit = start(program');
  });

  it('[SHN-40] [regression] a parameter hides the name from a later default', () => {
    const code = fileOf('run', defaultBody('start: number, ', ''));

    expect(migrated('migrate-run', code)).toStrictEqual({ output: code, reported: true });
  });

  it('[SHN-41] [regression] a local type withholds a fix that writes the imported type', () => {
    const code = typeNameFile('type ErrorOf = string; ');

    expect(migrated('migrate-gen', code)).toStrictEqual({ output: code, reported: true });
  });

  it('[SHN-42] [regression] a fix writes the imported type when no local type hides it', () => {
    expect(migrated('migrate-gen', typeNameFile('')).output).toContain('ErrorOf<typeof program>');
  });

  it('[SHN-43] [regression] a generator that reads its own name keeps its text', () => {
    const code = fileOf(
      'op',
      "export const sample = Effect.fn('sample')(function* start() { log(start); return yield* program; });",
    );

    expect(migrated('migrate-gen', code)).toStrictEqual({ output: code, reported: true });
  });
});

const registered = rules['migrate-gen'];
assert(registered !== undefined, 'the registry has no migrate-gen rule');

runRuleCases(
  'migrate-gen',
  registered,
  {
    valid: [],
    invalid: BUILDER_ROWS.map((row) => rewrittenRow('[migrate-gen][SHN-38]', row)),
  },
  { hosts: ['eslint', 'oxlint'] },
);

interface OwnBinding {
  readonly rule: string;
  readonly name: string;
  readonly hidden: string;
  readonly body: string;
  readonly written: string;
  readonly filename?: string;
}

const OWN_BINDINGS: readonly OwnBinding[] = [
  {
    rule: 'migrate-services',
    name: 'provide',
    hidden: 'use',
    body: lines(
      'const runtime = ManagedRuntime.make(layer);',
      'export const sample = () => runtime.runPromise(program);',
    ),
    written: 'supply(program, await use(runtime))',
  },
  {
    rule: 'migrate-run',
    name: 'provide',
    hidden: 'use',
    body: 'export const sample = () => run(program, { store: () => impl });',
    written: 'supply(program, await use(',
  },
  {
    rule: 'migrate-error-handling',
    name: 'causeOf',
    hidden: 'use',
    body: 'export const sample = Effect.catchCause(program, (cause) => { report(Cause.squash(cause)); return Effect.succeed(1); });',
    written: 'report(supply(',
  },
  {
    rule: 'migrate-combinators',
    name: 'op',
    hidden: 'e',
    body: 'export const sample = Effect.orDie(program);',
    written: '(e) => supply(',
  },
  {
    rule: 'migrate-run',
    name: 'run',
    hidden: 'result',
    body: lines(
      'export async function sample(id: string) {',
      '  return Effect.runPromise(Effect.match(load(id), { onSuccess: render, onFailure: renderError }));',
      '}',
    ),
    written: 'const result = await supply(load(id)',
  },
  {
    rule: 'migrate-resources',
    name: 'resource',
    hidden: 'finalizer',
    body: lines(
      'export const sample = op()(async ({ use }) => {',
      '  await use(Effect.addFinalizer(() => Effect.sync(() => audit())));',
      '  return await use(query());',
      '});',
    ),
    written: 'await using finalizer = await use(supply(',
  },
  {
    rule: 'migrate-run',
    name: 'unwrap',
    hidden: 'r',
    body: 'export const sample = await Effect.runPromise(Effect.flip(program));',
    written: ': supply(r)',
    filename: 'src/sample.test.ts',
  },
];

interface CopiedBinding {
  readonly title: string;
  readonly rule: string;
  readonly imported: string;
  readonly body: string;
  readonly written: string;
}

const COPIED_BINDINGS: readonly CopiedBinding[] = [
  {
    title: 'a copied callback that binds the name itself',
    rule: 'migrate-combinators',
    imported: 'map as use',
    body: 'export const sample = Effect.asVoid(build(({ use }) => use(1)));',
    written: 'use(build(({ use }) => use(1))',
  },
  {
    title: 'a copied callback that declares the name with const',
    rule: 'migrate-combinators',
    imported: 'map as start',
    body: 'export const sample = Effect.asVoid(build(() => { const start = 1; return start; }));',
    written: 'start(build(() => { const start = 1; return start; })',
  },
  {
    title: 'a copied callback that declares the name with using',
    rule: 'migrate-combinators',
    imported: 'map as start',
    body: 'export const sample = Effect.asVoid(build(() => { using start = open(); return start; }));',
    written: 'start(build(() => { using start = open(); return start; })',
  },
  {
    title: 'a copied callback with an imported parameter type',
    rule: 'migrate-combinators',
    imported: 'map, type Op',
    body: 'export const sample = Effect.asVoid(build((query: Op<number>) => query));',
    written: 'map(build((query: Op<number>) => query)',
  },
  {
    title: 'a copied callback with an imported default value',
    rule: 'migrate-combinators',
    imported: 'map',
    body: 'export const sample = Effect.asVoid(build((each = map) => each));',
    written: 'map(build((each = map) => each)',
  },
  {
    title: 'a generator with an imported parameter type',
    rule: 'migrate-gen',
    imported: 'op, type Op',
    body: 'export const sample = Effect.fn(function* (query: Op<number>) { return yield* query; });',
    written: '(query: Op<number>) => op',
  },
  {
    title: 'a generator with a trailing comma after an imported parameter type',
    rule: 'migrate-gen',
    imported: 'op, type Op',
    body: 'export const sample = Effect.fn(function* (query: Op<number>,) { return yield* query; });',
    written: '(query: Op<number>) => op',
  },
];

const importingFileOf = (imported: string, body: string): string =>
  lines(
    "import { Cause, Effect, ManagedRuntime } from 'effect';",
    `import { ${imported} } from '@better-effect/core';`,
    body,
    '',
  );

describe('migrate rules and names that the fix binds itself', () => {
  for (const { rule, name, hidden, body, written, filename } of OWN_BINDINGS) {
    it(`[SHN-3776-1] ${rule} reports without a fix when its own ${hidden} hides ${name}`, () => {
      const code = importingFileOf(`${name} as ${hidden}`, body);

      expect(migrated(rule, code, filename)).toStrictEqual({ output: code, reported: true });
    });

    it(`[SHN-3776-2] [regression] ${rule} writes ${name} under an alias that it does not bind`, () => {
      const code = importingFileOf(`${name} as supply`, body);

      expect(migrated(rule, code, filename).output).toContain(written);
    });
  }

  for (const { title, rule, imported, body, written } of COPIED_BINDINGS) {
    it(`[SHN-3776-3] [regression] ${title} keeps the fix`, () => {
      const code = importingFileOf(imported, body);

      expect(migrated(rule, code).output).toContain(written);
    });
  }
});
