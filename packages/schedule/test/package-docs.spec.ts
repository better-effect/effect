import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from '@rstest/core';

describe('schedule package docs', () => {
  it('[SPOL-19] the package tarball includes every reference page', () => {
    const destination = mkdtempSync(join(tmpdir(), 'schedule-pack-'));
    try {
      const output = execFileSync('pnpm', ['pack', '--pack-destination', destination, '--json'], {
        cwd: resolve(import.meta.dirname, '..'),
        encoding: 'utf8',
        timeout: 120_000,
      });
      const packed = JSON.parse(output) as { files: Array<{ path: string }> }[];
      const paths = packed.flatMap((item) => item.files.map((file) => file.path));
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
