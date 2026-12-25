import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { isRecord } from '@better-effect/kernel/guards';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const record = (value: unknown): Readonly<Record<string, unknown>> =>
  isRecord(value) ? value : unreachable('expected a JSON object');

describe('sql-pg package contract', () => {
  it('[SPS-01] ships source, declarations, documentation and package metadata', () => {
    const manifest = record(JSON.parse(read('packages/sql-pg/package.json')));
    expect(manifest['files']).toContain('src/airlock');
    expect(record(manifest['exports'])['.']).toBeDefined();
    expect(record(manifest['peerDependencies'])['@better-effect/core']).toBeDefined();
    expect(record(manifest['devDependencies'])['@better-effect/core']).toBeDefined();
    for (const file of ['packages/sql-pg/tsconfig.dts.json', 'packages/sql-pg/README.md'])
      expect(existsSync(path.join(ROOT, file))).toBe(true);
  });
});
