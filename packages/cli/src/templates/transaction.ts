import type { Template } from '../generate.ts';
import type { ImportExtension, ImportStyle } from '../types.ts';
import { importLines } from './imports.ts';
import { drizzleLines } from './transaction-drizzle.ts';
import { guardLines } from './transaction-guard.ts';
import { kyselyLines } from './transaction-kysely.ts';

export type TransactionLibrary = 'kysely' | 'drizzle';

interface TextOptions {
  readonly importStyle: ImportStyle;
  readonly extension: ImportExtension;
  readonly policiesImport?: './policies' | '../src/policies';
}

interface LibraryText {
  readonly lines: readonly string[];
  readonly nested: string;
  readonly beforeFirstTry: readonly string[];
  readonly once: string;
}

function failureImports(extension: ImportExtension): readonly string[] {
  const from = `./sql-failures${extension}`;
  return [
    `import { Deadlock, SerializationFailure, toDatabaseFailure } from '${from}';`,
    `import type { DatabaseFailure } from '${from}';`,
  ];
}

function optionLines(): readonly string[] {
  return [
    '/** Runs the body once: a deadlock comes back as a failure, so the body needs no mark. */',
    'export interface TransactionWithoutRetry {',
    '  readonly retryOnError: false;',
    '}',
    '',
  ];
}

const MAY_RETRY =
  '    const mayRetry = options?.retryOnError !== false && body.idempotent === true;';

function kyselyText(): LibraryText {
  return {
    lines: kyselyLines(),
    nested: 'runNested(body, run, state, ctx.attempt)',
    beforeFirstTry: [
      '    refuseForeign(db);',
      MAY_RETRY,
      '    const extraTries = mayRetry ? database.times : 0;',
    ],
    once: 'runOnce(body, run, ctx.attempt + retried)',
  };
}

function drizzleText(): LibraryText {
  return {
    lines: drizzleLines(),
    nested: 'runCall(body, run, ctx.attempt, { parent: state, raced: false })',
    beforeFirstTry: [
      '    refuseDriver(db);',
      '    const openedByApp = isTransactionHandle(db);',
      '    const place = { parent: undefined, raced: !openedByApp };',
      MAY_RETRY,
      '    const extraTries = mayRetry && !openedByApp ? database.times : 0;',
    ],
    once: 'runCall(body, run, ctx.attempt + retried, place)',
  };
}

function opLines(text: LibraryText): readonly string[] {
  return [
    "  return op<{ deps: R; errors: E | DatabaseFailure }>('transaction')(async (ctx) => {",
    '    const cleanup: { failed: Caught } = { failed: undefined };',
    '    const raise = (): void => {',
    '      if (cleanup.failed !== undefined) throw cleanup.failed.error;',
    '    };',
    '    await using _cleanup = await ctx.use(resource(empty, raise, { releaseDeadline: Infinity }));',
    '    const finish = (ending: Ending<A, E | DatabaseFailure>): A => {',
    "      if (ending.kind === 'ok') return ending.value;",
    "      if (ending.kind === 'failure') return ctx.fail(ending.error);",
    '      throw ending.thrown;',
    '    };',
    '    const { db } = ctx.deps;',
    '    const run: TransactionRun<R> = { deps: ctx.deps, db, signal: ctx.signal, cleanup };',
    '    const state = stateOf(db);',
    '    if (state !== undefined) {',
    '      if (hasEnded(state)) throw endedError();',
    `      return finish(await ${text.nested});`,
    '    }',
    ...text.beforeFirstTry,
    '    if (!Number.isSafeInteger(extraTries) || extraTries < 0) {',
    "      throw new RangeError('transaction: database.times must be a whole number of 0 or more');",
    '    }',
    '    const startedAt = ctx.now();',
    '    for (let retried = 0; ; retried += 1) {',
    `      const ending = await ${text.once};`,
    "      const conflict = ending.kind === 'failure' && isConflict(ending.error);",
    '      const again = conflict && cleanup.failed === undefined && retried < extraTries;',
    '      if (!again) return finish(ending);',
    '      const wait = database.policy({',
    '        attempt: retried + 1,',
    '        elapsed: Math.max(0, ctx.now() - startedAt),',
    '        startedAt,',
    '        error: ending.error,',
    '        random: ctx.random,',
    '      });',
    '      if (wait === undefined) return finish(ending);',
    '      if (!Number.isFinite(wait) || wait < 0) {',
    '        throw new RangeError(',
    "          'transaction: database.policy must return milliseconds of 0 or more, or undefined',",
    '        );',
    '      }',
    '      await ctx.sleep(Math.ceil(wait));',
    '    }',
    '  });',
    '}',
    '',
  ];
}

function transactionText(library: TransactionLibrary, options: TextOptions): string {
  const { importStyle, extension, policiesImport = '../src/policies' } = options;
  const text = library === 'kysely' ? kyselyText() : drizzleText();
  return [
    ...importLines(importStyle, [
      { from: 'core', values: ['op', 'resource'], types: ['Idempotent', 'Op'] },
    ]),
    ...failureImports(extension),
    `import { database } from '${policiesImport}${extension}';`,
    '',
    ...guardLines(library),
    ...optionLines(),
    ...text.lines,
    ...opLines(text),
  ].join('\n');
}

export function transactionTemplate(library: TransactionLibrary): Template {
  const path = library === 'kysely' ? 'airlocks/kysely.ts' : 'airlocks/drizzle.ts';
  return Object.freeze<Template>({
    path,
    text: (options) => transactionText(library, options),
  });
}
