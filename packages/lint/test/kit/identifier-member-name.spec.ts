/*
@lint @EA-03
Feature: identifierMemberName reads only an identifier property
  As a rule author
  I want the name of a plain property read, private names left out
  So that a rule about public properties never matches a private one
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [IM-01] a plain and an optional member read give the property name
    Given the reads "a.b" and "a?.b"
    When identifierMemberName reads each
    Then both give "b"

  Scenario: [IM-02] computed, private and bare reads give undefined, while memberName still reads a private name (invalid)
    Given two computed reads, a private read and a bare identifier
    When identifierMemberName reads each
    Then each gives undefined
    And memberName gives the private name for the private read

  Scenario: [IM-03] values that are no node and a member record without a property give undefined (exceptional)
    Given undefined, null, a string and a member record without a property
    When identifierMemberName reads each
    Then each gives undefined

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { memberName } from '../../src/kit/scan.ts';
import { nodeOf, parse } from '../support/parse.ts';

type Reader = (node: unknown) => string | undefined;

const isReader = (value: unknown): value is Reader => typeof value === 'function';

async function load(): Promise<Reader> {
  const found: unknown = Reflect.get(await import('../../src/kit/scan.ts'), 'identifierMemberName');
  if (!isReader(found)) throw new Error('src/kit/scan.ts exports no identifierMemberName');
  return found;
}

const READS = "a.b; c?.b; a['b']; a[b]; bare; class Box { #b; read() { return this.#b; } }";

describe('identifierMemberName', () => {
  it('[IM-01] a plain and an optional member read give the property name', async () => {
    const identifierMemberName = await load();
    const parsed = parse(READS);
    expect(identifierMemberName(nodeOf(parsed, 'MemberExpression', 'a.b'))).toBe('b');
    expect(identifierMemberName(nodeOf(parsed, 'MemberExpression', 'c?.b'))).toBe('b');
  });

  it('[IM-02] computed, private and bare reads give undefined, while memberName still reads a private name (invalid)', async () => {
    const identifierMemberName = await load();
    const parsed = parse(READS);
    const hidden = nodeOf(parsed, 'MemberExpression', 'this.#b');
    expect(identifierMemberName(nodeOf(parsed, 'MemberExpression', "a['b']"))).toBeUndefined();
    expect(identifierMemberName(nodeOf(parsed, 'MemberExpression', 'a[b]'))).toBeUndefined();
    expect(identifierMemberName(hidden)).toBeUndefined();
    expect(identifierMemberName(nodeOf(parsed, 'Identifier', 'bare'))).toBeUndefined();
    expect(memberName(hidden)).toBe('b');
  });

  it('[IM-03] values that are no node and a member record without a property give undefined (exceptional)', async () => {
    const identifierMemberName = await load();
    for (const value of [undefined, null, 'a.b', { type: 'MemberExpression' }]) {
      expect(identifierMemberName(value)).toBeUndefined();
    }
  });
});
