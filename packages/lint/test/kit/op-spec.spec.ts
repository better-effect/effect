/*
Feature: op spec edit helpers in the kit
  As a lint rule author
  I want the type-argument reader and the op spec edits in one kit module
  So that any rule can read type arguments and edit an op spec, and migrate-run output stays byte-identical

  Scenario: typeArgsOf reads the type arguments of a parsed call and a parsed type reference in order
    Given the parsed call `op<{ errors: Gone }, Extra>('find')` and the parsed reference `Map<Db, Log>` of `type Pair = Map<Db, Log>;`
    When typeArgsOf reads each
    Then the call gives a type literal and then a type reference, and the reference gives two type references

  Scenario: typeArgsOf reads the older typeParameters spelling and keeps only objects
    Given a hand-built record whose `typeParameters.params` holds a node, the number 7 and a plain object without a type
    When typeArgsOf reads it
    Then it returns the node and the plain object, in that order
    And with `typeArguments.params` holding one node as well, it returns only that node
    And with a `typeArguments` that has no params list, it gives the `typeParameters` result

  Scenario: typeArgsOf gives an empty list when there is nothing to read (invalid)
    Given the parsed call `op('find')`, and a record whose `typeArguments` is the string 'Gone'
    When typeArgsOf reads each
    Then each gives an empty list and nothing throws

  Scenario: memberInsertEdits inserts right after the opening brace
    Given the spec literal of `op<{ deps: Db }>('find')`
    When memberInsertEdits inserts ` errors: Gone;` into it
    Then it gives exactly one edit with an empty range just after the opening brace, and the source reads `op<{ errors: Gone; deps: Db }>('find');`
    And for the empty literal of `op<{}>('find')` the source reads `op<{ errors: Gone;}>('find');`

  Scenario: memberAppendEdits appends after the type, in parentheses only when asked
    Given the member type `Gone | Lost` of `op<{ errors: Gone | Lost }>('find')`
    When memberAppendEdits appends ` | Late` without parentheses
    Then it gives exactly one edit at the end of the type, and the member reads `errors: Gone | Lost | Late`
    And for the member type `() => Gone`, appending ` | Late` with parentheses gives `(` at the type start and then `) | Late` at the type end
    And that member reads `errors: (() => Gone) | Late`

  Scenario: specMemberEdits declares a missing member after the opening brace, parts joined by its operator
    Given the literal `{ deps: Db }` with the name errors and the parts Gone and Lost
    And the literal `{ errors: Gone }` with the name deps and the parts Db and Log
    When specMemberEdits runs on each
    Then they read `{ errors: Gone | Lost; deps: Db }` and `{ deps: Db & Log; errors: Gone }`

  Scenario: specMemberEdits appends the missing parts to an existing member with its operator
    Given `{ errors: Gone }` with the errors part Lost, and `{ deps: Db }` with the deps part Log
    When specMemberEdits runs on each
    Then they read `{ errors: Gone | Lost }` and `{ deps: Db & Log }`

  Scenario: specMemberEdits puts a loosely binding member type in parentheses before the append
    Given errors types that are a union, a conditional, a function and a constructor type, and a deps type that is a union
    When specMemberEdits adds the part Late to each
    Then each reads with the old type in parentheses: `(Gone | Lost) | Late`, `(T extends U ? Gone : Lost) | Late`, `(() => Gone) | Late`, `(new () => Gone) | Late` and `(Db | Log) & Late`

  Scenario: specMemberEdits skips a part the member text already contains, even inside a longer name (invalid)
    Given `{ errors: NotFoundError }` with the parts NotFound and Gone, and `{ errors: Gone | Lost }` with the parts Gone and Lost
    When specMemberEdits runs on each
    Then the first reads `{ errors: NotFoundError | Gone }` and the second gives no edit

  Scenario: specMemberEdits counts only an identifier key with a type annotation as the member (exceptional)
    Given `{ 'errors': Gone }` and `{ errors(): Gone }`, each with the errors part Lost
    When specMemberEdits runs on each
    Then nothing throws and they read `{ errors: Lost; 'errors': Gone }` and `{ errors: Lost; errors(): Gone }`

  Scenario: identifierName gives the name of an Identifier with a string name and undefined for anything else
    Given the records `{ type: 'Identifier', name: 'Gone' }`, `{ type: 'Identifier', name: 7 }` and `{ type: 'Literal', value: 'Gone' }`, and the values undefined, null and 'Gone'
    When identifierName of the kit AST helpers reads each
    Then it gives 'Gone' for the first and undefined for each of the others, and nothing throws (valid, invalid and exceptional)
Unit tests are generated from this BDD description.
*/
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
    expect(kinds(typeArgsOf(call.node))).toEqual(['TSTypeLiteral', 'TSTypeReference']);
    expect(kinds(typeArgsOf(reference.node))).toEqual(['TSTypeReference', 'TSTypeReference']);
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
    expect(typeArgsOf(call.node)).toEqual([]);
    expect(typeArgsOf({ typeArguments: 'Gone' })).toEqual([]);
  });
});

describe('memberInsertEdits', () => {
  it('[kit-op-spec] memberInsertEdits inserts right after the opening brace', () => {
    const filled = parsedNode("op<{ deps: Db }>('find');", 'TSTypeLiteral');
    const open = rangeOf(filled.node)[0] + 1;
    const edits = memberInsertEdits(filled.node, ' errors: Gone;');
    expect(edits).toEqual([{ range: [open, open], text: ' errors: Gone;' }]);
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
    expect(plain).toEqual([{ range: [unionEnd, unionEnd], text: ' | Late' }]);
    expect(applied(union.parsed, plain)).toBe("op<{ errors: Gone | Lost | Late }>('find');");
    const func = parsedNode("op<{ errors: () => Gone }>('find');", 'TSFunctionType');
    const [start, end] = rangeOf(func.node);
    const wrapped = memberAppendEdits(func.node, ' | Late', true);
    expect(wrapped).toEqual([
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
    expect(specEdited('errors: Gone | Lost', 'errors', ['Gone', 'Lost']).edits).toEqual([]);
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
