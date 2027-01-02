import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { SymbolFlags } from 'typescript';
import { OPTIONAL_SYMBOL_FLAG } from '../../src/kit/undeclared-uses.ts';

const SOURCE_ROOT = fileURLToPath(new URL('../../src/', import.meta.url));
const READER_FILE = 'kit/type-flags.ts';
const FLAG_READ = /\.(?:flags|objectFlags)\b/u;
const FLAG_NUMBER = /\bFLAG_[A-Z_]+\s*=\s*\d/u;
const SYMBOL_FLAG_FILE = 'kit/undeclared-uses.ts';
const SYMBOL_FLAG_READ = 'symbol.flags & OPTIONAL_SYMBOL_FLAG';

function scannedFiles(): readonly string[] {
  return ['kit', 'rules']
    .flatMap((folder) =>
      readdirSync(join(SOURCE_ROOT, folder), { recursive: true, encoding: 'utf8' }).map(
        (file) => `${folder}/${file}`,
      ),
    )
    .filter((file) => file.endsWith('.ts') && file !== READER_FILE);
}

describe('flag numbers in the lint sources', () => {
  it('[TF-11] no rule or kit module outside the reader reads flags or writes a flag number', () => {
    const offending = scannedFiles().filter((file) => {
      const raw = readFileSync(join(SOURCE_ROOT, file), 'utf8');
      const text = file === SYMBOL_FLAG_FILE ? raw.replace(SYMBOL_FLAG_READ, '') : raw;
      return FLAG_READ.test(text) || FLAG_NUMBER.test(text);
    });

    expect(scannedFiles()).toContain('rules/no-floating-op.ts');
    expect(offending).toStrictEqual([]);
  });
});

describe('the optional symbol flag', () => {
  it("[TF-12] [regression] the optional symbol flag equals the compiler's SymbolFlags.Optional", () => {
    expect(OPTIONAL_SYMBOL_FLAG).toBe(SymbolFlags.Optional);
  });
});
