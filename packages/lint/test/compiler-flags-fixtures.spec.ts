import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { panic, settleSync } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { filterByCompilerFlags } from '../src/compiler-flags.ts';
import type { CompilerFlags } from '../src/compiler-flags.ts';
import { isRecord } from '../src/kit/ast.ts';
import { configs } from '../src/presets.ts';
import type { FlatConfigEntry } from '../src/presets.ts';

const FIXTURES = path.resolve(import.meta.dirname, 'fixtures', 'compiler-flags');
const RETURN_TYPE = '@better-effect/explicit-return-type';
const SOURCE = 'export function double(n: number) { return n * 2; }\n';

const isLinterConfig = (value: unknown): value is Linter.Config => isRecord(value);

function flagsFromFile(file: string): CompilerFlags {
  const read = settleSync((): unknown => JSON.parse(readFileSync(file, 'utf8')));
  if (read.kind !== 'ok') {
    return panic(new Error(`cannot read compilerOptions from ${file}`, { cause: read.defect }));
  }
  const options = isRecord(read.value) ? read.value['compilerOptions'] : undefined;
  const value = isRecord(options) ? options['isolatedDeclarations'] : undefined;
  return typeof value === 'boolean' ? { isolatedDeclarations: value } : {};
}

function findingsFor(file: string): readonly Linter.LintMessage[] {
  const flags = flagsFromFile(path.join(FIXTURES, file));
  const filtered = filterByCompilerFlags(configs.strict, flags).entries;
  const host: FlatConfigEntry | Linter.Config = {
    files: ['**/*.ts'],
    plugins: { '@typescript-eslint': tseslint.plugin },
    languageOptions: { parser: tseslint.parser },
  };
  const all: readonly unknown[] = [...filtered, host];
  const config = all.filter(isLinterConfig);
  const messages = new Linter({ cwd: process.cwd() }).verify(SOURCE, config, 'src/index.ts');
  return messages.filter((message) => message.ruleId === RETURN_TYPE);
}

describe('compiler flag filter on tsconfig fixtures', () => {
  it('[RQ-14] a tsconfig with isolatedDeclarations true gives no explicit-return-type finding on an exported function without a return type', () => {
    expect(findingsFor('isolated-declarations-on.tsconfig.json')).toStrictEqual([]);
  });

  it('[RQ-15] a tsconfig with isolatedDeclarations false gives one finding, at the function', () => {
    const found = findingsFor('isolated-declarations-off.tsconfig.json');
    expect(found).toHaveLength(1);
    expect(found[0]?.line).toBe(1);
  });

  it('[RQ-16] a tsconfig file with no isolatedDeclarations key gives one finding (a missing key means off)', () => {
    expect(findingsFor('isolated-declarations-missing.tsconfig.json')).toHaveLength(1);
  });

  it('[RQ-17] [regression] an invalid tsconfig (not JSON) makes the helper throw a message that names the file', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'compiler-flags-'));
    const file = path.join(folder, 'broken.tsconfig.json');
    writeFileSync(file, '{ "compilerOptions": ');
    expect(() => flagsFromFile(file)).toThrow(file);
  });
});
