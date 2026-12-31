import { describe, expect, it } from '@rstest/core';
import { noZodClassicInMiniRule } from '../../src/rules/no-zod-classic-in-mini.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';

const NAME = 'no-zod-classic-in-mini';
const lines = (...rows: readonly string[]): string => rows.join('\n');

const MIN_LENGTH = 'schema.check(z.minLength(n))';
const MIN_BOUND = 'schema.check(z.gte(n))';
const MIN_SIZE = 'schema.check(z.minSize(n))';
const MIN_UNKNOWN =
  'schema.check(z.minLength(n)) on a string and an array, schema.check(z.gte(n)) on a number, a bigint and a date, schema.check(z.minSize(n)) on a set, a map and a file';
const MAX_LENGTH = 'schema.check(z.maxLength(n))';
const MAX_BOUND = 'schema.check(z.lte(n))';
const MAX_SIZE = 'schema.check(z.maxSize(n))';
const MAX_UNKNOWN =
  'schema.check(z.maxLength(n)) on a string and an array, schema.check(z.lte(n)) on a number, a bigint and a date, schema.check(z.maxSize(n)) on a set, a map and a file';
const OPTIONAL = 'z.optional(schema)';
const NULLABLE = 'z.nullable(schema)';
const DEFAULT = 'z._default(schema, value)';
const REFINE = 'schema.check(z.refine(predicate))';
const TRANSFORM = 'z.pipe(schema, z.transform(fn))';

const allowed = (id: string, text: string, code: string): ValidCase => ({
  name: `[NZC-${id}] ${text} (valid): ${code.replaceAll('\n', ' ')}`,
  code,
});

const reported = (
  id: string,
  text: string,
  code: string,
  errors: InvalidCase['errors'],
): InvalidCase => ({
  name: `[NZC-${id}] ${text} (invalid): ${code.replaceAll('\n', ' ')}`,
  code,
  errors,
});

const afterZ = (...rows: readonly string[]): string =>
  lines("import { z } from 'zod/mini';", ...rows);

const beside = (source: string) => report('classicImportBesideMini', { source });
const method = (name: string, form: string) =>
  report('classicMethodOnMini', { method: name, form });

const valid: readonly ValidCase[] = [
  allowed('01', 'only a mini import is silent', "import { z } from 'zod/mini';"),
  allowed('02', 'only a classic import is silent', "import { z } from 'zod';"),
  allowed(
    '03',
    'the mini optional function is not a classic method',
    lines("import { z } from 'zod/mini';", 'export const name = z.optional(z.string());'),
  ),
  allowed(
    '04',
    'a mini check call is not a classic method',
    lines("import { z } from 'zod/mini';", 'export const name = z.string().check(z.minLength(1));'),
  ),
  allowed('05', 'Math.max is not a mini schema', 'export const n = Math.max(1, 2);'),
  allowed(
    '06',
    'a classic-only file may call min',
    lines("import { z } from 'zod';", 'export const name = z.string().min(1);'),
  ),
  allowed(
    '07',
    'a local name that shadows z is not a mini schema',
    lines(
      "import { z } from 'zod/mini';",
      'function f(): number {',
      '  const z = { string: () => ({ min: (_n: number) => 1 }) };',
      '  return z.string().min(1);',
      '}',
    ),
  ),
  allowed(
    '08',
    'a method after safeParse is not a schema continuation',
    lines(
      "import { z } from 'zod/mini';",
      "const x = '';",
      'export const name = z.string().safeParse(x).default();',
    ),
  ),
  allowed(
    '09',
    'a method after parse is not a schema continuation',
    lines(
      "import { z } from 'zod/mini';",
      'const x: readonly string[] = [];',
      'export const name = z.parse(z.array(z.string()), x).transform((row) => row);',
    ),
  ),
  allowed(
    '10',
    'a data call through an alias is not a schema continuation',
    lines(
      "import { array, parse as read, string } from 'zod/mini';",
      'const x: readonly string[] = [];',
      'export const name = read(array(string()), x).transform((row) => row);',
    ),
  ),
  allowed(
    '11',
    'registry metadata default is not a schema method',
    lines(
      "import { z } from 'zod/mini';",
      'const schema = z.string();',
      "export const name = z.registry().add(schema, { default: () => 'valid' }).get(schema).default();",
    ),
  ),
  allowed(
    '12',
    'a named registry import is not a schema',
    lines(
      "import { registry, string } from 'zod/mini';",
      'const schema = string();',
      "export const name = registry().add(schema, { default: () => 'valid' }).get(schema).default();",
    ),
  ),
  allowed(
    '13',
    'config.min is not a schema method',
    lines("import { z } from 'zod/mini';", 'export const name = z.config().min(1);'),
  ),
  allowed(
    '14',
    'an import type classic declaration is not a value import',
    lines("import type { z } from 'zod';", "import { z as mini } from 'zod/mini';"),
  ),
  allowed(
    '15',
    'all-type specifiers on classic do not count',
    lines("import { type z } from 'zod';", "import { z as mini } from 'zod/mini';"),
  ),
  allowed(
    '16',
    'a type-only specifier in a mixed mini import is not a schema',
    lines(
      "import { z, type string as text } from 'zod/mini';",
      'export const name = text().min(1);',
    ),
  ),
  allowed(
    '17',
    'an import type mini constructor is not a schema',
    lines("import type { string as text } from 'zod/mini';", 'export const name = text().min(1);'),
  ),
  allowed(
    '47',
    'a type-only mini namespace beside a classic value import is silent',
    lines("import type { z } from 'zod/mini';", "import { string } from 'zod';"),
  ),
  allowed(
    '48',
    'a type-only mini specifier beside a classic value import is silent',
    lines("import { type z } from 'zod/mini';", "import { string } from 'zod';"),
  ),
  allowed(
    '49',
    'a parameter that shadows z is not a mini schema',
    afterZ(
      'export const f = (z: { string: () => { min: (n: number) => number } }): number => z.string().min(1);',
    ),
  ),
  allowed(
    '50',
    'a var of a nested block shadows z in the whole function',
    afterZ(
      'function f(make: () => Local): number { { var z = make(); } return z.string().min(1); }',
    ),
  ),
  allowed(
    '51',
    'a call inside a string or a comment is not a call',
    afterZ("export const text = 'z.string().min(1)'; // z.string().min(1)"),
  ),
  allowed(
    '52',
    'a schema kept in a variable is not followed',
    afterZ('const schema = z.string(); export const name = schema.min(1);'),
  ),
  allowed(
    '61',
    'a z from another module is not a mini binding',
    lines(
      "import { string } from 'zod/mini';",
      "import { z } from './local.ts';",
      'export const name = z.string().min(1);',
    ),
  ),
  allowed(
    '62',
    'a constructor taken out by destructuring is not followed',
    afterZ('const { string } = z;', 'export const name = string().min(1);'),
  ),
  allowed(
    '63',
    'a type query of a schema is not a call',
    afterZ('const schema = z.string();', 'export type A = z.infer<typeof schema>;'),
  ),
  allowed('64', 'a classic re-export is out of scope', afterZ("export { string } from 'zod';")),
  allowed(
    '65',
    'a classic dynamic import is out of scope',
    afterZ("export const a = import('zod');"),
  ),
  allowed(
    '66',
    'a method that is passed as a value is not a call',
    afterZ('export const a = z.string().min;'),
  ),
  allowed(
    '67',
    'an enum that shadows z is not a mini schema',
    afterZ('export function f(): unknown { enum z { string } return z.string().min(1); }'),
  ),
  allowed(
    '68',
    'a constructor read by a string key is not a schema',
    afterZ("export const name = z['string']().min(1);"),
  ),
  allowed(
    '69',
    'a method read by a variable key is silent',
    afterZ("const key = 'min';", 'export const name = z.string()[key](1);'),
  ),
  allowed(
    '70',
    'a nested z member of a mini namespace is not a constructor',
    lines("import * as zod from 'zod/mini';", 'export const name = zod.z.string().min(1);'),
  ),
  allowed(
    '71',
    'the forms that the messages name are silent',
    afterZ(
      'export const a = z.optional(z.string().check(z.minLength(1)));',
      'export const b = z.pipe(z.string(), z.transform((text) => text));',
    ),
  ),
];

const invalid: readonly InvalidCase[] = [
  reported(
    '18',
    'a classic zod import next to zod/mini is reported',
    lines("import { z } from 'zod/mini';", "import { string } from 'zod';"),
    [beside('zod')],
  ),
  reported(
    '19',
    'a classic zod/v4 import next to zod/v4/mini is reported',
    lines("import { z } from 'zod/v4/mini';", "import { string } from 'zod/v4';"),
    [beside('zod/v4')],
  ),
  reported(
    '20',
    'a classic zod/v3 import next to zod/v4-mini is reported',
    lines("import { z } from 'zod/v4-mini';", "import { string } from 'zod/v3';"),
    [beside('zod/v3')],
  ),
  reported(
    '21',
    'a side-effect classic import next to mini is reported',
    lines("import { z } from 'zod/mini';", "import 'zod';"),
    [beside('zod')],
  ),
  reported(
    '22',
    'each classic import next to mini is reported once',
    lines("import { z } from 'zod/mini';", "import 'zod';", "import { string } from 'zod/v4';"),
    [
      reportAt('classicImportBesideMini', 2, 1, { source: 'zod' }),
      reportAt('classicImportBesideMini', 3, 1, { source: 'zod/v4' }),
    ],
  ),
  reported(
    '23',
    'min on a mini string names minLength',
    lines("import { z } from 'zod/mini';", 'export const name = z.string().min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '24',
    'min on a mini array names minLength',
    lines("import { z } from 'zod/mini';", 'export const name = z.array(z.string()).min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '25',
    'min on a mini number names gte',
    lines("import { z } from 'zod/mini';", 'export const name = z.number().min(1);'),
    [method('min', MIN_BOUND)],
  ),
  reported(
    '26',
    'min on a mini date names gte',
    lines("import { z } from 'zod/mini';", 'export const name = z.date().min(new Date());'),
    [method('min', MIN_BOUND)],
  ),
  reported(
    '27',
    'min on a mini set names minSize',
    lines("import { z } from 'zod/mini';", 'export const name = z.set(z.string()).min(1);'),
    [method('min', MIN_SIZE)],
  ),
  reported(
    '28',
    'min on a mini map names minSize',
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.map(z.string(), z.number()).min(1);',
    ),
    [method('min', MIN_SIZE)],
  ),
  reported(
    '29',
    'min on a mini file names minSize',
    lines("import { z } from 'zod/mini';", 'export const name = z.file().min(1);'),
    [method('min', MIN_SIZE)],
  ),
  reported(
    '30',
    'max on a mini string names maxLength',
    lines("import { z } from 'zod/mini';", 'export const name = z.string().max(1);'),
    [method('max', MAX_LENGTH)],
  ),
  reported(
    '31',
    'max on a mini number names lte',
    lines("import { z } from 'zod/mini';", 'export const name = z.number().max(5);'),
    [method('max', MAX_BOUND)],
  ),
  reported(
    '32',
    'max on a mini set names maxSize',
    lines("import { z } from 'zod/mini';", 'export const name = z.set(z.string()).max(1);'),
    [method('max', MAX_SIZE)],
  ),
  reported(
    '33',
    'optional on a mini schema names the function form',
    lines("import { z } from 'zod/mini';", 'export const name = z.string().optional();'),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '34',
    'nullable after check names the function form',
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.string().check(z.minLength(1)).nullable();',
    ),
    [method('nullable', NULLABLE)],
  ),
  reported(
    '35',
    'default on a mini schema names _default',
    lines("import { z } from 'zod/mini';", "export const name = z.string().default('');"),
    [method('default', DEFAULT)],
  ),
  reported(
    '36',
    'refine on a mini schema names check refine',
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.string().refine((value) => value.length > 0);',
    ),
    [method('refine', REFINE)],
  ),
  reported(
    '37',
    'transform on a mini schema names pipe transform',
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.string().transform((value) => value);',
    ),
    [method('transform', TRANSFORM)],
  ),
  reported(
    '38',
    'max on coerce.number names lte',
    lines("import { z } from 'zod/mini';", 'export const name = z.coerce.number().max(5);'),
    [method('max', MAX_BOUND)],
  ),
  reported(
    '39',
    'a named mini constructor optional is reported',
    lines("import { string } from 'zod/mini';", 'export const name = string().optional();'),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '40',
    'an aliased mini z still reports min',
    lines("import { z as mini } from 'zod/mini';", 'export const name = mini.string().min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '41',
    'optional then default reports twice',
    lines(
      "import { z } from 'zod/mini';",
      "export const name = z.string().optional().default('');",
    ),
    [method('optional', OPTIONAL), method('default', DEFAULT)],
  ),
  reported(
    '42',
    'min after z.optional names every kind',
    lines("import { z } from 'zod/mini';", 'export const name = z.optional(z.string()).min(1);'),
    [method('min', MIN_UNKNOWN)],
  ),
  reported(
    '43',
    'min after .optional names every kind',
    lines("import { z } from 'zod/mini';", 'export const name = z.string().optional().min(1);'),
    [method('optional', OPTIONAL), method('min', MIN_UNKNOWN)],
  ),
  reported(
    '44',
    'a mixed mini import still reports min on the value binding',
    lines(
      "import { z, type string as text } from 'zod/mini';",
      'export const name = z.string().min(1);',
    ),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '45',
    'an aliased mini constructor still reports min',
    lines("import { string as text } from 'zod/mini';", 'export const name = text().min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '53',
    'a non-null assertion on the schema still reports min',
    afterZ('export const name = z.string()!.min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '54',
    'satisfies on the schema still reports min',
    afterZ('export const name = (z.string() satisfies Named).min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '55',
    'a type assertion on the schema still reports min',
    afterZ('export const name = (z.string() as Named).min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '56',
    'parentheses around the schema still report min',
    afterZ('export const name = (z.string()).min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '57',
    'an optional chain still reports min',
    afterZ('export const name = (z.string()?.check())?.min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '58',
    'a method read by a string key is reported',
    afterZ("export const name = z.string()['min'](1);"),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '59',
    'nested calls are each reported once',
    afterZ('export const name = z.object({ id: z.string().min(1) }).optional();'),
    [method('min', MIN_LENGTH), method('optional', OPTIONAL)],
  ),
  reported(
    '60',
    'a default mini import still reports min',
    lines("import zod from 'zod/mini';", 'export const name = zod.string().min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '72',
    'a namespace mini import still reports min',
    lines("import * as z from 'zod/mini';", 'export const name = z.string().min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '73',
    'a namespace classic import next to mini is reported',
    afterZ("import * as classic from 'zod';"),
    [beside('zod')],
  ),
  reported(
    '74',
    'a comment between the two calls changes nothing',
    afterZ('export const name = z.string()/* note */.min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '75',
    'a chain converted in part still reports the rest',
    afterZ('export const name = z.string().check(z.maxLength(9)).min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '76',
    'min on a mini bigint names gte',
    afterZ('export const name = z.bigint().min(1n);'),
    [method('min', MIN_BOUND)],
  ),
  reported(
    '77',
    'max on a mini bigint names lte',
    afterZ('export const name = z.bigint().max(5n);'),
    [method('max', MAX_BOUND)],
  ),
  reported(
    '78',
    'max on a mini array names maxLength',
    afterZ('export const name = z.array(z.string()).max(1);'),
    [method('max', MAX_LENGTH)],
  ),
  reported(
    '79',
    'max on a mini date names lte',
    afterZ('export const name = z.date().max(new Date());'),
    [method('max', MAX_BOUND)],
  ),
  reported(
    '80',
    'max on a mini map names maxSize',
    afterZ('export const name = z.map(z.string(), z.number()).max(1);'),
    [method('max', MAX_SIZE)],
  ),
  reported(
    '81',
    'max on a mini file names maxSize',
    afterZ('export const name = z.file().max(1);'),
    [method('max', MAX_SIZE)],
  ),
  reported(
    '82',
    'max after z.optional names every kind',
    afterZ('export const name = z.optional(z.string()).max(1);'),
    [method('max', MAX_UNKNOWN)],
  ),
  reported(
    '83',
    'max after .optional names every kind',
    afterZ('export const name = z.string().optional().max(1);'),
    [method('optional', OPTIONAL), method('max', MAX_UNKNOWN)],
  ),
];

runRuleCases(
  'no-zod-classic-in-mini',
  noZodClassicInMiniRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-zod-classic-in-mini options', () => {
  it('[NZC-46] [regression] any option is rejected', () => {
    expect(acceptsOptions(NAME, noZodClassicInMiniRule, [{ validator: 'zod/mini' }])).toBe(false);
  });
});
