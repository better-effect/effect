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
    `import { Deadlock, SerializationFailure, toDatabaseFailure } from '${from}';`,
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
    '  body: Op<A, E, R> & Idempotent,',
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
    '  body: Op<A, E, R> & Idempotent,',
    "  ...synchronousDriverHasNoAsyncTransactions: TransactionAdmission<R['db']>",
    '): NoInfer<Op<A, E | DatabaseFailure, R>> {',
  ];
}

function guardLines(library: TransactionLibrary): readonly string[] {
  const test =
    library === 'kysely'
      ? "Reflect.get(db, 'isTransaction') === true"
      : "typeof Reflect.get(db, 'rollback') === 'function'";
  return [
    '/** True for the handle of an open transaction: only its owner runs the whole body again. */',
    'function isTransactionHandle(db: object): boolean {',
    `  return ${test};`,
    '}',
    '',
    'function isConflict(failure: unknown): boolean {',
    '  return failure instanceof Deadlock || failure instanceof SerializationFailure;',
    '}',
    '',
  ];
}

function runtimeLines(open: string): readonly string[] {
  return [
    "  return op<{ deps: R; errors: E | DatabaseFailure }>('transaction')(async (ctx) => {",
    '    const once = async (attempt: number): Promise<Ok<A> | Err<E | DatabaseFailure>> => {',
    '      let commitSent = false;',
    '      let fromBody:',
    "        | { readonly kind: 'failure'; readonly error: E }",
    "        | { readonly kind: 'threw' }",
    '        | undefined;',
    '      try {',
    `        const committed = await ${open}(async (handle) => {`,
    '          try {',
    '            const result = await body({ ...ctx.deps, db: handle }, { signal: ctx.signal, attempt });',
    "            if (result.kind === 'failure') {",
    "              fromBody = { kind: 'failure', error: result.error };",
    '              throw result.error;',
    '            }',
    "            if (result.kind !== 'ok') {",
    "              const value: unknown = result.kind === 'defect' ? result.defect : result.reason;",
    '              throw value;',
    '            }',
    '            if (ctx.signal.aborted) {',
    '              const reason: unknown = ctx.signal.reason;',
    '              throw reason;',
    '            }',
    '            commitSent = true;',
    '            return result.value;',
    '          } catch (thrown) {',
    "            if (fromBody === undefined) fromBody = { kind: 'threw' };",
    '            throw thrown;',
    '          }',
    '        });',
    '        return ok(committed);',
    '      } catch (thrown) {',
    "        if (fromBody?.kind === 'failure' && thrown === fromBody.error) {",
    '          return err(fromBody.error);',
    '        }',
    "        if (fromBody?.kind === 'threw') throw thrown;",
    '        return err(toDatabaseFailure(thrown, { commitSent }));',
    '      }',
    '    };',
    '    const mayRetry = body.idempotent === true && !isTransactionHandle(ctx.deps.db);',
    '    const extraTries = mayRetry ? AIRLOCK_RETRY_TIMES : 0;',
    '    for (let retried = 0; ; retried += 1) {',
    '      const result = await once(ctx.attempt + retried);',
    "      if (result.kind === 'ok') return result.value;",
    '      if (retried >= extraTries || !isConflict(result.error)) return ctx.fail(result.error);',
    '      const ceiling = Math.min(',
    '        AIRLOCK_RETRY_MAX_DELAY,',
    '        AIRLOCK_RETRY_BASE * AIRLOCK_RETRY_FACTOR ** retried,',
    '      );',
    '      await ctx.sleep(Math.ceil(ctx.random() * ceiling));',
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
    ...importLines(options.importStyle, [
      {
        from: 'core',
        values: [
          'AIRLOCK_RETRY_BASE',
          'AIRLOCK_RETRY_FACTOR',
          'AIRLOCK_RETRY_MAX_DELAY',
          'AIRLOCK_RETRY_TIMES',
          'err',
          'ok',
          'op',
        ],
        types: ['Err', 'Idempotent', 'Ok', 'Op'],
      },
    ]),
    ...failureImports(options.extension),
    '',
    ...guardLines(library),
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
