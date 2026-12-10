import path from 'node:path';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';

export const ASSERTION_RULE = '@typescript-eslint/consistent-type-assertions';
export const SCAN_TIMEOUT_MS = 60_000;
const PARSE_SITE = 'parse';

export interface AssertionScan {
  readonly files: readonly string[];
  readonly sites: readonly string[];
}

const ASSERTION_ENTRY: Linter.RuleEntry = ['error', { assertionStyle: 'never' }];

const ASSERTION_CONFIG: Linter.Config = Object.freeze({
  files: ['**/*.ts'],
  plugins: Object.freeze({ '@typescript-eslint': tseslint.plugin }),
  languageOptions: Object.freeze({ parser: tseslint.parser }),
  rules: Object.freeze({ [ASSERTION_RULE]: ASSERTION_ENTRY }),
});

function siteOf(file: string, message: Linter.LintMessage): string {
  const place = `${file}:${String(message.line)}:${String(message.column)}`;
  return message.ruleId === ASSERTION_RULE ? place : `${place} ${PARSE_SITE}`;
}

export async function scanAssertions(
  root: string,
  patterns: readonly string[],
): Promise<AssertionScan> {
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    errorOnUnmatchedPattern: false,
    overrideConfig: [ASSERTION_CONFIG],
  });
  const results = await eslint.lintFiles([...patterns]);
  const read = results
    .map(({ filePath, messages }) => ({ file: path.relative(root, filePath), messages }))
    .toSorted((left, right) => left.file.localeCompare(right.file));
  return {
    files: read.map(({ file }) => file),
    sites: read.flatMap(({ file, messages }) => messages.map((message) => siteOf(file, message))),
  };
}
