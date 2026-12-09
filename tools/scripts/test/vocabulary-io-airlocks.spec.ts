import { panic, unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { compileRegExp, checkVocabulary, readJson } from '../airlocks/vocabulary-io.ts';
import {
  forEachChild,
  isClassDeclaration,
  isFunctionDeclaration,
  isIdentifier,
  isInterfaceDeclaration,
  isObjectLiteralExpression,
  isStringLiteral,
  isTypeAliasDeclaration,
  isVariableDeclaration,
  parseTsxSource,
} from '../airlocks/vocabulary-ts.ts';
import { parseVocabulary, VocabularyError } from '../vocabulary-check.ts';

interface GuardCase {
  readonly name: string;
  readonly guard: (node: ts.Node) => boolean;
  readonly reference: (node: ts.Node) => boolean;
  readonly kind: ts.SyntaxKind;
}

const SNIPPET =
  "'text'; class Box {} const value = 1; type Alias = string; const record = {}; interface Shape {} function run() {}";
const NOT_JSON = '{ not json';
const NOT_PATTERN = '(';
const UNICODE_PATTERN = '^\\p{L}+$';
const JSX_SNIPPET = 'const view = <br />;';
const BROKEN_SNIPPET = 'const =';

const GUARDS: readonly GuardCase[] = [
  {
    name: 'isStringLiteral',
    guard: isStringLiteral,
    reference: ts.isStringLiteral,
    kind: ts.SyntaxKind.StringLiteral,
  },
  {
    name: 'isClassDeclaration',
    guard: isClassDeclaration,
    reference: ts.isClassDeclaration,
    kind: ts.SyntaxKind.ClassDeclaration,
  },
  {
    name: 'isVariableDeclaration',
    guard: isVariableDeclaration,
    reference: ts.isVariableDeclaration,
    kind: ts.SyntaxKind.VariableDeclaration,
  },
  {
    name: 'isTypeAliasDeclaration',
    guard: isTypeAliasDeclaration,
    reference: ts.isTypeAliasDeclaration,
    kind: ts.SyntaxKind.TypeAliasDeclaration,
  },
  {
    name: 'isObjectLiteralExpression',
    guard: isObjectLiteralExpression,
    reference: ts.isObjectLiteralExpression,
    kind: ts.SyntaxKind.ObjectLiteralExpression,
  },
  {
    name: 'isInterfaceDeclaration',
    guard: isInterfaceDeclaration,
    reference: ts.isInterfaceDeclaration,
    kind: ts.SyntaxKind.InterfaceDeclaration,
  },
  {
    name: 'isIdentifier',
    guard: isIdentifier,
    reference: ts.isIdentifier,
    kind: ts.SyntaxKind.Identifier,
  },
  {
    name: 'isFunctionDeclaration',
    guard: isFunctionDeclaration,
    reference: ts.isFunctionDeclaration,
    kind: ts.SyntaxKind.FunctionDeclaration,
  },
];

function descendants(node: ts.Node): readonly ts.Node[] {
  return [node, ...node.getChildren().flatMap(descendants)];
}

function nodeOfKind(source: ts.SourceFile, kind: ts.SyntaxKind): ts.Node {
  return (
    descendants(source).find((node) => node.kind === kind) ??
    unreachable(`the snippet has no node of kind ${ts.SyntaxKind[kind]}`)
  );
}

function failureOf<A, E>(result: Result<A, E>): E | undefined {
  return result.kind === 'failure' ? result.error : undefined;
}

describe('vocabulary io airlocks', () => {
  it('[V-24] readJson gives ok with the parsed value for valid JSON (valid)', () => {
    expect(readJson('{"entries":[1,2],"version":1}')).toStrictEqual({
      kind: 'ok',
      value: { entries: [1, 2], version: 1 },
    });
  });

  it('[V-25] readJson gives a failure that holds the SyntaxError for text that is not JSON (invalid)', () => {
    const result = readJson(NOT_JSON);
    const error = failureOf(result);
    expect(result.kind).toBe('failure');
    expect(error).toBeInstanceOf(SyntaxError);
    expect(error?.message).toMatch(/JSON/u);
  });

  it('[V-26] readJson of an empty string is a failure, not a defect (exceptional)', () => {
    const result = readJson('');
    expect(result.kind).toBe('failure');
    expect(failureOf(result)).toBeInstanceOf(SyntaxError);
  });

  it('[V-27] compileRegExp gives ok with a unicode pattern for a valid source (valid)', () => {
    const result = compileRegExp(UNICODE_PATTERN);
    expect(result.kind).toBe('ok');
    const pattern = result.kind === 'ok' ? result.value : undefined;
    expect(pattern?.flags).toBe('u');
    expect(pattern?.source).toBe(UNICODE_PATTERN);
    expect(pattern?.test('ünïcode')).toBe(true);
    expect(pattern?.test('a1')).toBe(false);
  });

  it('[V-28] compileRegExp gives a failure holding the SyntaxError for an invalid source (invalid)', () => {
    const result = compileRegExp(NOT_PATTERN);
    const error = failureOf(result);
    expect(result.kind).toBe('failure');
    expect(error).toBeInstanceOf(SyntaxError);
    expect(error?.message).toMatch(/regular expression/iu);
  });

  it('[V-29] checkVocabulary gives ok with the exit code the run returns (valid)', () => {
    expect(checkVocabulary(() => 0)).toStrictEqual({ kind: 'ok', value: 0 });
    expect(checkVocabulary(() => 1)).toStrictEqual({ kind: 'ok', value: 1 });
  });

  it('[V-30] checkVocabulary gives a failure holding a VocabularyError the run throws (invalid)', () => {
    const result = checkVocabulary(() => parseVocabulary(NOT_JSON).entries.length);
    const error = failureOf(result);
    expect(result.kind).toBe('failure');
    expect(error).toBeInstanceOf(VocabularyError);
    expect(error?.name).toBe('VocabularyError');
    expect(error?.message).toMatch(/is not valid JSON/u);
  });

  it('[V-31] checkVocabulary gives a defect holding any other error the run throws, and never a failure (exceptional)', () => {
    const result = checkVocabulary(() => unreachable('boom'));
    expect(result.kind).toBe('defect');
    const defect = result.kind === 'defect' ? result.defect : undefined;
    expect(defect).toBeInstanceOf(Error);
    expect(defect instanceof Error ? defect.message : '').toBe('unreachable: boom');
    expect(defect).not.toBeInstanceOf(VocabularyError);
  });

  it('[ACL-51] checkVocabulary rethrows nothing: a defect is the same object the run threw (exceptional)', () => {
    const thrown = new RangeError('same object');
    const result = checkVocabulary(() => panic(thrown));
    expect(result.kind).toBe('defect');
    expect(result.kind === 'defect' ? result.defect : undefined).toBe(thrown);
  });
});

describe('vocabulary typescript guards', () => {
  const source = parseTsxSource('snippet.ts', SNIPPET);
  const samples: readonly ts.Node[] = [
    ...GUARDS.map(({ kind }) => nodeOfKind(source, kind)),
    nodeOfKind(source, ts.SyntaxKind.NumericLiteral),
    nodeOfKind(source, ts.SyntaxKind.ConstKeyword),
  ];

  for (const { name, guard, reference, kind } of GUARDS) {
    it(`[V-32] ${name} answers like the typescript package for a matching and a non-matching node (valid and invalid)`, () => {
      expect(guard(nodeOfKind(source, kind))).toBe(true);
      for (const sample of samples) {
        expect(guard(sample)).toBe(reference(sample));
      }
      expect(guard(nodeOfKind(source, ts.SyntaxKind.NumericLiteral))).toBe(false);
    });
  }

  it('[V-32] [regression] forEachChild hands each child to the visitor in order and returns what the visitor returns (valid)', () => {
    const seen: ts.SyntaxKind[] = [];
    const result = forEachChild<string>(source, (child) => {
      seen.push(child.kind);
      return undefined;
    });
    expect(result).toBeUndefined();
    expect(seen).toStrictEqual([
      ts.SyntaxKind.ExpressionStatement,
      ts.SyntaxKind.ClassDeclaration,
      ts.SyntaxKind.VariableStatement,
      ts.SyntaxKind.TypeAliasDeclaration,
      ts.SyntaxKind.VariableStatement,
      ts.SyntaxKind.InterfaceDeclaration,
      ts.SyntaxKind.FunctionDeclaration,
      ts.SyntaxKind.EndOfFileToken,
    ]);
  });

  it('[V-32] forEachChild stops at the first child the visitor answers for (exceptional)', () => {
    const visited: number[] = [];
    const result = forEachChild(nodeOfKind(source, ts.SyntaxKind.ClassDeclaration), (child) => {
      visited.push(child.kind);
      return isIdentifier(child) ? child.text : undefined;
    });
    expect(result).toBe('Box');
    expect(visited.at(-1)).toBe(ts.SyntaxKind.Identifier);
  });

  it('[V-41] [regression] parseTsxSource parses TSX with parent links (valid and invalid)', () => {
    const parsed = parseTsxSource('view.ts', JSX_SNIPPET);
    const element = nodeOfKind(parsed, ts.SyntaxKind.JsxSelfClosingElement);
    expect(element.parent.kind).toBe(ts.SyntaxKind.VariableDeclaration);
    expect(parseTsxSource('broken.tsx', BROKEN_SNIPPET).kind).toBe(ts.SyntaxKind.SourceFile);
  });
});
