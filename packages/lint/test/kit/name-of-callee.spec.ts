import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import { calleeName, nameOfCallee } from '../../src/kit/options.ts';
import { findAll, nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

const calleeOf = (parsed: Parsed, call: string): unknown =>
  asRecord(nodeOf(parsed, 'CallExpression', call))['callee'];

const CALLS = "f(); a.b(); a['b'](); make()(); class Box { #a() {} run() { this.#a(); } }";

describe('nameOfCallee', () => {
  it('[NC-01] a plain call and a member call give the called name', () => {
    const parsed = parse(CALLS);
    expect(nameOfCallee(calleeOf(parsed, 'f()'))).toBe('f');
    expect(nameOfCallee(calleeOf(parsed, 'a.b()'))).toBe('b');
  });

  it('[NC-02] a computed member, a call result and a private method give undefined (invalid)', () => {
    const parsed = parse(CALLS);
    for (const call of ["a['b']()", 'make()()', 'this.#a()']) {
      expect(nameOfCallee(calleeOf(parsed, call)), call).toBeUndefined();
    }
  });

  it('[NC-03] values that are no node give undefined, and parsed calls agree with calleeName (exceptional)', () => {
    for (const value of [undefined, null, 'f', {}]) {
      expect(nameOfCallee(value)).toBeUndefined();
    }
    const calls = findAll(
      parse(CALLS).program,
      (node) => asRecord(node)['type'] === 'CallExpression',
    );
    expect(calls.map((call) => nameOfCallee(asRecord(call)['callee']))).toStrictEqual(
      calls.map((call) => calleeName(asRecord(call))),
    );
  });
});
