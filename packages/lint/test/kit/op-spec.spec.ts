import { describe, expect, it } from '@rstest/core';
import { asRecord, identifierName, rangeOf } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { applyEdits } from '../../src/kit/edits.ts';
import type { Edit } from '../../src/kit/edits.ts';
import {
  memberAppendEdits,
  memberInsertEdits,
  specMemberEdits,
  typeArgsOf,
} from '../../src/kit/op-spec.ts';
import { nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

function parsedNode(source: string, type: string): { parsed: Parsed; node: NodeRecord } {
  const parsed = parse(source);
  return { parsed, node: asRecord(nodeOf(parsed, type)) };
}

function applied(parsed: Parsed, edits: readonly Edit[]): string {
  return applyEdits(parsed.sourceCode, [0, parsed.text.length], edits);
}

function kinds(nodes: readonly NodeRecord[]): unknown[] {
  return nodes.map((node) => node['type']);
}

/** The edits of `specMemberEdits` on the spec literal `{ members }`, and the literal text after them. */
function specEdited(
  members: string,
  name: string,
  parts: readonly string[],
): { edits: readonly Edit[]; text: string } {
  const { parsed, node } = parsedNode(`op<{ ${members} }>('find');`, 'TSTypeLiteral');
  const edits = specMemberEdits(node, name, parts, parsed.sourceCode);
  return { edits, text: applyEdits(parsed.sourceCode, rangeOf(node), edits) };
}

describe('typeArgsOf', () => {
  it('[kit-op-spec] typeArgsOf reads the type arguments of a parsed call and a parsed type reference in order', () => {
    const call = parsedNode("op<{ errors: Gone }, Extra>('find');", 'CallExpression');
    const reference = parsedNode('type Pair = Map<Db, Log>;', 'TSTypeReference');
    expect(kinds(typeArgsOf(call.node))).toStrictEqual(['TSTypeLiteral', 'TSTypeReference']);
    expect(kinds(typeArgsOf(reference.node))).toStrictEqual(['TSTypeReference', 'TSTypeReference']);
  });

  it('[kit-op-spec] typeArgsOf reads the older typeParameters spelling and keeps only objects', () => {
    const node = { type: 'TSTypeReference' };
    const plain = { name: 'Gone' };
    const preferred = { type: 'TSTypeLiteral' };
    const typeParameters = { params: [node, 7, plain] };
    expect(typeArgsOf({ typeParameters })).toStrictEqual([node, plain]);
    expect(typeArgsOf({ typeArguments: { params: [preferred] }, typeParameters })).toStrictEqual([
      preferred,
    ]);
    expect(typeArgsOf({ typeArguments: {}, typeParameters })).toStrictEqual([node, plain]);
  });

  it('[kit-op-spec] typeArgsOf gives an empty list when there is nothing to read (invalid)', () => {
    const call = parsedNode("op('find');", 'CallExpression');
    expect(typeArgsOf(call.node)).toStrictEqual([]);
    expect(typeArgsOf({ typeArguments: 'Gone' })).toStrictEqual([]);
  });
});

describe('memberInsertEdits', () => {
  it('[kit-op-spec] memberInsertEdits inserts right after the opening brace', () => {
    const filled = parsedNode("op<{ deps: Db }>('find');", 'TSTypeLiteral');
    const open = rangeOf(filled.node)[0] + 1;
    const edits = memberInsertEdits(filled.node, ' errors: Gone;');
    expect(edits).toStrictEqual([{ range: [open, open], text: ' errors: Gone;' }]);
    expect(applied(filled.parsed, edits)).toBe("op<{ errors: Gone; deps: Db }>('find');");
    const empty = parsedNode("op<{}>('find');", 'TSTypeLiteral');
    expect(applied(empty.parsed, memberInsertEdits(empty.node, ' errors: Gone;'))).toBe(
      "op<{ errors: Gone;}>('find');",
    );
  });
});

describe('memberAppendEdits', () => {
  it('[kit-op-spec] memberAppendEdits appends after the type, in parentheses only when asked', () => {
    const union = parsedNode("op<{ errors: Gone | Lost }>('find');", 'TSUnionType');
    const [, unionEnd] = rangeOf(union.node);
    const plain = memberAppendEdits(union.node, ' | Late', false);
    expect(plain).toStrictEqual([{ range: [unionEnd, unionEnd], text: ' | Late' }]);
    expect(applied(union.parsed, plain)).toBe("op<{ errors: Gone | Lost | Late }>('find');");
    const func = parsedNode("op<{ errors: () => Gone }>('find');", 'TSFunctionType');
    const [start, end] = rangeOf(func.node);
    const wrapped = memberAppendEdits(func.node, ' | Late', true);
    expect(wrapped).toStrictEqual([
      { range: [start, start], text: '(' },
      { range: [end, end], text: ') | Late' },
    ]);
    expect(applied(func.parsed, wrapped)).toBe("op<{ errors: (() => Gone) | Late }>('find');");
  });
});

describe('specMemberEdits', () => {
  it('[kit-op-spec] specMemberEdits declares a missing member after the opening brace, parts joined by its operator', () => {
    expect(specEdited('deps: Db', 'errors', ['Gone', 'Lost']).text).toBe(
      '{ errors: Gone | Lost; deps: Db }',
    );
    expect(specEdited('errors: Gone', 'deps', ['Db', 'Log']).text).toBe(
      '{ deps: Db & Log; errors: Gone }',
    );
  });

  it('[kit-op-spec] specMemberEdits appends the missing parts to an existing member with its operator', () => {
    expect(specEdited('errors: Gone', 'errors', ['Lost']).text).toBe('{ errors: Gone | Lost }');
    expect(specEdited('deps: Db', 'deps', ['Log']).text).toBe('{ deps: Db & Log }');
  });

  it('[kit-op-spec] specMemberEdits puts a loosely binding member type in parentheses before the append', () => {
    const table = [
      ['errors: Gone | Lost', '{ errors: (Gone | Lost) | Late }'],
      ['errors: T extends U ? Gone : Lost', '{ errors: (T extends U ? Gone : Lost) | Late }'],
      ['errors: () => Gone', '{ errors: (() => Gone) | Late }'],
      ['errors: new () => Gone', '{ errors: (new () => Gone) | Late }'],
      ['deps: Db | Log', '{ deps: (Db | Log) & Late }'],
    ] as const;
    for (const [members, expected] of table) {
      const name = members.startsWith('deps') ? 'deps' : 'errors';
      expect(specEdited(members, name, ['Late']).text).toBe(expected);
    }
  });

  it('[kit-op-spec] specMemberEdits skips a part the member text already contains, even inside a longer name (invalid)', () => {
    expect(specEdited('errors: NotFoundError', 'errors', ['NotFound', 'Gone']).text).toBe(
      '{ errors: NotFoundError | Gone }',
    );
    expect(specEdited('errors: Gone | Lost', 'errors', ['Gone', 'Lost']).edits).toStrictEqual([]);
  });

  it('[kit-op-spec] specMemberEdits counts only an identifier key with a type annotation as the member (exceptional)', () => {
    expect(specEdited("'errors': Gone", 'errors', ['Lost']).text).toBe(
      "{ errors: Lost; 'errors': Gone }",
    );
    expect(specEdited('errors(): Gone', 'errors', ['Lost']).text).toBe(
      '{ errors: Lost; errors(): Gone }',
    );
  });
});

describe('identifierName', () => {
  it('[kit-op-spec] identifierName gives the name of an Identifier with a string name and undefined for anything else', () => {
    const table: readonly (readonly [unknown, string | undefined])[] = [
      [{ type: 'Identifier', name: 'Gone' }, 'Gone'],
      [{ type: 'Identifier', name: 7 }, undefined],
      [{ type: 'Literal', value: 'Gone' }, undefined],
      [undefined, undefined],
      [null, undefined],
      ['Gone', undefined],
    ];
    for (const [input, expected] of table) {
      expect(identifierName(input)).toBe(expected);
    }
  });
});
