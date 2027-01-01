import { isRecordOrArray } from '@better-effect/kernel/guards';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { noZodClassicInMiniRule } from '../../src/rules/no-zod-classic-in-mini.ts';
import { preferZodMiniRule } from '../../src/rules/prefer-zod-mini.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';

const NAME = 'prefer-zod-mini';
const MINI = [{ validator: 'zod/mini' }] as const;
const CLASSIC = [{ validator: 'zod' }] as const;
const lines = (...rows: readonly string[]): string => rows.join('\n');

const allowed = (id: string, text: string, code: string, options?: unknown[]): ValidCase => ({
  name: `[PZM-${id}] ${text} (valid): ${code.replaceAll('\n', ' ')}`,
  code,
  ...(options === undefined ? {} : { options }),
});

const reported = (
  id: string,
  text: string,
  code: string,
  errors: InvalidCase['errors'],
): InvalidCase => ({
  name: `[PZM-${id}] ${text} (invalid): ${code.replaceAll('\n', ' ')}`,
  code,
  options: [...MINI],
  errors,
});

const classic = (source: string) => report('classicImport', { source });

const valid: readonly ValidCase[] = [
  allowed('01', 'no option leaves a classic import silent', "import { z } from 'zod';"),
  allowed('02', 'validator zod leaves a classic import silent', "import { z } from 'zod';", [
    ...CLASSIC,
  ]),
  allowed(
    '03',
    'a file with a mini import is silent',
    lines("import { z } from 'zod/mini';", "import { string } from 'zod';"),
    [...MINI],
  ),
  allowed('04', 'a mini-only file is silent', "import { z } from 'zod/mini';", [...MINI]),
  allowed('05', 'an import type classic declaration is silent', "import type { z } from 'zod';", [
    ...MINI,
  ]),
  allowed('06', 'all-type specifiers on classic are silent', "import { type z } from 'zod';", [
    ...MINI,
  ]),
  allowed(
    '07',
    'a non-zod import is silent when the project uses mini',
    "import { readFile } from 'node:fs';",
    [...MINI],
  ),
  allowed(
    '27',
    'an import inside a string or a comment is not an import',
    "export const a = \"import { z } from 'zod'\"; // import { z } from 'zod'",
    [...MINI],
  ),
  allowed('28', 'a classic re-export is out of scope', "export { z } from 'zod';", [...MINI]),
  allowed('29', 'a classic dynamic import is out of scope', "export const a = import('zod');", [
    ...MINI,
  ]),
];

const invalid: readonly InvalidCase[] = [
  reported(
    '08',
    'a classic zod import is reported when the project uses mini',
    "import { z } from 'zod';",
    [classic('zod')],
  ),
  reported(
    '09',
    'a classic zod/v4 import is reported when the project uses mini',
    "import { z } from 'zod/v4';",
    [classic('zod/v4')],
  ),
  reported(
    '10',
    'a classic zod/v3 import is reported when the project uses mini',
    "import { z } from 'zod/v3';",
    [classic('zod/v3')],
  ),
  reported(
    '11',
    'two classic imports are reported once each',
    lines("import { z } from 'zod';", "import { string } from 'zod/v4';"),
    [
      reportAt('classicImport', 1, 1, { source: 'zod' }),
      reportAt('classicImport', 2, 1, { source: 'zod/v4' }),
    ],
  ),
  reported('12', 'a side-effect classic import is reported', "import 'zod';", [classic('zod')]),
  reported(
    '13',
    'a mixed type and value classic import reports the value declaration',
    "import { z, type ZodType } from 'zod';",
    [classic('zod')],
  ),
  reported(
    '18',
    'an aliased classic import is reported',
    "import { z as classicZod } from 'zod';",
    [classic('zod')],
  ),
  reported(
    '21',
    'a type-only mini namespace does not count as a mini value import',
    lines("import type { z as mini } from 'zod/mini';", "import { z } from 'zod';"),
    [classic('zod')],
  ),
  reported(
    '22',
    'a type-only mini specifier does not count as a mini value import',
    lines("import { type z as mini } from 'zod/mini';", "import { z } from 'zod';"),
    [classic('zod')],
  ),
  reported('30', 'a namespace classic import is reported', "import * as z from 'zod';", [
    classic('zod'),
  ]),
  reported('31', 'a default classic import is reported', "import z from 'zod';", [classic('zod')]),
];

runRuleCases(
  'prefer-zod-mini',
  preferZodMiniRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

function isRuleTable(value: unknown): value is Record<string, Rule.RuleModule> {
  return isRecordOrArray(value);
}

describe('prefer-zod-mini options and overlap', () => {
  it('[PZM-14] both validator values run the rule on a classic import', () => {
    const plugin = eslintCompatPlugin({
      meta: { name: 'prefer-zod-mini-validators' },
      rules: { 'prefer-zod-mini': preferZodMiniRule },
    });
    const loaded: unknown = plugin.rules;
    const rules = isRuleTable(loaded) ? loaded : {};
    const run = (options: Record<string, unknown>) =>
      new Linter().verify(
        "import { z } from 'zod';",
        [
          {
            files: ['**/*.ts'],
            languageOptions: { parser: tseslint.parser },
            plugins: { h: { rules } },
            rules: { 'h/prefer-zod-mini': ['error', options] },
          },
        ],
        'sample.ts',
      );
    expect(run({ validator: 'zod' }).map((message) => message.ruleId)).toStrictEqual([]);
    expect(run({ validator: 'zod/mini' }).map((message) => message.ruleId)).toStrictEqual([
      'h/prefer-zod-mini',
    ]);
  });

  it('[PZM-15] both rules on a mixed file report only the classic-in-mini rule', () => {
    const plugin = eslintCompatPlugin({
      meta: { name: 'prefer-zod-mini-overlap' },
      rules: {
        'no-zod-classic-in-mini': noZodClassicInMiniRule,
        'prefer-zod-mini': preferZodMiniRule,
      },
    });
    const loaded: unknown = plugin.rules;
    const rules = isRuleTable(loaded) ? loaded : {};
    const reportsOf = (miniImport: string) =>
      new Linter()
        .verify(
          lines(miniImport, "import { string } from 'zod';"),
          [
            {
              files: ['**/*.ts'],
              languageOptions: { parser: tseslint.parser },
              plugins: { h: { rules } },
              rules: {
                'h/no-zod-classic-in-mini': 'error',
                'h/prefer-zod-mini': ['error', { validator: 'zod/mini' }],
              },
            },
          ],
          'sample.ts',
        )
        .map((message) => [message.ruleId, message.messageId, message.line]);
    const onClassic = [['h/no-zod-classic-in-mini', 'classicImportBesideMini', 2]];
    expect(reportsOf("import { z } from 'zod/mini';")).toStrictEqual(onClassic);
    expect(reportsOf("import 'zod/mini';")).toStrictEqual(onClassic);
  });

  it('[PZM-16] [regression] valibot and an unknown key are rejected', () => {
    expect(acceptsOptions(NAME, preferZodMiniRule, [{ validator: 'valibot' }])).toBe(false);
    expect(acceptsOptions(NAME, preferZodMiniRule, [{ other: true }])).toBe(false);
  });

  it('[PZM-19] [regression] a second unknown option key is rejected', () => {
    expect(acceptsOptions(NAME, preferZodMiniRule, [{ validator: 'zod/mini', extra: true }])).toBe(
      false,
    );
  });

  it('[PZM-25] [regression] an empty options object is accepted', () => {
    expect(acceptsOptions(NAME, preferZodMiniRule, [{}])).toBe(true);
  });

  it('[PZM-26] [regression] a null option and a null validator are rejected', () => {
    expect(acceptsOptions(NAME, preferZodMiniRule, [null])).toBe(false);
    expect(acceptsOptions(NAME, preferZodMiniRule, [{ validator: null }])).toBe(false);
  });
});
