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

const oneLine = (code: string): string => code.replaceAll('\r\n', ' ').replaceAll('\n', ' ');

const allowed = (id: string, text: string, code: string): ValidCase => ({
  name: `[NZC-${id}] ${text} (valid): ${oneLine(code)}`,
  code,
});

const reported = (
  id: string,
  text: string,
  code: string,
  errors: InvalidCase['errors'],
  output: string | null = null,
  followUp = false,
): InvalidCase => ({
  name: `[NZC-${id}]${output === null ? ' [regression]' : ''} ${text} (invalid): ${oneLine(code)}`,
  code,
  errors,
  output,
  ...(followUp ? { followUp } : {}),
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
  allowed(
    '137',
    '[regression] a namespace named z is not the mini import',
    afterZ(
      'namespace N { export namespace z { export function string() { return local; } } export const a = z.string().optional(); }',
    ),
  ),
  allowed(
    '138',
    '[regression] a type, an interface and a class have no method call',
    afterZ(
      'type A = typeof z.optional; interface B extends Base {} class C extends Parent implements B {} export type T = A | B;',
    ),
  ),
  allowed(
    '139',
    '[regression] a method that is stored, exported, assigned or constructed is silent',
    afterZ(
      'const a = z.string().optional; use(a); export { a }; z.string().optional = other; new z.string().optional();',
    ),
  ),
  allowed(
    '140',
    '[regression] a string and a comment are not calls',
    afterZ("const s = 'z.string().optional()'; // z.string().optional()"),
  ),
  allowed('141', '[regression] an empty file is silent', ''),
  allowed(
    '142',
    '[regression] a plain value and a dynamic key are silent',
    afterZ('const value = {}; value.optional(); z.string()[missing]();'),
  ),
  allowed(
    '143',
    '[regression] a shadowed parameter and an already mini call are silent',
    afterZ('function f(z: Local) { return z.string().optional(); }', 'z.optional(z.string());'),
  ),
  allowed(
    '144',
    '[regression] an import from another module is silent',
    lines("import { z as local } from './other.ts';", 'local.string().optional();'),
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
    lines("import { z } from 'zod/mini';", 'export const name = z.string().check(z.minLength(1));'),
  ),
  reported(
    '24',
    'min on a mini array names minLength',
    lines("import { z } from 'zod/mini';", 'export const name = z.array(z.string()).min(1);'),
    [method('min', MIN_LENGTH)],
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.array(z.string()).check(z.minLength(1));',
    ),
  ),
  reported(
    '25',
    'min on a mini number names gte',
    lines("import { z } from 'zod/mini';", 'export const name = z.number().min(1);'),
    [method('min', MIN_BOUND)],
    lines("import { z } from 'zod/mini';", 'export const name = z.number().check(z.gte(1));'),
  ),
  reported(
    '26',
    'min on a mini date names gte',
    lines("import { z } from 'zod/mini';", 'export const name = z.date().min(new Date());'),
    [method('min', MIN_BOUND)],
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.date().check(z.gte(new Date()));',
    ),
  ),
  reported(
    '27',
    'min on a mini set names minSize',
    lines("import { z } from 'zod/mini';", 'export const name = z.set(z.string()).min(1);'),
    [method('min', MIN_SIZE)],
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.set(z.string()).check(z.minSize(1));',
    ),
  ),
  reported(
    '28',
    'min on a mini map names minSize',
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.map(z.string(), z.number()).min(1);',
    ),
    [method('min', MIN_SIZE)],
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.map(z.string(), z.number()).check(z.minSize(1));',
    ),
  ),
  reported(
    '29',
    'min on a mini file names minSize',
    lines("import { z } from 'zod/mini';", 'export const name = z.file().min(1);'),
    [method('min', MIN_SIZE)],
    lines("import { z } from 'zod/mini';", 'export const name = z.file().check(z.minSize(1));'),
  ),
  reported(
    '30',
    'max on a mini string names maxLength',
    lines("import { z } from 'zod/mini';", 'export const name = z.string().max(1);'),
    [method('max', MAX_LENGTH)],
    lines("import { z } from 'zod/mini';", 'export const name = z.string().check(z.maxLength(1));'),
  ),
  reported(
    '31',
    'max on a mini number names lte',
    lines("import { z } from 'zod/mini';", 'export const name = z.number().max(5);'),
    [method('max', MAX_BOUND)],
    lines("import { z } from 'zod/mini';", 'export const name = z.number().check(z.lte(5));'),
  ),
  reported(
    '32',
    'max on a mini set names maxSize',
    lines("import { z } from 'zod/mini';", 'export const name = z.set(z.string()).max(1);'),
    [method('max', MAX_SIZE)],
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.set(z.string()).check(z.maxSize(1));',
    ),
  ),
  reported(
    '33',
    'optional on a mini schema names the function form',
    lines("import { z } from 'zod/mini';", 'export const name = z.string().optional();'),
    [method('optional', OPTIONAL)],
    lines("import { z } from 'zod/mini';", 'export const name = z.optional(z.string());'),
  ),
  reported(
    '34',
    'nullable after check names the function form',
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.string().check(z.minLength(1)).nullable();',
    ),
    [method('nullable', NULLABLE)],
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.nullable(z.string().check(z.minLength(1)));',
    ),
  ),
  reported(
    '35',
    'default on a mini schema names _default',
    lines("import { z } from 'zod/mini';", "export const name = z.string().default('');"),
    [method('default', DEFAULT)],
    lines("import { z } from 'zod/mini';", "export const name = z._default(z.string(), '');"),
  ),
  reported(
    '36',
    'refine on a mini schema names check refine',
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.string().refine((value) => value.length > 0);',
    ),
    [method('refine', REFINE)],
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.string().check(z.refine((value) => value.length > 0));',
    ),
  ),
  reported(
    '37',
    'transform on a mini schema names pipe transform',
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.string().transform((value) => value);',
    ),
    [method('transform', TRANSFORM)],
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.pipe(z.string(), z.transform((value) => value));',
    ),
  ),
  reported(
    '38',
    'max on coerce.number names lte',
    lines("import { z } from 'zod/mini';", 'export const name = z.coerce.number().max(5);'),
    [method('max', MAX_BOUND)],
    lines(
      "import { z } from 'zod/mini';",
      'export const name = z.coerce.number().check(z.lte(5));',
    ),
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
    lines(
      "import { z as mini } from 'zod/mini';",
      'export const name = mini.string().check(mini.minLength(1));',
    ),
  ),
  reported(
    '41',
    'optional then default reports twice',
    lines(
      "import { z } from 'zod/mini';",
      "export const name = z.string().optional().default('');",
    ),
    [method('optional', OPTIONAL), method('default', DEFAULT)],
    lines(
      "import { z } from 'zod/mini';",
      "export const name = z.optional(z.string()).default('');",
    ),
    true,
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
    lines("import { z } from 'zod/mini';", 'export const name = z.optional(z.string()).min(1);'),
    true,
  ),
  reported(
    '44',
    'a mixed mini import still reports min on the value binding',
    lines(
      "import { z, type string as text } from 'zod/mini';",
      'export const name = z.string().min(1);',
    ),
    [method('min', MIN_LENGTH)],
    lines(
      "import { z, type string as text } from 'zod/mini';",
      'export const name = z.string().check(z.minLength(1));',
    ),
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
    afterZ('export const name = z.string()!.check(z.minLength(1));'),
  ),
  reported(
    '54',
    'satisfies on the schema still reports min',
    afterZ('export const name = (z.string() satisfies Named).min(1);'),
    [method('min', MIN_LENGTH)],
    afterZ('export const name = (z.string() satisfies Named).check(z.minLength(1));'),
  ),
  reported(
    '55',
    'a type assertion on the schema still reports min',
    afterZ('export const name = (z.string() as Named).min(1);'),
    [method('min', MIN_LENGTH)],
    afterZ('export const name = (z.string() as Named).check(z.minLength(1));'),
  ),
  reported(
    '56',
    'parentheses around the schema still report min',
    afterZ('export const name = (z.string()).min(1);'),
    [method('min', MIN_LENGTH)],
    afterZ('export const name = (z.string()).check(z.minLength(1));'),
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
    afterZ('export const name = z.object({ id: z.string().check(z.minLength(1)) }).optional();'),
    true,
  ),
  reported(
    '60',
    'a default mini import still reports min',
    lines("import zod from 'zod/mini';", 'export const name = zod.string().min(1);'),
    [method('min', MIN_LENGTH)],
    lines(
      "import zod from 'zod/mini';",
      'export const name = zod.string().check(zod.minLength(1));',
    ),
  ),
  reported(
    '72',
    'a namespace mini import still reports min',
    lines("import * as z from 'zod/mini';", 'export const name = z.string().min(1);'),
    [method('min', MIN_LENGTH)],
    lines(
      "import * as z from 'zod/mini';",
      'export const name = z.string().check(z.minLength(1));',
    ),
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
    afterZ('export const name = z.string()/* note */.check(z.minLength(1));'),
  ),
  reported(
    '75',
    'a chain converted in part still reports the rest',
    afterZ('export const name = z.string().check(z.maxLength(9)).min(1);'),
    [method('min', MIN_LENGTH)],
    afterZ('export const name = z.string().check(z.maxLength(9)).check(z.minLength(1));'),
  ),
  reported(
    '76',
    'min on a mini bigint names gte',
    afterZ('export const name = z.bigint().min(1n);'),
    [method('min', MIN_BOUND)],
    afterZ('export const name = z.bigint().check(z.gte(1n));'),
  ),
  reported(
    '77',
    'max on a mini bigint names lte',
    afterZ('export const name = z.bigint().max(5n);'),
    [method('max', MAX_BOUND)],
    afterZ('export const name = z.bigint().check(z.lte(5n));'),
  ),
  reported(
    '78',
    'max on a mini array names maxLength',
    afterZ('export const name = z.array(z.string()).max(1);'),
    [method('max', MAX_LENGTH)],
    afterZ('export const name = z.array(z.string()).check(z.maxLength(1));'),
  ),
  reported(
    '79',
    'max on a mini date names lte',
    afterZ('export const name = z.date().max(new Date());'),
    [method('max', MAX_BOUND)],
    afterZ('export const name = z.date().check(z.lte(new Date()));'),
  ),
  reported(
    '80',
    'max on a mini map names maxSize',
    afterZ('export const name = z.map(z.string(), z.number()).max(1);'),
    [method('max', MAX_SIZE)],
    afterZ('export const name = z.map(z.string(), z.number()).check(z.maxSize(1));'),
  ),
  reported(
    '81',
    'max on a mini file names maxSize',
    afterZ('export const name = z.file().max(1);'),
    [method('max', MAX_SIZE)],
    afterZ('export const name = z.file().check(z.maxSize(1));'),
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
    afterZ('export const name = z.optional(z.string()).max(1);'),
    true,
  ),
  reported(
    '84',
    'default after the optional function is rewritten',
    afterZ("z.optional(z.string()).default('');"),
    [method('default', DEFAULT)],
    afterZ("z._default(z.optional(z.string()), '');"),
  ),
  reported(
    '85',
    'optional around an object is rewritten when the inner check is already mini',
    afterZ('z.object({ id: z.string().check(z.minLength(1)) }).optional();'),
    [method('optional', OPTIONAL)],
    afterZ('z.optional(z.object({ id: z.string().check(z.minLength(1)) }));'),
  ),
  reported(
    '86',
    'an aliased optional rewrites the call with that alias',
    lines("import { string as text, optional as maybe } from 'zod/mini';", 'text().optional();'),
    [method('optional', OPTIONAL)],
    lines("import { string as text, optional as maybe } from 'zod/mini';", 'maybe(text());'),
  ),
  reported(
    '87',
    'a type-only optional alias is not a helper',
    lines(
      "import { string as text, type optional as maybe } from 'zod/mini';",
      'text().optional();',
    ),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '88',
    'an optional import from another module is not a helper',
    lines(
      "import { string as text } from 'zod/mini';",
      "import { optional } from './other.ts';",
      'text().optional();',
    ),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '89',
    'a parameter named maybe hides the helper',
    lines(
      "import { string as text, optional as maybe } from 'zod/mini';",
      'function f(maybe: Helper) { return text().optional(); }',
    ),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '90',
    'a const named maybe hides the helper',
    lines(
      "import { string as text, optional as maybe } from 'zod/mini';",
      'function f() { const maybe = other; return text().optional(); }',
    ),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '91',
    'a nested var named maybe hides the helper in the whole function',
    lines(
      "import { string as text, optional as maybe } from 'zod/mini';",
      'function f() { { var maybe = other; } return text().optional(); }',
    ),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '92',
    'an enum named maybe hides the helper',
    lines(
      "import { string as text, optional as maybe } from 'zod/mini';",
      'function f() { enum maybe { A } return text().optional(); }',
    ),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '93',
    'a namespace named maybe hides the helper',
    lines(
      "import { string as text, optional as maybe } from 'zod/mini';",
      'namespace N { export namespace maybe { export const a = 1; } export const x = text().optional(); }',
    ),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '94',
    'a zod v4 mini namespace rewrites transform with pipe',
    lines("import { z as mini } from 'zod/v4/mini';", 'mini.string().transform(fn);'),
    [method('transform', TRANSFORM)],
    lines(
      "import { z as mini } from 'zod/v4/mini';",
      'mini.pipe(mini.string(), mini.transform(fn));',
    ),
  ),
  reported(
    '95',
    'transform without pipe stays a report',
    lines("import { string, transform } from 'zod/mini';", 'string().transform(fn);'),
    [method('transform', TRANSFORM)],
  ),
  reported(
    '96',
    'aliased pipe and transform rewrite the call',
    lines(
      "import { string, transform as map, pipe as compose } from 'zod/mini';",
      'string().transform(fn);',
    ),
    [method('transform', TRANSFORM)],
    lines(
      "import { string, transform as map, pipe as compose } from 'zod/mini';",
      'compose(string(), map(fn));',
    ),
  ),
  reported(
    '97',
    'a parameter named compose hides pipe',
    lines(
      "import { string, transform as map, pipe as compose } from 'zod/mini';",
      'function f(compose: Helper) { return string().transform(fn); }',
    ),
    [method('transform', TRANSFORM)],
  ),
  reported(
    '98',
    'a local z does not hide a mini alias',
    lines(
      "import { z as mini } from 'zod/v4-mini';",
      'function f(z: Local) { return mini.string().nullable(); }',
    ),
    [method('nullable', NULLABLE)],
    lines(
      "import { z as mini } from 'zod/v4-mini';",
      'function f(z: Local) { return mini.nullable(mini.string()); }',
    ),
  ),
  reported(
    '99',
    'a type-only z is not a nullable helper',
    lines("import { string, type z } from 'zod/mini';", 'string().nullable();'),
    [method('nullable', NULLABLE)],
  ),
  reported(
    '100',
    'two sibling calls in one argument are both rewritten',
    afterZ('save({ list: [z.string().optional(), z.number().nullable()] });'),
    [method('optional', OPTIONAL), method('nullable', NULLABLE)],
    afterZ('save({ list: [z.optional(z.string()), z.nullable(z.number())] });'),
  ),
  reported(
    '101',
    'a line comment before the dot stays inside optional across CRLF',
    lines("import { z } from 'zod/mini';", 'z.string() // keep\r\n.optional();'),
    [method('optional', OPTIONAL)],
    lines("import { z } from 'zod/mini';", 'z.optional(z.string() // keep\r\n);'),
  ),
  reported(
    '102',
    'comments around optional stay outside the rewrite',
    afterZ('/* before */ z.string().optional(); // after'),
    [method('optional', OPTIONAL)],
    afterZ('/* before */ z.optional(z.string()); // after'),
  ),
  reported(
    '103',
    'a comment and a quoted apostrophe stay in default',
    lines(
      "import { z } from 'zod/mini';",
      "z.string()/**/.default(/* before */ 'a\\'b' /* after */);",
    ),
    [method('default', DEFAULT)],
    lines(
      "import { z } from 'zod/mini';",
      "z._default(z.string()/**/, /* before */ 'a\\'b' /* after */);",
    ),
  ),
  reported(
    '104',
    'grouped receiver and arguments stay grouped in default',
    afterZ('(z.string()).default((a(), b()));'),
    [method('default', DEFAULT)],
    afterZ('z._default((z.string()), (a(), b()));'),
  ),
  reported(
    '105',
    'an optional call of the method is not rewritten',
    afterZ('z.string().optional?.();'),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '106',
    'optional access on the receiver is not rewritten',
    afterZ('z.string()?.optional();'),
    [method('optional', OPTIONAL)],
  ),
  reported('107', 'a computed method name is not rewritten', afterZ("z.string()['optional']();"), [
    method('optional', OPTIONAL),
  ]),
  reported('108', 'a spread argument is not rewritten', afterZ('z.string().transform(...args);'), [
    method('transform', TRANSFORM),
  ]),
  reported('109', 'default with no argument is not rewritten', afterZ('z.string().default();'), [
    method('default', DEFAULT),
  ]),
  reported('110', 'optional with an argument is not rewritten', afterZ('z.string().optional(1);'), [
    method('optional', OPTIONAL),
  ]),
  reported(
    '111',
    'refine with two arguments is not rewritten',
    afterZ('z.string().refine(check, message);'),
    [method('refine', REFINE)],
  ),
  reported(
    '112',
    'a method type argument is not rewritten',
    afterZ('z.string().transform<T>(fn);'),
    [method('transform', TRANSFORM)],
  ),
  reported(
    '113',
    'a comment after the dot blocks the edit',
    afterZ('z.string()./* keep */optional();'),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '114',
    'a comment before the call parentheses blocks the edit',
    afterZ('z.string().optional/* keep */();'),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '115',
    'a cast of the method is not rewritten',
    afterZ('(z.string().optional as Fn)();'),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '116',
    'a fixable call beside an unknown bound is only partly rewritten',
    afterZ('[z.string().optional(), z.optional(z.number()).max(2)];'),
    [method('optional', OPTIONAL), method('max', MAX_UNKNOWN)],
    afterZ('[z.optional(z.string()), z.optional(z.number()).max(2)];'),
    true,
  ),
  reported(
    '117',
    'the unknown bound left beside a fixed sibling is not rewritten',
    afterZ('[z.optional(z.string()), z.optional(z.number()).max(2)];'),
    [method('max', MAX_UNKNOWN)],
  ),
  reported(
    '118',
    'a trailing comma and a non-null argument stay in transform',
    afterZ('z.string().transform((fn as Fn)!,);'),
    [method('transform', TRANSFORM)],
    afterZ('z.pipe(z.string(), z.transform((fn as Fn)!,));'),
  ),
  reported(
    '119',
    'optional access inside a default argument is kept',
    afterZ('z.array(z.string()).default(config?.list ?? []);'),
    [method('default', DEFAULT)],
    afterZ('z._default(z.array(z.string()), config?.list ?? []);'),
  ),
  reported(
    '120',
    'a nested coerce import rewrites optional with the alias',
    lines("import { coerce, optional as maybe } from 'zod/mini';", 'coerce.number().optional();'),
    [method('optional', OPTIONAL)],
    lines("import { coerce, optional as maybe } from 'zod/mini';", 'maybe(coerce.number());'),
  ),
  reported(
    '121',
    'a parameter named z hides the helper for a named constructor',
    lines(
      "import { z, string } from 'zod/mini';",
      'function f(z: Local) { return string().optional(); }',
    ),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '122',
    'a visible z rewrites a named constructor call',
    lines("import { z, string } from 'zod/mini';", 'string().optional();'),
    [method('optional', OPTIONAL)],
    lines("import { z, string } from 'zod/mini';", 'z.optional(string());'),
  ),
  reported(
    '123',
    'a following parenthesized line keeps its own line',
    afterZ('const a = z.string().optional()', '(fn)()'),
    [method('optional', OPTIONAL)],
    afterZ('const a = z.optional(z.string())', '(fn)()'),
  ),
  reported(
    '124',
    'a following index keeps its own line',
    afterZ('const a = z.string().optional()', '[key]'),
    [method('optional', OPTIONAL)],
    afterZ('const a = z.optional(z.string())', '[key]'),
  ),
  reported(
    '125',
    'a following template keeps its own line',
    afterZ('const a = z.string().optional()', '`tag`'),
    [method('optional', OPTIONAL)],
    afterZ('const a = z.optional(z.string())', '`tag`'),
  ),
  reported(
    '126',
    'typeof and void calls are rewritten',
    afterZ('[typeof z.string().optional(), void z.string().nullable()];'),
    [method('optional', OPTIONAL), method('nullable', NULLABLE)],
    afterZ('[typeof z.optional(z.string()), void z.nullable(z.string())];'),
  ),
  reported(
    '127',
    'a non-null satisfies receiver stays inside optional',
    afterZ('(z.string()! satisfies Schema).optional();'),
    [method('optional', OPTIONAL)],
    afterZ('z.optional((z.string()! satisfies Schema));'),
  ),
  reported(
    '128',
    'optional access inside the receiver blocks the edit',
    afterZ('(z.string()?.check()).optional();'),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '129',
    'a separate type-only z import is not a helper',
    lines(
      "import { string } from 'zod/mini';",
      "import type { z } from 'zod/mini';",
      'string().optional();',
    ),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '130',
    'a comment inside optional moves with the receiver',
    afterZ('z.string().optional(/* tag */);'),
    [method('optional', OPTIONAL)],
    afterZ('z.optional(z.string()/* tag */);'),
  ),
  reported(
    '131',
    'a shadowed call stays and the outer call is rewritten',
    lines(
      "import { z, string } from 'zod/mini';",
      'function f(z: Local) { return string().optional(); }',
      'string().optional();',
    ),
    [method('optional', OPTIONAL), method('optional', OPTIONAL)],
    lines(
      "import { z, string } from 'zod/mini';",
      'function f(z: Local) { return string().optional(); }',
      'z.optional(string());',
    ),
    true,
  ),
  reported(
    '132',
    'a type-only transform is not a helper',
    lines("import { string, pipe, type transform } from 'zod/mini';", 'string().transform(fn);'),
    [method('transform', TRANSFORM)],
  ),
  reported(
    '133',
    'nullable wraps an unknown bound without rewriting it',
    afterZ('z.optional(z.string()).min(1).nullable();'),
    [method('min', MIN_UNKNOWN), method('nullable', NULLABLE)],
    afterZ('z.nullable(z.optional(z.string()).min(1));'),
    true,
  ),
  reported(
    '134',
    'satisfies inside refine stays in the check',
    afterZ('z.string().refine((p satisfies Predicate));'),
    [method('refine', REFINE)],
    afterZ('z.string().check(z.refine((p satisfies Predicate)));'),
  ),
  reported('135', 'min with no argument is not rewritten', afterZ('z.number().min();'), [
    method('min', MIN_BOUND),
  ]),
  reported(
    '136',
    'refine on a union becomes a check',
    afterZ('z.union([z.string(), z.number()]).refine(test);'),
    [method('refine', REFINE)],
    afterZ('z.union([z.string(), z.number()]).check(z.refine(test));'),
  ),
  reported(
    '145',
    'a line comment after the dot that ends with a period blocks min',
    afterZ('const a = z.string(). // keep.', '  min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '146',
    'a line comment after the dot blocks optional',
    afterZ('const a = z.string(). // keep.', '  optional();'),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '147',
    'a comment that is only a period blocks the edit',
    afterZ('const a = z.string(). //.', '  optional();'),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '148',
    'a method wrapped in parentheses is not rewritten',
    afterZ('(z.string().optional)();'),
    [method('optional', OPTIONAL)],
  ),
  reported(
    '149',
    'a comment before the dot stays and min is rewritten',
    afterZ('const a = z.string() // keep.', '  .min(1);'),
    [method('min', MIN_LENGTH)],
    afterZ('const a = z.string() // keep.', '  .check(z.minLength(1));'),
  ),
  reported(
    '150',
    'a CRLF comment after the dot blocks min',
    lines("import { z } from 'zod/mini';", 'const a = z.string(). // keep.\r\n  min(1);'),
    [method('min', MIN_LENGTH)],
  ),
  reported(
    '151',
    'a bound message is not discarded by min',
    afterZ("z.string().min(1, 'short');"),
    [method('min', MIN_LENGTH)],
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
