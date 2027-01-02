import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../../src/lint.plugin.ts';
import { rulesOf } from '../harness.ts';

export interface Migrated {
  readonly output: string;
  readonly reported: boolean;
}

export const FILENAME = 'src/sample.ts';
export const lines = (...rows: string[]): string => rows.join('\n');

export const fileOf = (name: string, body: string): string =>
  lines(
    "import { Cause, Effect } from 'effect';",
    `import { ${name} as start } from '@better-effect/core';`,
    body,
    '',
  );

export function migrated(rule: string, code: string, filename = FILENAME): Migrated {
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { be: { rules: rulesOf(plugin) } },
      rules: { [`be/${rule}`]: 'error' },
    },
  ];
  const { output, messages } = new Linter().verifyAndFix(code, config, filename);
  return { output, reported: messages.length > 0 };
}
