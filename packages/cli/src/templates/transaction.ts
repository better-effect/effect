import type { Template } from '../generate.ts';
import type { ImportExtension, ImportStyle } from '../types.ts';
import { importLines } from './imports.ts';

export type TransactionLibrary = 'kysely' | 'drizzle';

interface LibraryPart {
  readonly types: string;
  readonly database: string;
  readonly rest: string;
  readonly open: string;
}

const LIBRARY_PARTS: Readonly<Record<TransactionLibrary, LibraryPart>> = Object.freeze({
  kysely: Object.freeze<LibraryPart>({
    types: String.raw`/** The one member of a Kysely database that transaction calls. */
export interface KyselyDatabase<Handle> {
  transaction(): { execute<T>(work: (handle: Handle) => Promise<T>): Promise<T> };
}`,
    database: 'KyselyDatabase',
    rest: '',
    open: 'ctx.deps.db.transaction().execute',
  }),
  drizzle: Object.freeze<LibraryPart>({
    types: String.raw`/** The one member of a Drizzle database that transaction calls. */
export interface DrizzleDatabase<Handle> {
  transaction<T>(work: (handle: Handle) => Promise<T>): Promise<T>;
}

/** Refuses a synchronous driver, which commits before an async body has ended. */
export type TransactionAdmission<Db extends DrizzleDatabase<Db>> =
  Db['transaction'] extends <T>(work: (handle: Db) => T) => T
    ? [synchronousDriverHasNoAsyncTransactions: never]
    : [];`,
    database: 'DrizzleDatabase',
    rest: `
  ..._synchronousDriverHasNoAsyncTransactions: TransactionAdmission<R['db']>`,
    open: 'ctx.deps.db.transaction',
  }),
});

function transactionText(
  library: TransactionLibrary,
  options: { readonly importStyle: ImportStyle; readonly extension: ImportExtension },
): string {
  const part = LIBRARY_PARTS[library];
  const failures = `./sql-failures${options.extension}`;
  return [
    ...importLines(options.importStyle, [
      { from: 'core', values: ['asResult', 'op', 'unwrap'], types: ['Op'] },
    ]),
    `import { toDatabaseFailure } from '${failures}';`,
    `import type { DatabaseFailure } from '${failures}';`,
    '',
    part.types,
    '',
    '/** Runs body in one transaction: a value commits, and every other ending rolls back. */',
    `export function transaction<A, E, R extends { readonly db: ${part.database}<R['db']> }>(`,
    `  body: Op<A, E, R>,${part.rest}`,
    '): NoInfer<Op<A, E | DatabaseFailure, R>> {',
    String.raw`  return op<{ deps: R; errors: E | DatabaseFailure }>('transaction')(async (ctx) => {
    let thrownInside: { readonly value: unknown } | undefined;
    let commitSent = false;
    try {`,
    `      return await ${part.open}(async (handle) => {`,
    String.raw`        try {
          const result = await ctx.use(
            asResult(async (deps: R, run) => await body({ ...deps, db: handle }, run)),
          );
          if (result.kind === 'failure') return ctx.fail(result.error);
          const value = unwrap(result);
          ctx.signal.throwIfAborted();
          commitSent = true;
          return value;
        } catch (thrown) {
          thrownInside = { value: thrown };
          throw thrown;
        }
      });
    } catch (thrown) {
      if (thrownInside !== undefined && Object.is(thrownInside.value, thrown)) throw thrown;
      return ctx.fail(toDatabaseFailure(thrown, { commitSent }));
    }
  });
}`,
    '',
  ].join('\n');
}

export function transactionTemplate(library: TransactionLibrary): Template {
  return Object.freeze<Template>({
    path: `airlocks/${library}.ts`,
    text: (options) => transactionText(library, options),
  });
}
