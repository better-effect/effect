import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');

describe('deps', () => {
  it('[deps] [regression] the source file has no rule exceptions', async () => {
    const configPaths = ['.oxlintrc.json', 'eslint.config.ts'];
    for (const file of configPaths) {
      expect(await readFile(path.join(ROOT, file), 'utf8')).not.toContain(
        'packages/cli/src/deps.ts',
      );
    }
  });
});
