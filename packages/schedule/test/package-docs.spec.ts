import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from '@rstest/core';

const PACKAGE_DIR = resolve(import.meta.dirname, '..');
const PACK_TIMEOUT_MS = 120_000;
const BUILDER_PAGES: readonly string[] = [
  'docs/default-exponential-factor.md',
  'docs/default-exponential-max-delay.md',
  'docs/exponential-options.md',
  'docs/exponential.md',
  'docs/jitter-range.md',
  'docs/jitter.md',
  'docs/max-elapsed.md',
];

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function packedPaths(value: unknown): string[] {
  if (typeof value !== 'object' || value === null || !('files' in value)) return [];
  const files = value.files;
  if (!isUnknownArray(files)) return [];
  return files.flatMap((file: unknown): string[] => {
    if (typeof file !== 'object' || file === null || !('path' in file)) return [];
    return typeof file.path === 'string' ? [file.path] : [];
  });
}

describe('schedule package docs', () => {
  it(
    '[SPOL-19] the package tarball includes every reference page',
    () => {
      const pages = readdirSync(join(PACKAGE_DIR, 'docs')).map((name) => `docs/${name}`);
      expect(pages).toStrictEqual(expect.arrayContaining([...BUILDER_PAGES]));
      const destination = mkdtempSync(join(tmpdir(), 'schedule-pack-'));
      try {
        const args = ['pack', '--pack-destination', destination, '--json'];
        const output = execFileSync('pnpm', args, {
          cwd: PACKAGE_DIR,
          encoding: 'utf8',
          timeout: PACK_TIMEOUT_MS,
        });
        const packed: unknown = JSON.parse(output);
        expect(packedPaths(packed)).toStrictEqual(expect.arrayContaining(pages));
      } finally {
        rmSync(destination, { recursive: true, force: true });
      }
    },
    PACK_TIMEOUT_MS,
  );
});
