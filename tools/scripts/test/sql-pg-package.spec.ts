import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

describe('sql-pg package contract', () => {
  it('[SPS-01] ships source, declarations, documentation and package metadata', () => {
    const manifest = JSON.parse(read('packages/sql-pg/package.json')) as {
      files: string[];
      exports: Record<string, unknown>;
      peerDependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(manifest.files).toContain('src/airlock');
    expect(manifest.exports['.']).toBeDefined();
    expect(manifest.peerDependencies['@better-effect/core']).toBeDefined();
    expect(manifest.devDependencies['@better-effect/core']).toBeDefined();
    for (const file of ['packages/sql-pg/tsconfig.dts.json', 'packages/sql-pg/README.md'])
      expect(existsSync(path.join(ROOT, file))).toBe(true);
  });
});
