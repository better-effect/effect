import { describe, expect, it } from '@rstest/core';
import { messagesOf } from '../src/catalogue.ts';
import { fateOf, MODULE_FATES } from '../src/mapping.ts';
import type { ModuleFate } from '../src/mapping/entry-types.ts';
import { migrateImportsRule } from '../src/rules/migrate-imports.ts';
import { moduleFate } from '../src/rules/migrate-imports/support.ts';
import { runRuleCases } from './harness.ts';
import type { InvalidCase } from './harness.ts';
import { reportAt } from './support/cases.ts';

const RULE = 'migrate-imports';
const TARGET_LIMIT = 160;

const BEHAVIOURS = {
  'UF-01': 'the fate of %s names its default package',
  'UF-02': '[regression] the fate of %s keeps naming its replacement',
  'UF-03': '[regression] %s keeps its disposition and a short target',
  'UF-04': '[regression] the import report carries the fate of the module',
  'UF-05': '[regression] a member of a manual module is reported once, at its import',
} as const;

const title = (id: keyof typeof BEHAVIOURS, module = '%s'): string =>
  `[${id}] ${BEHAVIOURS[id].replace('%s', module)}`;

const NEW_DEFAULTS: readonly (readonly [string, readonly string[]])[] = [
  ['Arbitrary', ['`fast-check`']],
  ['Graph', ['`@dagrejs/graphlib`', '`src/migrated/`']],
  ['BigDecimal', ['`bignumber.js`', '`DECIMAL_PLACES`', '`ROUNDING_MODE`']],
  ['Rational', ['`{ num: bigint; den: bigint }`', '`src/migrated/rational.ts`']],
  ['Trie', ['`mnemonist`', '`Trie`']],
  ['TxPriorityQueue', ['`mnemonist`', '`Heap`']],
  ['HashRing', ['consistent-hash ring']],
  ['PathFilter', ['`picomatch`']],
  ['TextDiff', ['`diff`']],
  ['Cron', ['`croner`']],
  ['IgnoreFile', ['`ignore`']],
];

const DROPPED_PACKAGES: readonly string[] = ['graphology', 'big.js', 'fraction.js'];

const KEPT_DEFAULTS: readonly (readonly [string, readonly string[]])[] = [
  ['SemVer', ['`semver']],
  ['SemVerRange', ['`semver']],
  ['BigInt', ['`bigint`']],
  ['Array', ['`Array.prototype`']],
  ['String', ['`String.prototype`']],
  ['Chunk', ['readonly T[]']],
];

const DISPOSITIONS: Readonly<Record<string, ModuleFate['disposition']>> = {
  BigInt: 'platform',
  Array: 'platform',
  String: 'platform',
  Chunk: 'not-needed',
};

const missingTokens = (module: string, tokens: readonly string[]): readonly string[] => {
  const target = fateOf(module)?.target ?? '';
  return tokens.filter((token) => !target.includes(token));
};

const atImport = (module: string) =>
  reportAt('fallbackModule', 1, 10, { module, fate: moduleFate(module) });

const reported = (id: 'UF-04' | 'UF-05', code: string, module: string): InvalidCase => ({
  name: title(id),
  code,
  errors: [atImport(module)],
});

describe('utility module fates', () => {
  for (const [module, tokens] of NEW_DEFAULTS) {
    it(title('UF-01', module), () => {
      expect(fateOf(module)).toBeDefined();
      expect(missingTokens(module, tokens)).toStrictEqual([]);
    });
  }

  for (const [module, tokens] of KEPT_DEFAULTS) {
    it(title('UF-02', module), () => {
      expect(fateOf(module)).toBeDefined();
      expect(missingTokens(module, tokens)).toStrictEqual([]);
    });
  }

  for (const [module] of [...NEW_DEFAULTS, ...KEPT_DEFAULTS]) {
    it(title('UF-03', module), () => {
      const fate = fateOf(module);
      expect(fate?.disposition).toBe(DISPOSITIONS[module] ?? 'out-of-scope');
      expect(fate?.target.length).toBeLessThanOrEqual(TARGET_LIMIT);
    });
  }

  it('[UF-05] the report of a manual module asks for a hand rewrite', () => {
    expect(messagesOf(RULE)['fallbackModule']).toContain(
      'Fix: Rewrite the use of `{{module}}` by hand',
    );
  });

  it('[UF-2782-1] no module fate names a dropped package @DL-431', () => {
    const named = MODULE_FATES.filter(({ target }) =>
      DROPPED_PACKAGES.some((name) => target.includes(name)),
    );
    expect(named).toStrictEqual([]);
  });
});

runRuleCases(
  RULE,
  migrateImportsRule,
  {
    valid: [],
    invalid: [
      reported('UF-04', "import { BigDecimal } from 'effect';", 'BigDecimal'),
      reported('UF-05', "import { SemVer } from 'effect';\nSemVer.parse('1.0.0');", 'SemVer'),
    ],
  },
  { hosts: ['eslint'] },
);
