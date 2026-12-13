import { noWildcardModuleSyntaxRule } from '../../src/rules/no-wildcard-module-syntax.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';

const lines = (...rows: readonly string[]): string => rows.join('\n');

const allowed = (id: string, text: string, code: string, tag = ''): ValidCase => ({
  name: `[NWM-${id}]${tag} ${text} (valid): ${code.replaceAll('\n', ' ')}`,
  code,
});

const wildcardImport = (kind: string, source = 'm') => report('wildcardImport', { source, kind });
const wildcardReExport = (kind: string, source = 'm') =>
  report('wildcardReExport', { source, kind });

const reported = (
  id: string,
  text: string,
  code: string,
  errors: InvalidCase['errors'],
): InvalidCase => ({
  name: `[NWM-${id}] ${text} (invalid): ${code.replaceAll('\n', ' ')}`,
  code,
  errors,
});

const valid: readonly ValidCase[] = [
  allowed('01', 'a named import is not a wildcard', "import { a } from 'm';"),
  allowed('02', 'a default import is not a wildcard', "import d from 'm';"),
  allowed('03', 'a side-effect import is not a wildcard', "import 'm';"),
  allowed('04', 'a type-only named import is not a wildcard', "import type { T } from 'm';"),
  allowed('05', 'a named re-export is not a wildcard', "export { x } from 'm';", ' [regression]'),
  allowed(
    '06',
    'a renamed re-export is not a wildcard',
    "export { x as y } from 'm';",
    ' [regression]',
  ),
  allowed(
    '07',
    'a type-only named re-export is not a wildcard',
    "export type { T } from 'm';",
    ' [regression]',
  ),
  allowed(
    '08',
    'a dynamic import is not a wildcard statement',
    "const loaded = import('m');",
    ' [regression]',
  ),
  allowed(
    '09',
    'wildcard text in a string is data',
    'const text = "import * as z from \'zod/mini\'";',
    ' [regression]',
  ),
  allowed(
    '10',
    'wildcard text in a template literal is data',
    "const text = `export * from 'm'`;",
    ' [regression]',
  ),
  allowed(
    '11',
    'wildcard text in a line comment is not read',
    lines("// import * as z from 'zod/mini'", 'export const x = 1;'),
    ' [regression]',
  ),
  allowed(
    '12',
    'wildcard text in a doc block is not read',
    lines("/** import * as z from 'zod/mini' */", 'export const x = 1;'),
    ' [regression]',
  ),
];

const invalid: readonly InvalidCase[] = [
  reported('13', 'a namespace import is reported', "import * as ns from 'm';", [
    wildcardImport('import * as'),
  ]),
  reported('14', 'a type-only namespace import is reported', "import type * as ns from 'm';", [
    wildcardImport('import type * as'),
  ]),
  reported('15', 'an export-star re-export is reported', "export * from 'm';", [
    wildcardReExport('export *'),
  ]),
  reported('16', 'a type-only export-star re-export is reported', "export type * from 'm';", [
    wildcardReExport('export type *'),
  ]),
  reported('17', 'a namespace re-export is reported', "export * as ns from 'm';", [
    wildcardReExport('export * as'),
  ]),
  reported('18', 'a type-only namespace re-export is reported', "export type * as ns from 'm';", [
    wildcardReExport('export type * as'),
  ]),
  reported(
    '19',
    'a default import beside a namespace is reported once',
    "import d, * as ns from 'm';",
    [wildcardImport('import * as')],
  ),
  reported(
    '20',
    'two wildcard statements are reported once each',
    lines("import * as a from 'one';", "export * from 'two';"),
    [wildcardImport('import * as', 'one'), wildcardReExport('export *', 'two')],
  ),
  reported(
    '21',
    'a wildcard inside a module declaration is reported',
    lines("declare module 'x' {", "  import * as ns from 'm';", '}'),
    [wildcardImport('import * as')],
  ),
];

runRuleCases(
  'no-wildcard-module-syntax',
  noWildcardModuleSyntaxRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
