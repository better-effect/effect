import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { packageNameOf } from '../src/airlocks/package-name.ts';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'be-lint-package-name-')));

function write(file: string, text: string): string {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
  return full;
}

const WIRE_FILE = write('libs/wiring/src/types.ts', 'export interface Wiring {}\n');
write('libs/wiring/package.json', JSON.stringify({ name: '@better-effect/wire' }));
const INSTALLED_FILE = write(
  'node_modules/@better-effect/wire/dist/types.d.ts',
  'export interface Wiring {}\n',
);
write(
  'node_modules/@better-effect/wire/package.json',
  JSON.stringify({ name: '@better-effect/wire' }),
);
const OTHER_FILE = write('libs/other/src/types.ts', 'export interface Wiring {}\n');
write('libs/other/package.json', JSON.stringify({ name: 'other' }));
const NAMELESS_FILE = write('libs/nameless/src/types.ts', 'export interface Wiring {}\n');
write('libs/nameless/package.json', '{}');
const BROKEN_FILE = write('libs/broken/src/types.ts', 'export interface Wiring {}\n');
write('libs/broken/package.json', '{ not json');

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('[package-name] packageNameOf reads the name of the nearest package.json', () => {
  it('[PN-01] a file in a workspace folder and a file in node_modules both name their package, whatever the folder is called', () => {
    expect(packageNameOf(WIRE_FILE)).toStrictEqual(ok('@better-effect/wire'));
    expect(packageNameOf(INSTALLED_FILE)).toStrictEqual(ok('@better-effect/wire'));
  });

  it('[PN-02] another package gives its own name', () => {
    expect(packageNameOf(OTHER_FILE)).toStrictEqual(ok('other'));
  });

  it('[PN-03] exceptional: a manifest with no name or with broken JSON gives no name', () => {
    expect(packageNameOf(NAMELESS_FILE)).toStrictEqual(ok(undefined));
    expect(packageNameOf(BROKEN_FILE)).toStrictEqual(ok(undefined));
  });
});
