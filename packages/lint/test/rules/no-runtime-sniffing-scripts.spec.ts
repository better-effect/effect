import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, it } from '@rstest/core';
import { RuleTester as EslintRuleTester } from 'eslint';
import type { Rule } from 'eslint';
import { RuleTester as OxlintRuleTester } from 'oxlint/plugins-dev';
import tseslint from 'typescript-eslint';
import { noRuntimeSniffingRule } from '../../src/rules/no-runtime-sniffing.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import {
  FILE,
  NAME,
  SCRIPT_READ,
  TYPE_ONLY_IN_SCRIPT,
  TYPE_ONLY_NAMESPACES,
  dottedReportedCases,
  dottedSilentCases,
  selfReported,
  silentNamespaceCases,
} from '../support/no-runtime-sniffing.ts';

const scriptNamespaceInvalid: readonly InvalidCase[] = [
  ...TYPE_ONLY_NAMESPACES.map((declaration, index) =>
    selfReported(`${TYPE_ONLY_IN_SCRIPT} (${String(index + 1)})`, declaration, SCRIPT_READ, 15),
  ),
  {
    name: `[${NAME}] ${TYPE_ONLY_IN_SCRIPT} (${String(TYPE_ONLY_NAMESPACES.length + 1)})`,
    filename: FILE,
    code: [
      '/* global process */',
      'declare namespace process { interface Named {} }',
      'const found = process.versions;',
    ].join('\n'),
    errors: [reportAt('runtimeSniffing', 3, 15, { name: 'process.versions' })],
    output: null,
  },
  ...dottedReportedCases('script'),
];

const TYPE_ONLY =
  'in a script, a source declaration that only declares a type leaves the real global';
const VALUE =
  '[regression] in a script, a source declaration that binds a value is not the real global';

const TYPE_DECLARED: readonly (readonly [string, string, string, string])[] = [
  [
    'self',
    'interface self { name: string }',
    'const agent = self.navigator.userAgent;',
    'navigator.userAgent',
  ],
  ['self', 'type self = string;', 'const agent = self.navigator.userAgent;', 'navigator.userAgent'],
  [
    'process',
    'interface process { name: string }',
    'const found = process.versions;',
    'process.versions',
  ],
];

const VALUE_DECLARED: readonly (readonly string[])[] = [
  [
    'function read(): string {',
    "  const self = { navigator: { userAgent: '' } };",
    '  return self.navigator.userAgent;',
    '}',
  ],
  [
    'declare var self: { navigator: { userAgent: string } };',
    'const agent = self.navigator.userAgent;',
  ],
  ['interface self { name: string }', 'var self: self;', 'const agent = self.navigator.userAgent;'],
];

const scriptValid: readonly ValidCase[] = [
  ...VALUE_DECLARED.map((lines, index) => ({
    name: `[${NAME}] ${VALUE} (${String(index + 1)})`,
    filename: FILE,
    code: ['/* global self */', ...lines].join('\n'),
  })),
  ...silentNamespaceCases(SCRIPT_READ),
  ...dottedSilentCases('script'),
];

const typeDeclaredInvalid: readonly InvalidCase[] = TYPE_DECLARED.map(
  ([global, declaration, read, name], index) => ({
    name: `[${NAME}] ${TYPE_ONLY} (${String(index + 1)})`,
    filename: FILE,
    code: [`/* global ${global} */`, declaration, read].join('\n'),
    errors: [reportAt('runtimeSniffing', 3, 15, { name })],
    output: null,
  }),
);

const scriptInvalid: readonly InvalidCase[] = [...typeDeclaredInvalid, ...scriptNamespaceInvalid];

function runScriptCases(): void {
  EslintRuleTester.describe = describe;
  EslintRuleTester.it = it;
  EslintRuleTester.itOnly = it;
  OxlintRuleTester.describe = describe;
  OxlintRuleTester.it = it;
  OxlintRuleTester.itOnly = it;
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-script' },
    rules: { [NAME]: noRuntimeSniffingRule },
  });
  const eslint = new EslintRuleTester({
    languageOptions: { parser: tseslint.parser, sourceType: 'script' },
  });
  eslint.run(
    `${NAME} script (eslint)`,
    plugin.rules[NAME] as unknown as Rule.RuleModule,
    {
      valid: [...scriptValid],
      invalid: [...scriptInvalid],
    } as Parameters<EslintRuleTester['run']>[2],
  );
  const oxlint = new OxlintRuleTester({
    eslintCompat: true,
    languageOptions: { sourceType: 'script', parserOptions: { lang: 'ts' } },
  });
  oxlint.run(`${NAME} script (oxlint)`, noRuntimeSniffingRule, {
    valid: [...scriptValid],
    invalid: [...scriptInvalid],
  } as Parameters<OxlintRuleTester['run']>[2]);
}

runScriptCases();
