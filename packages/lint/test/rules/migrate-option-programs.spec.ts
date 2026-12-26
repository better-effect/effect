import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { messagesOf } from '../../src/catalogue.ts';
import { migrateOptionRule } from '../../src/rules/migrate-option.ts';
import { lintSources, programOfFiles, writeSource } from '../support/programs.ts';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'effect-app-')));

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const OPTION_CODE = [
  'export interface Some<A> { readonly value: A }',
  'export interface None<A> { readonly none: (_: never) => A }',
  'export type Option<A> = None<A> | Some<A>;',
].join('\n');

const COVERED_MEMBERS: readonly string[] = [
  'some',
  'none',
  'isSome',
  'isNone',
  'match',
  'getOrElse',
  'fromNullishOr',
  'fromUndefinedOr',
  'fromNullOr',
  'getOrUndefined',
  'getOrNull',
];

function messageIdsFor(file: string, source: string): readonly (string | undefined)[] {
  const code = [
    `import type { Option } from '${source}';`,
    'declare const a: Option<string>;',
    'export const r = a ? 1 : 2;',
  ].join('\n');
  const use = writeSource(root, { file, code });
  const program = ts.createProgram([use.file], {
    noEmit: true,
    strict: true,
    types: [],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  });
  return lintSources(migrateOptionRule, root, [use], [], () => program)
    .flat()
    .map((message) => message.messageId);
}

function countTypeReads(code: string): number {
  const source = writeSource(root, { file: 'operand.ts', code });
  const program = programOfFiles([source.file]);
  const checker = program.getTypeChecker();
  const readSymbol = checker.getSymbolAtLocation.bind(checker);
  const readType = checker.getTypeAtLocation.bind(checker);
  let reads = 0;
  checker.getSymbolAtLocation = (node) => {
    reads += 1;
    return readSymbol(node);
  };
  checker.getTypeAtLocation = (node) => {
    reads += 1;
    return readType(node);
  };
  const messages = lintSources(migrateOptionRule, root, [source], [], () => program).flat();
  expect(messages).toStrictEqual([]);
  return reads;
}

const DECLARATIONS = [
  'declare let n: number;',
  'declare const o: { m: number };',
  'declare function g(): number;',
].join('\n');

const SKIPPED_OPERANDS: [string, string][] = [
  ['[OG-27] a literal test of ?: is not typed', 'export const r = 1 ? 1 : 2;'],
  ['[OG-28] a template test of ?: is not typed', 'export const r = `t` ? 1 : 2;'],
  ['[OG-29] an array test of ?: is not typed', 'export const r = [n] ? 1 : 2;'],
  ['[OG-30] an object test of ?: is not typed', 'export const r = ({ n }) ? 1 : 2;'],
  ['[OG-31] an arrow function test of ?: is not typed', 'export const r = (() => n) ? 1 : 2;'],
  [
    '[OG-32] a function expression test of ?: is not typed',
    'export const r = (function () { return n; }) ? 1 : 2;',
  ],
  ['[OG-33] a class test of ?: is not typed', 'export const r = (class {}) ? 1 : 2;'],
  ['[OG-34] a unary test of ?: is not typed', 'export const r = -n ? 1 : 2;'],
  ['[OG-35] an update test of ?: is not typed', 'export const r = n++ ? 1 : 2;'],
  ['[OG-36] a literal test of if is not typed', 'if (1) n = 2;'],
  ['[OG-37] a literal operand of ! is not typed', 'export const r = !1;'],
  ['[OG-38] literal operands of a comparison are not typed', 'export const r = 1 === 2;'],
  ['[OG-39] literal operands of && are not typed', 'export const r = 1 && 2;'],
  ['[OG-40] literal operands of || are not typed', 'export const r = 1 || 2;'],
];

const TYPED_OPERANDS: [string, string, number][] = [
  ['[OG-41] [regression] a member access operand is typed', 'export const r = o.m ? 1 : 2;', 1],
  ['[OG-42] [regression] a call operand is typed', 'export const r = g() ? 1 : 2;', 1],
  ['[OG-43] [regression] an as operand is typed', 'export const r = (n as number) ? 1 : 2;', 1],
  ['[OG-44] [regression] a non-null operand is typed', 'export const r = n! ? 1 : 2;', 1],
  [
    '[OG-45] [regression] a logical operand and its own operands are typed',
    'export const r = (n && n) ? 1 : 2;',
    3,
  ],
];

describe('migrate-option on real programs', () => {
  it('[OG-19] [regression] an Option from the installed effect package is an Option', () => {
    writeSource(root, { file: 'node_modules/effect/dist/Option.d.ts', code: OPTION_CODE });
    expect(messageIdsFor('installed.ts', 'effect/dist/Option')).toStrictEqual([
      'fallbackTruthiness',
    ]);
  });

  it('[OG-20] a user Option in a folder with effect in its name is no Effect Option', () => {
    writeSource(root, { file: 'option.ts', code: OPTION_CODE });
    expect(messageIdsFor('local.ts', './option')).toStrictEqual([]);
  });

  it('[OG-46] a user Option of the package effect-x is no Effect Option', () => {
    writeSource(root, { file: 'node_modules/effect-x/index.d.ts', code: OPTION_CODE });
    expect(messageIdsFor('near-name.ts', 'effect-x')).toStrictEqual([]);
  });

  it('[OG-47] a user Option of the package @scope/effect is no Effect Option', () => {
    writeSource(root, { file: 'node_modules/@scope/effect/index.d.ts', code: OPTION_CODE });
    expect(messageIdsFor('scoped.ts', '@scope/effect')).toStrictEqual([]);
  });

  it.each(SKIPPED_OPERANDS)('%s', (_name, code) => {
    expect(countTypeReads(`${DECLARATIONS}\n${code}`)).toBe(0);
  });

  it.each(TYPED_OPERANDS)('%s', (_name, code, reads) => {
    expect(countTypeReads(`${DECLARATIONS}\n${code}`)).toBe(reads);
  });

  it('[OG-21] an operand whose syntax cannot give an Option is not typed', () => {
    expect(countTypeReads('export const f = (n: number) => (n > 1 ? -n : 2);')).toBe(0);
  });

  it('[OG-22] [regression] an identifier operand is typed', () => {
    expect(countTypeReads('export const f = (n: number) => (n ? 1 : 2);')).toBe(1);
  });

  it('[OG-23] the fix text of autoConstruct is what the rewrite writes', () => {
    const text = messagesOf('migrate-option')['autoConstruct'];
    expect(text).toContain("{ kind: 'some' as const, value: T }");
    expect(text).toContain("{ kind: 'none' as const }");
  });

  it('[OG-24] the fix text of fallbackShape names each member that it covers', () => {
    const text = messagesOf('migrate-option')['fallbackShape'];
    for (const member of COVERED_MEMBERS) expect(text, member).toContain(`\`${member}\``);
  });
});
