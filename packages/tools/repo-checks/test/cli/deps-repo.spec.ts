import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const SOURCE = 'packages/cli/src/deps.ts';

async function textOf(file: string): Promise<string> {
  return await readFile(path.join(ROOT, file), 'utf8');
}

async function oxlintTextWithoutPublicExports(): Promise<string> {
  const config: unknown = JSON.parse(await textOf('.oxlintrc.json'), (key, value: unknown) =>
    key === 'publicExports' ? undefined : value,
  );
  return JSON.stringify(config);
}

describe('deps', () => {
  it('[deps] [regression] the source file has no rule exceptions', async () => {
    expect(await oxlintTextWithoutPublicExports()).not.toContain(SOURCE);
    expect(await textOf('eslint.config.ts')).not.toContain(SOURCE);
  });
});
