import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');
const PACKAGE_ROOT = path.join(REPO_ROOT, 'packages/lint');
const BLOCKS_FILE = 'packages/tools/lint-config/src/repo-lint.ts';
const BLOCKS_SPECIFIER = './tools/config/lint/index.ts';
const INTERNAL_SPECIFIER = '@better-effect/lint/internal';
const GENERATOR_SCRIPT = 'gen:lint-config';
const OLD_GENERATOR_SCRIPT = 'gen:repo-config';

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readManifest = (file: string): Readonly<Record<string, unknown>> => {
  const parsed: unknown = JSON.parse(readFileSync(path.join(PACKAGE_ROOT, file), 'utf8'));
  return isRecord(parsed) ? parsed : {};
};

const textOf = (file: string): string => readFileSync(path.join(REPO_ROOT, file), 'utf8');

describe('[internal-entry][DL-304] repository-only configs live under @better-effect/lint/internal', () => {
  it('[IE-07] eslint.config.ts takes the repository config that joins the internal builders with the repository scopes, and the root has the generator script', () => {
    expect(textOf(BLOCKS_FILE)).toContain(`'${INTERNAL_SPECIFIER}'`);
    const text = textOf('eslint.config.ts');
    expect(text).toContain(`'${BLOCKS_SPECIFIER}'`);
    expect(text).not.toContain('configs.recommended');
    expect(text).not.toContain("from '@better-effect/lint';");
    const rootManifest: unknown = JSON.parse(textOf('package.json'));
    const rootScripts = isRecord(rootManifest) ? rootManifest['scripts'] : undefined;
    expect(isRecord(rootScripts) ? Object.keys(rootScripts) : []).toContain(GENERATOR_SCRIPT);
    const scripts = readManifest('package.json')['scripts'];
    expect(isRecord(scripts) ? Object.keys(scripts) : []).not.toContain(OLD_GENERATOR_SCRIPT);
  });
});
