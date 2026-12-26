import path from 'node:path';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../../src/lint.plugin.ts';
import { TYPED_FIXTURE_DIR, rulesOf } from '../harness.ts';
import type { SiteCase } from './site-case.ts';

export interface Checked {
  readonly reports: readonly string[];
  readonly output: string;
  readonly fatal: readonly string[];
}

const UNTYPED_FILE = 'src/sample.ts';
const TYPED_FILE = path.join(TYPED_FIXTURE_DIR, 'file.ts');
const TYPED_OPTIONS = { projectService: true, tsconfigRootDir: TYPED_FIXTURE_DIR };

export function checked(sample: SiteCase, code: string): Checked {
  const { rule, options = [], typed = false } = sample;
  const filename = sample.filename ?? (typed ? TYPED_FILE : UNTYPED_FILE);
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: {
        parser: tseslint.parser,
        ...(typed ? { parserOptions: TYPED_OPTIONS } : {}),
      },
      plugins: { be: { rules: rulesOf(plugin) } },
      rules: { [`be/${rule}`]: ['error', ...options] },
    },
  ];
  const linter = new Linter(typed ? { cwd: TYPED_FIXTURE_DIR } : {});
  const reports = linter.verify(code, config, { filename });
  const { output, messages } = linter.verifyAndFix(code, config, filename);
  return {
    reports: reports.map((message) => message.messageId ?? message.message),
    output,
    fatal: messages.filter((message) => message.fatal === true).map(({ message }) => message),
  };
}
