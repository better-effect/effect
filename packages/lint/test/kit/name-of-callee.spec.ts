/*
@lint @EA-03
Feature: nameOfCallee gives the name a callee goes by
  As a rule author
  I want the name of a callee from one place
  So that a rule that holds a callee reads it as one that holds the call
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [NC-01] a plain call and a member call give the called name
    Given the callees of "f()" and "a.b()"
    When nameOfCallee reads each
    Then they give "f" and "b"

  Scenario: [NC-02] a computed member, a call result and a private method give undefined (invalid)
    Given the callees of a computed member call, of a call of a call result and of a private method call
    When nameOfCallee reads each
    Then each gives undefined

  Scenario: [NC-03] values that are no node give undefined, and parsed calls agree with calleeName (exceptional)
    Given undefined, null, a string and an empty record, and every call of a parsed file
    When nameOfCallee reads the values and the callee of each call
    Then the values give undefined
    And each callee gives what calleeName gives for its call

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import { calleeName } from '../../src/kit/options.ts';
import { findAll, nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

type Reader = (callee: unknown) => string | undefined;

const isReader = (value: unknown): value is Reader => typeof value === 'function';

async function load(): Promise<Reader> {
  const found: unknown = Reflect.get(await import('../../src/kit/options.ts'), 'nameOfCallee');
  if (!isReader(found)) throw new Error('src/kit/options.ts exports no nameOfCallee');
  return found;
}

const calleeOf = (parsed: Parsed, call: string): unknown =>
  asRecord(nodeOf(parsed, 'CallExpression', call))['callee'];

const CALLS = "f(); a.b(); a['b'](); make()(); class Box { #a() {} run() { this.#a(); } }";

describe('nameOfCallee', () => {
  it('[NC-01] a plain call and a member call give the called name', async () => {
    const nameOfCallee = await load();
    const parsed = parse(CALLS);
    expect(nameOfCallee(calleeOf(parsed, 'f()'))).toBe('f');
    expect(nameOfCallee(calleeOf(parsed, 'a.b()'))).toBe('b');
  });

  it('[NC-02] a computed member, a call result and a private method give undefined (invalid)', async () => {
    const nameOfCallee = await load();
    const parsed = parse(CALLS);
    for (const call of ["a['b']()", 'make()()', 'this.#a()']) {
      expect(nameOfCallee(calleeOf(parsed, call)), call).toBeUndefined();
    }
  });

  it('[NC-03] values that are no node give undefined, and parsed calls agree with calleeName (exceptional)', async () => {
    const nameOfCallee = await load();
    for (const value of [undefined, null, 'f', {}]) {
      expect(nameOfCallee(value)).toBeUndefined();
    }
    const calls = findAll(
      parse(CALLS).program,
      (node) => asRecord(node)['type'] === 'CallExpression',
    );
    expect(calls.map((call) => nameOfCallee(asRecord(call)['callee']))).toEqual(
      calls.map((call) => calleeName(asRecord(call))),
    );
  });
});
