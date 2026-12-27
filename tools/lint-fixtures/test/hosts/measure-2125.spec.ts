import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { repoRoot } from './expectations.ts';

const RULES: readonly string[] = ['jest/no-conditional-expect', 'jest/require-to-throw-message'];
const SCOPE: readonly string[] = ['packages/*/test/**', 'tools/**/test/**', '**/*.spec.ts'];
const GLOBS: readonly string[] = [
  'packages/*/test/**/*.ts',
  'tools/**/test/**/*.ts',
  '**/*.spec.ts',
];

describe('measure 2125', () => {
  it('[MX-2125] lists each site of the two rules', async () => {
    const eslint = new ESLint({
      cwd: repoRoot,
      ruleFilter: ({ ruleId }) => RULES.includes(ruleId),
      overrideConfig: [
        { languageOptions: { parserOptions: { projectService: false } } },
        {
          files: [...SCOPE],
          rules: {
            'jest/no-conditional-expect': 'error',
            'jest/require-to-throw-message': 'error',
          },
        },
      ],
    });
    const results = await eslint.lintFiles([...GLOBS]);
    const sites = results.flatMap(({ filePath, messages }) =>
      messages.map(
        ({ ruleId, line }) =>
          `${path.relative(repoRoot, filePath)}:${String(line)} ${ruleId ?? 'fatal'}`,
      ),
    );
    const head = `MEASURE-2125 files=${String(results.length)} sites=${String(sites.length)}`;
    console.log([head, ...sites].join('\n'));
    expect([head, ...sites]).toEqual([]);
  }, 1_800_000);
});
