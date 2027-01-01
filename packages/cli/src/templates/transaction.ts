import type { Template } from '../generate.ts';
import type { ImportExtension, ImportStyle } from '../types.ts';
import { importLines } from './imports.ts';
import { drizzleLines } from './transaction-drizzle.ts';
import { kyselyLines } from './transaction-kysely.ts';

export type TransactionLibrary = 'kysely' | 'drizzle';

interface TextOptions {
  readonly importStyle: ImportStyle;
  readonly extension: ImportExtension;
  readonly policiesImport?: './policies' | '../src/policies';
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

function guardImports(library: TransactionLibrary, extension: ImportExtension): readonly string[] {
  const from = `./transaction-guard${extension}`;
  const caught = library === 'kysely' ? 'Caught, ' : '';
  return [
    `import type { ${caught}Ending, TransactionRoot, TransactionRun, TransactionState } from '${from}';`,
    `import { endedError, endingOf, guarded, hasEnded, runTransaction, unlessBroken } from '${from}';`,
  ];
}

function transactionText(library: TransactionLibrary, options: TextOptions): string {
  const { importStyle, extension, policiesImport = '../src/policies' } = options;
  const failures = `./sql-failures${extension}`;
  const lines = library === 'kysely' ? kyselyLines : drizzleLines;
  return [
    ...importLines(importStyle, [{ from: 'core', types: ['Idempotent', 'Op'] }]),
    `import { toDatabaseFailure } from '${failures}';`,
    `import type { DatabaseFailure } from '${failures}';`,
    `import { database } from '${policiesImport}${extension}';`,
    ...guardImports(library, extension),
    '',
    ...lines(optionLines()),
  ].join('\n');
}

export function transactionTemplate(library: TransactionLibrary): Template {
  const path = library === 'kysely' ? 'airlocks/kysely.ts' : 'airlocks/drizzle.ts';
  return Object.freeze<Template>({
    path,
    text: (options) => transactionText(library, options),
  });
}
