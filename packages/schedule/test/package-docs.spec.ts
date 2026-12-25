import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from '@rstest/core';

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
  it('[SPOL-19] the package tarball includes every reference page', () => {
    const destination = mkdtempSync(join(tmpdir(), 'schedule-pack-'));
    try {
      const output = execFileSync('pnpm', ['pack', '--pack-destination', destination, '--json'], {
        cwd: resolve(import.meta.dirname, '..'),
        encoding: 'utf8',
        timeout: 120_000,
      });
      const packed: unknown = JSON.parse(output);
      const paths = packedPaths(packed);
      const pages = [
        'docs/DEFAULT_EXPONENTIAL_FACTOR.md',
        'docs/DEFAULT_EXPONENTIAL_MAX_DELAY.md',
        'docs/ExponentialOptions.md',
        'docs/JitterRange.md',
        'docs/exponential.md',
        'docs/jitter.md',
        'docs/maxElapsed.md',
      ];
      expect(paths).toEqual(expect.arrayContaining(pages));
    } finally {
      rmSync(destination, { recursive: true, force: true });
    }
  });
});
