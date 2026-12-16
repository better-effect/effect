import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

describe('deps', () => {
  it('[deps] the source file stays covered by changed-lint', async () => {
    const listedValue: unknown = JSON.parse(
      await readFile(path.join(ROOT, 'tools/scripts/changed-lint-listed.json'), 'utf8'),
    );
    const listed = isStringArray(listedValue) ? listedValue : [];
    expect(listed).toContain('packages/cli/src/deps.ts');
  });

  it('[deps] [regression] the source file has no rule exceptions', async () => {
    const configPaths = ['.oxlintrc.json', 'eslint.config.ts'];
    for (const file of configPaths) {
      expect(await readFile(path.join(ROOT, file), 'utf8')).not.toContain(
        'packages/cli/src/deps.ts',
      );
    }
  });
});
