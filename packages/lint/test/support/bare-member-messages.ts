import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../../src/lint.plugin.ts';
import { rules } from '../../src/rules/index.ts';
import { rulesOf } from '../harness.ts';

export const FALLBACK = 'migrate-imports/fallbackMember';
export const CALLABLE = 'migrate-imports/fallbackBareMember';
const config: Linter.Config[] = [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { be: { rules: rulesOf(plugin) } },
    rules: Object.fromEntries(
      Object.keys(rules)
        .filter((name) => name.startsWith('migrate-'))
        .map((name) => [`be/${name}`, 'error' as const]),
    ),
  },
];

export const messagesOf = (code: string): readonly Linter.LintMessage[] =>
  new Linter().verify(code, config, 'src/sample.ts');
export const idOf = (message: Linter.LintMessage): string =>
  `${String(message.ruleId).replace('be/', '')}/${String(message.messageId)}`;
export const idsOf = (code: string): readonly string[] => messagesOf(code).map(idOf);
