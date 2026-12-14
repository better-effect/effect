import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const MANIFEST_PATH = path.resolve(import.meta.dirname, '../package.json');

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Reflect.get(value, key)
    : undefined;

describe('the cli package manifest', () => {
  it('[PE-01] the export maps carry no package root entry', () => {
    const manifest: unknown = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
    const exportsField = field(manifest, 'exports');
    const published = field(field(manifest, 'publishConfig'), 'exports');
    expect(exportsField).toBeDefined();
    expect(published).toBeDefined();
    expect(field(exportsField, '.')).toBeUndefined();
    expect(field(published, '.')).toBeUndefined();
  });

  it('[PE-02] [regression] the export maps keep the package.json subpath', () => {
    const manifest: unknown = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
    expect(field(field(manifest, 'exports'), './package.json')).toBe('./package.json');
    expect(field(field(field(manifest, 'publishConfig'), 'exports'), './package.json')).toBe(
      './package.json',
    );
  });

  it('[PE-03] [regression] the bin field maps better-effect to the CLI entry', () => {
    const manifest: unknown = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
    expect(field(field(manifest, 'bin'), 'better-effect')).toBeDefined();
  });
});
