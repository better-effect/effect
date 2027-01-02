import type { Template } from '../generate.ts';
import type { ImportExtension, ImportStyle } from '../types.ts';
import { importLines } from './imports.ts';
import { sqlFailuresText } from './sql-failures.ts';

export type SQLModule = 'sql-failures' | 'pg' | 'mysql' | 'sqlite' | 'mssql';

type Driver = Exclude<SQLModule, 'sql-failures'>;

const DRIVER_TITLES: Readonly<Record<Driver, string>> = Object.freeze({
  pg: 'Postgres',
  mysql: 'MySQL',
  sqlite: 'SQLite',
  mssql: 'SQL Server',
});

function driverText(
  driver: Driver,
  options: {
    readonly importStyle: ImportStyle;
    readonly extension: ImportExtension;
    readonly policiesImport?: './policies' | '../src/policies';
  },
): string {
  const { importStyle, extension, policiesImport = '../src/policies' } = options;
  const failures = `./sql-failures${extension}`;
  const policies = `${policiesImport}${extension}`;
  return [
    ...importLines(importStyle, [{ from: 'core', values: ['airlock'], types: ['Airlock'] }]),
    `import { toDatabaseFailure } from '${failures}';`,
    `import type { DatabaseFailure } from '${failures}';`,
    `import { database } from '${policies}';`,
    '',
    `/** The airlock of one ${DRIVER_TITLES[driver]} statement: one call, and what it throws becomes a DatabaseFailure. */`,
    `export const ${driver}: Airlock<DatabaseFailure> = airlock({`,
    '  classify: toDatabaseFailure,',
    '  retryOnError: false,',
    '  times: database.times,',
    '  policy: database.policy,',
    '});',
    '',
  ].join('\n');
}

export function sqlTemplate(module: SQLModule): Template {
  return Object.freeze<Template>({
    path: `airlocks/${module}.ts`,
    text: module === 'sql-failures' ? sqlFailuresText : (options) => driverText(module, options),
  });
}
