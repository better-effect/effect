/*
@lint @EA-03 @Q18
Feature: kit readers of calls
  The readers of a call answer undefined for anything that is not the shape they name.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [CR-01] calleeOfCall gives the callee of a call only (valid, invalid, exceptional)
    Given the call nodes of "f(1)" and "a.b()", the node of "new A(1)", null and the record { type: "CallExpression" }
    When calleeOfCall reads each of them
    Then the two calls give the nodes of "f" and "a.b"
    And the other three give undefined

  Scenario: [CR-02] soleArgument gives the argument of a call that has exactly one (valid, invalid, exceptional)
    Given the calls "f(x)", "f(...x)", "f()" and "f(x, y)" and the records {} and { arguments: [null] }
    When soleArgument reads each of them
    Then the first two give the argument nodes "x" and "...x"
    And the other four give undefined

  Scenario: [CR-03] calledEffectMember names the Effect member that a call calls (valid, invalid, exceptional)
    Given "Effect.succeed(1)" with Effect imported from "effect" and "succeed(1)" with succeed imported from "effect/Effect"
    And "Layer.succeed(1)", "Effect.succeed(1)(2)", the member read "Effect.succeed" without a call and null
    When calledEffectMember reads each of them with the bindings of its file
    Then the first two give "succeed"
    And the other four give undefined

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { collectBindingsWithGlobals } from '../../src/kit/global-bindings.ts';
import { nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

type CalleeOfCall = (node: unknown) => NodeRecord | undefined;
type SoleArgument = (call: NodeRecord) => NodeRecord | undefined;
type Bindings = ReturnType<typeof collectBindingsWithGlobals>;
type CalledEffectMember = (node: unknown, bindings: Bindings) => string | undefined;

interface Readers {
  readonly calleeOfCall: CalleeOfCall;
  readonly soleArgument: SoleArgument;
  readonly calledEffectMember: CalledEffectMember;
}

async function load<Name extends keyof Readers>(name: Name): Promise<Readers[Name]> {
  const found: unknown = Reflect.get(await import('../../src/kit/call-shapes.ts'), name);
  if (typeof found !== 'function') throw new Error(`src/kit/call-shapes.ts exports no ${name}`);
  return found as Readers[Name];
}

const node = (parsed: Parsed, type: string, text: string): NodeRecord =>
  asRecord(nodeOf(parsed, type, text));

const textOf = (parsed: Parsed, found: NodeRecord | undefined): string | undefined => {
  if (found === undefined) return undefined;
  const range = found['range'] as readonly [number, number];
  return parsed.text.slice(range[0], range[1]);
};

/** What calledEffectMember answers for the node of `type` and `text` in the file `code`. */
function calledIn(
  calledEffectMember: CalledEffectMember,
  code: string,
  type: string,
  text: string,
): string | undefined {
  const parsed = parse(code);
  const bindings = collectBindingsWithGlobals(parsed.sourceCode, parsed.program);
  return calledEffectMember(node(parsed, type, text), bindings);
}

describe('kit readers of calls', () => {
  it('[CR-01] calleeOfCall gives the callee of a call only', async () => {
    const calleeOfCall = await load('calleeOfCall');
    const parsed = parse('f(1);\na.b();\nnew A(1);');
    expect(textOf(parsed, calleeOfCall(node(parsed, 'CallExpression', 'f(1)')))).toBe('f');
    expect(textOf(parsed, calleeOfCall(node(parsed, 'CallExpression', 'a.b()')))).toBe('a.b');
    expect(calleeOfCall(node(parsed, 'NewExpression', 'new A(1)'))).toBeUndefined();
    expect(calleeOfCall(null)).toBeUndefined();
    expect(calleeOfCall({ type: 'CallExpression' })).toBeUndefined();
  });

  it('[CR-02] soleArgument gives the argument of a call that has exactly one', async () => {
    const soleArgument = await load('soleArgument');
    const parsed = parse('f(x);\nf(...x);\nf();\nf(x, y);');
    const read = (text: string): string | undefined =>
      textOf(parsed, soleArgument(node(parsed, 'CallExpression', text)));
    expect(read('f(x)')).toBe('x');
    expect(read('f(...x)')).toBe('...x');
    expect(read('f()')).toBeUndefined();
    expect(read('f(x, y)')).toBeUndefined();
    expect(soleArgument({})).toBeUndefined();
    expect(soleArgument({ arguments: [null] })).toBeUndefined();
  });

  it('[CR-03] calledEffectMember names the Effect member that a call calls', async () => {
    const calledEffectMember = await load('calledEffectMember');
    const read = (code: string, type: string, text: string): string | undefined =>
      calledIn(calledEffectMember, code, type, text);
    const namespace = "import { Effect, Layer } from 'effect';\n";
    const direct = "import { succeed } from 'effect/Effect';\nsucceed(1);";
    expect(read(`${namespace}Effect.succeed(1);`, 'CallExpression', 'Effect.succeed(1)')).toBe(
      'succeed',
    );
    expect(read(direct, 'CallExpression', 'succeed(1)')).toBe('succeed');
    expect(
      read(`${namespace}Layer.succeed(1);`, 'CallExpression', 'Layer.succeed(1)'),
    ).toBeUndefined();
    expect(
      read(`${namespace}Effect.succeed(1)(2);`, 'CallExpression', 'Effect.succeed(1)(2)'),
    ).toBeUndefined();
    expect(
      read(`${namespace}Effect.succeed;`, 'MemberExpression', 'Effect.succeed'),
    ).toBeUndefined();
    expect(calledEffectMember(null, new Map())).toBeUndefined();
  });
});
