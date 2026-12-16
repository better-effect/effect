import { describe, expect, it } from '@rstest/core';
import { aliasBase, emittedName } from '../../src/kit/emitted-names.ts';
import { parse } from '../support/parse.ts';

const name = (text: string, wanted: string): string => emittedName(parse(text).sourceCode, wanted);

describe('emitted-names', () => {
  it('[T-1337] a name the file does not declare is returned as it is', () => {
    expect(name('export const a = 1;', 'run')).toBe('run');
  });

  it('[T-1337] a declared name gets the alias, then a counter when the alias is taken', () => {
    expect(name('const run = 1;', 'run')).toBe('runOp');
    expect(name('const run = 1; const runOp = 2;', 'run')).toBe('runOp2');
    expect(name('const run = 1; const runOp = 2; const runOp2 = 3;', 'run')).toBe('runOp3');
  });

  it('[T-1337] a declaration in any scope counts, a property or an argument does not', () => {
    expect(name('export const f = (run: number) => run;', 'run')).toBe('runOp');
    expect(name('export const g = obj.run(run);', 'run')).toBe('run');
  });

  it('[T-1337] an import of the better-effect export is reused under its local name', () => {
    expect(name("import { run as go } from '@better-effect/core';", 'run')).toBe('go');
    expect(name("import { run } from '@better-effect/kit'; const x = 1;", 'run')).toBe('run');
  });

  it('[T-1337] an import of another library with the same name is a collision', () => {
    expect(name("import { run } from 'other-lib';", 'run')).toBe('runOp');
  });

  it('[T-1337] aliasBase reverses the alias and rejects other spellings', () => {
    expect(aliasBase('runOp')).toBe('run');
    expect(aliasBase('unwrapOp12')).toBe('unwrap');
    expect(aliasBase('run')).toBeUndefined();
    expect(aliasBase('Op')).toBeUndefined();
    expect(aliasBase('')).toBeUndefined();
    expect(aliasBase('runOpX')).toBeUndefined();
  });
});
