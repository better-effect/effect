import { runRuleCases } from '../harness.ts';
import type { ValidCase } from '../harness.ts';
import { lines, afterZ } from '../support/zod-mini-sources.ts';
import { noZodClassicInMiniRule } from '../../src/rules/no-zod-classic-in-mini.ts';

const allowed = (id: string, text: string, code: string): ValidCase => ({
  name: `[NZC-${id}] ${text} (valid): ${code.replaceAll('\n', ' ')}`,
  code,
});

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

runRuleCases(
  'no-zod-classic-in-mini',
  noZodClassicInMiniRule,
  { valid, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);
