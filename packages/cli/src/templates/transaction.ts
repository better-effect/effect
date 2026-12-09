import type { Template } from '../generate.ts';
import type { ImportExtension, ImportStyle } from '../types.ts';
import { importLines } from './imports.ts';

export type TransactionLibrary = 'kysely' | 'drizzle';

interface TextOptions {
  readonly importStyle: ImportStyle;
  readonly extension: ImportExtension;
}

function failureImports(extension: ImportExtension): readonly string[] {
  const from = `./sql-failures${extension}`;
  return [
    `import { toDatabaseFailure } from '${from}';`,
    `import type { DatabaseFailure } from '${from}';`,
  ];
}

function kyselyTypes(): readonly string[] {
  return [
    '/** A Kysely database whose transaction callback receives the handle. */',
    'export interface KyselyDatabase<Handle> {',
    '  transaction(): {',
    '    execute<T>(work: (handle: Handle) => Promise<T>): Promise<T>;',
    '  };',
    '}',
    '',
    '/** Runs one body in one Kysely transaction. */',
    "export function transaction<A, E, R extends { readonly db: KyselyDatabase<R['db']> }>(",
    '  body: Op<A, E, R>,',
    '): NoInfer<Op<A, E | DatabaseFailure, R>> {',
  ];
}

function drizzleTypes(): readonly string[] {
  return [
    '/** A Drizzle database whose transaction callback receives the handle. */',
    'export interface DrizzleDatabase<Handle> {',
    '  transaction<T>(work: (handle: Handle) => Promise<T>): Promise<T>;',
    '}',
    '',
    'type SynchronousTransaction<Db> = <T>(work: (handle: Db) => T) => T;',
    '',
    '/** Refuses a synchronous driver, which has no async transaction. */',
    'export type TransactionAdmission<Db> = Db extends {',
    '  readonly transaction: SynchronousTransaction<Db>;',
    '}',
    '  ? [synchronousDriverHasNoAsyncTransactions: never]',
    '  : [];',
    '',
    '/** Runs one body in one Drizzle transaction. */',
    "export function transaction<A, E, R extends { readonly db: DrizzleDatabase<R['db']> }>(",
    '  body: Op<A, E, R>,',
    "  ...synchronousDriverHasNoAsyncTransactions: TransactionAdmission<R['db']>",
    '): NoInfer<Op<A, E | DatabaseFailure, R>> {',
  ];
}

function runtimeLines(open: string): readonly string[] {
  return [
    "  return op<{ deps: R; errors: E | DatabaseFailure }>('transaction')(async (ctx) => {",
    '    let commitSent = false;',
    '    let fromBody: { readonly failure?: E; readonly thrown?: unknown } | undefined;',
    '    try {',
    `      return await ${open}(async (handle) => {`,
    '        try {',
    '          const result = await body(',
    '            { ...ctx.deps, db: handle },',
    '            { signal: ctx.signal, attempt: ctx.attempt },',
    '          );',
    "          if (result.kind === 'failure') {",
    '            fromBody = { failure: result.error };',
    '            throw result.error;',
    '          }',
    "          if (result.kind !== 'ok') {",
    "            const value: unknown = result.kind === 'defect' ? result.defect : result.reason;",
    '            fromBody = { thrown: value };',
    '            throw value;',
    '          }',
    '          if (ctx.signal.aborted) {',
    '            const reason: unknown = ctx.signal.reason;',
    '            fromBody = { thrown: reason };',
    '            throw reason;',
    '          }',
    '          commitSent = true;',
    '          return result.value;',
    '        } catch (thrown) {',
    '          if (fromBody === undefined) fromBody = { thrown };',
    '          throw thrown;',
    '        }',
    '      });',
    '    } catch (thrown) {',
    '      if (fromBody?.failure !== undefined && thrown === fromBody.failure) {',
    '        return ctx.fail(fromBody.failure);',
    '      }',
    '      if (fromBody?.thrown !== undefined && thrown === fromBody.thrown) throw thrown;',
    '      return ctx.fail(toDatabaseFailure(thrown, { commitSent }));',
    '    }',
    '  });',
    '}',
    '',
  ];
}

function transactionText(library: TransactionLibrary, options: TextOptions): string {
  const open =
    library === 'kysely' ? 'ctx.deps.db.transaction().execute' : 'ctx.deps.db.transaction';
  const types = library === 'kysely' ? kyselyTypes() : drizzleTypes();
  return [
    ...importLines(options.importStyle, [{ from: 'core', values: ['op'], types: ['Op'] }]),
    ...failureImports(options.extension),
    '',
    ...types,
    ...runtimeLines(open),
  ].join('\n');
}

export function transactionTemplate(library: TransactionLibrary): Template {
  const path = library === 'kysely' ? 'airlocks/kysely.ts' : 'airlocks/drizzle.ts';
  return Object.freeze<Template>({
    path,
    text: (options) => transactionText(library, options),
  });
}
