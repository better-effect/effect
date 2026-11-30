/*
Feature: kit/op-naming (packages/lint, src/kit/op-naming.ts)
  As an author of a migrate rule
  I want every fixer to write the op in its final SP-15 form, op<Spec>('name')(async (ctx) => ...)
  So that the name sits where the op is defined, is a plain string, and no body function has to be renamed or rewritten

  Governing rules: SP-15, DL-50, DV-37, T-18 (section 9), CK-13. The name order, first match wins: the string of a
  traced helper (Effect.fn('x')), the string of a span wrapper around the whole body (withSpan('x')), the binding the op
  is initialised to, the const holding the arrow function whose body is the op, the property key the op is the value of,
  and finally `<fileStem>_L<line>`. The shared helper lives in src/kit/op-naming.ts (moved out of migrate-combinators).

  @SP-15 @DL-50
  Scenario: the name goes into the builder call and the body stays an arrow
    Given the text op()(async ({ use }) => use(fetchRow))
    When the name "load" is written into it
    Then the text is op('load')(async ({ use }) => use(fetchRow))

  @SP-15 @DL-50
  Scenario: a spec type argument is kept
    Given the text op<{ errors: Gone }>()(async ({ fail }) => fail(new Gone()))
    When the name "gone" is written into it
    Then the text is op<{ errors: Gone }>('gone')(async ({ fail }) => fail(new Gone()))

  @SP-15 @DL-50
  Scenario: a block body is left exactly as it was
    Given an op text whose body is a block with two statements
    When a name is written into it
    Then only the empty argument list of op changes

  @SP-15 @DL-50
  Scenario: a body that uses this keeps its arrow and is named like any other
    Given the text op()(async () => this.value)
    When the name "t" is written into it
    Then the text is op('t')(async () => this.value)

  @SP-15 @DL-50
  Scenario: a derived name that the body already mentions gets the suffix Op
    Given the text op()(async () => t.read()) and the derived name "t"
    When the name is written into it
    Then the text is op('tOp')(async () => t.read())

  @SP-15 @DL-50
  Scenario: a traced-helper string is written as it is
    Given the text op()(async () => charge()) and the traced string "charge"
    When it is written verbatim
    Then the text is op('charge')(async () => charge()), with no suffix and no change of characters

  @SP-15 @DL-50 @invalid
  Scenario: quotes, backslashes and line breaks in a name are escaped
    Given the name it's a "b\c"
    When it is written into an op text
    Then the argument is a valid single-quoted string literal that reads back as the same name

  @SP-15 @DL-50 @invalid
  Scenario: a text that has no op head, or an empty name, is returned unchanged
    Given the text "run(x)" or the name ""
    When the name is written
    Then the text is returned unchanged

  @SP-15 @DL-50 @exceptional
  Scenario: a second op inside the body is not renamed
    Given an op text that already contains an unnamed op in its body
    When a name is written into it
    Then only the outer op is named

  @SP-15 @DL-50
  Scenario: the binding names an op that is a const initialiser
    Given const load = <call>
    Then the name is "load"

  @SP-15 @DL-50
  Scenario: the const that holds an arrow function whose body is the op names it
    Given const make = (n) => <call>
    Then the name is "make"

  @SP-15 @DL-50
  Scenario: the key of a property names an op that is its value
    Given { run: <call> }
    Then the name is "run", and a computed key gives no name

  @SP-15 @DL-50
  Scenario: a span wrapper around the whole body gives the name
    Given <call>.pipe(Effect.withSpan('jobs.run')) or Effect.withSpan(<call>, 'jobs.run')
    Then the name is "jobs.run", and it wins over the binding

  @SP-15 @DL-50 @invalid
  Scenario: a span wrapper whose name is not a string literal, or an empty one, gives no name
    Given Effect.withSpan(name) or Effect.withSpan('')
    Then the name falls through to the binding

  @SP-15 @DL-50
  Scenario: without any of these the name is the file stem and the line
    Given the file src/my-file.ts and a call on line 7
    Then the name is "my_file_L7"

  @SP-15 @DL-50 @exceptional
  Scenario: a file stem that starts with a digit or has other characters stays a usable name
    Given the file 2fa.test.ts and a call on line 3
    Then the name is "_2fa_test_L3"

  @SP-15 @DL-50
  Scenario: Effect.fn('x') is migrated to an op named with the string as written
    Given Effect.fn('cli.verify')(function* (n) { return n; })
    When migrate-gen runs
    Then the op is named 'cli.verify' and the parameters move to an outer arrow function

  @SP-15 @DL-50
  Scenario: a span wrapper around Effect.gen names the migrated op
    Given Effect.gen(function* () { return 1; }).pipe(Effect.withSpan('jobs.run'))
    When migrate-gen runs
    Then the call is op('jobs.run')(async () => { return 1; }) and the wrapper is left for the pipe rule

  @SP-15 @DL-50 @idempotent
  Scenario: fixed code is not fixed again
    Given the output of any migrate rule
    When the rule runs again
    Then it reports nothing and changes nothing

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { asRecord, isRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import {
  bindingNameOf,
  opNameAt,
  quoteOpName,
  siteNameOf,
  spanWrapperNameOf,
  withOpName,
} from '../../src/kit/op-naming.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { findAll, parse } from '../support/parse.ts';

/** The first call `make(...)` of the source: the node the naming helpers are asked about. */
function loadCall(source: string): { readonly call: NodeRecord; readonly text: string } {
  const parsed = parse(source);
  const [found] = findAll(parsed.program, (node) => {
    const record = asRecord(node);
    const callee = record['callee'];
    return record['type'] === 'CallExpression' && isRecord(callee) && callee['name'] === 'make';
  });
  if (found === undefined) throw new Error(`no make() call in ${source}`);
  return { call: asRecord(found), text: parsed.text };
}

/** Reads a single-quoted literal produced by `quoteOpName` back into its text. */
function unquote(literal: string): string {
  const escapes: Readonly<Record<string, string>> = { n: '\n', r: '\r' };
  return literal.slice(1, -1).replace(/\\(.)/g, (_all, char: string) => escapes[char] ?? char);
}

describe('withOpName', () => {
  it('[SP-15] the name goes into the builder call and the body stays an arrow', () => {
    expect(withOpName('op()(async ({ use }) => use(fetchRow))', 'load')).toBe(
      "op('load')(async ({ use }) => use(fetchRow))",
    );
  });

  it('[SP-15] a spec type argument is kept', () => {
    expect(withOpName('op<{ errors: Gone }>()(async ({ fail }) => fail(new Gone()))', 'gone')).toBe(
      "op<{ errors: Gone }>('gone')(async ({ fail }) => fail(new Gone()))",
    );
  });

  it('[SP-15] a block body is left exactly as it was', () => {
    const body = '{\n  const a = 1;\n  return a;\n}';
    expect(withOpName(`op()(async () => ${body})`, 'a1')).toBe(`op('a1')(async () => ${body})`);
  });

  it('[SP-15] a body that uses this keeps its arrow and is named like any other', () => {
    expect(withOpName('op()(async () => this.value)', 't')).toBe("op('t')(async () => this.value)");
  });

  it('[SP-15] a derived name that the body already mentions gets the suffix Op', () => {
    expect(withOpName('op()(async () => t.read())', 't')).toBe("op('tOp')(async () => t.read())");
    expect(withOpName('op()(async () => t.read() + tOp.x)', 't')).toBe(
      "op('tOpOp')(async () => t.read() + tOp.x)",
    );
  });

  it('[SP-15] a traced-helper string is written as it is', () => {
    expect(withOpName('op()(async () => charge())', 'charge', true)).toBe(
      "op('charge')(async () => charge())",
    );
    expect(withOpName('op()(async () => 1)', 'user.charge', true)).toBe(
      "op('user.charge')(async () => 1)",
    );
  });

  it('[SP-15] quotes, backslashes and line breaks in a name are escaped', () => {
    const name = 'it\'s a "b\\c"\nnext';
    const literal = quoteOpName(name);
    expect(literal).toBe("'it\\'s a \"b\\\\c\"\\nnext'");
    expect(unquote(literal)).toBe(name);
    expect(withOpName('op()(async () => 1)', name, true)).toBe(`op(${literal})(async () => 1)`);
  });

  it('[SP-15] a text that has no op head, or an empty name, is returned unchanged', () => {
    expect(withOpName('run(x)', 'x')).toBe('run(x)');
    expect(withOpName('op()(async () => 1)', '')).toBe('op()(async () => 1)');
    expect(withOpName('', 'x')).toBe('');
  });

  it('[SP-15] a second op inside the body is not renamed', () => {
    expect(withOpName('op()(async ({ use }) => use(op()(async () => 1)))', 'outer')).toBe(
      "op('outer')(async ({ use }) => use(op()(async () => 1)))",
    );
  });
});

describe('name sources', () => {
  it('[SP-15] the binding names an op that is a const initialiser', () => {
    const { call } = loadCall('const load = make();');
    expect(bindingNameOf(call)).toBe('load');
  });

  it('[SP-15] the const that holds an arrow function whose body is the op names it', () => {
    const { call } = loadCall('const build = (n: number) => make(n);');
    expect(bindingNameOf(call)).toBe('build');
  });

  it('[SP-15] the key of a property names an op that is its value', () => {
    expect(bindingNameOf(loadCall('const api = { run: make() };').call)).toBe('run');
    expect(bindingNameOf(loadCall("const api = { ['run']: make() };").call)).toBeUndefined();
  });

  it('[SP-15] a span wrapper around the whole body gives the name', () => {
    const piped = loadCall("const load = make().pipe(Effect.withSpan('jobs.run'));");
    expect(spanWrapperNameOf(piped.call)).toBe('jobs.run');
    expect(opNameAt(piped.call, 'src/a.ts', piped.text)).toBe('jobs.run');
    const direct = loadCall("const load = Effect.withSpan(make(), 'jobs.direct');");
    expect(spanWrapperNameOf(direct.call)).toBe('jobs.direct');
  });

  it('[SP-15] a span wrapper whose name is not a string literal, or an empty one, gives no name', () => {
    const dynamic = loadCall('const load = make().pipe(Effect.withSpan(label));');
    expect(spanWrapperNameOf(dynamic.call)).toBeUndefined();
    expect(opNameAt(dynamic.call, 'src/a.ts', dynamic.text)).toBe('load');
    const empty = loadCall("const load = Effect.withSpan(make(), '');");
    expect(spanWrapperNameOf(empty.call)).toBeUndefined();
    expect(spanWrapperNameOf(loadCall('const load = other(make());').call)).toBeUndefined();
    expect(spanWrapperNameOf(loadCall('make();').call)).toBeUndefined();
  });

  it('[SP-15] without any of these the name is the file stem and the line', () => {
    expect(siteNameOf('src/my-file.ts', 7)).toBe('my_file_L7');
    const { call, text } = loadCall('const a = 1;\nrun(make());');
    expect(opNameAt(call, 'src/sample.ts', text)).toBe('sample_L2');
  });

  it('[SP-15] a file stem that starts with a digit or has other characters stays a usable name', () => {
    expect(siteNameOf('2fa.test.ts', 3)).toBe('_2fa_test_L3');
    expect(siteNameOf('', 1)).toBe('file_L1');
  });
});

const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;

const valid: ValidCase[] = [
  {
    name: '[SP-15] fixed code is not fixed again',
    code: withHeader("const job = op('jobs.run')(async () => { return 1; });"),
  },
];

const invalid: InvalidCase[] = [
  {
    name: "[SP-15] Effect.fn('x') is migrated to an op named with the string as written",
    code: withHeader(
      "const verify = Effect.fn('cli.verify')(function* (n: number) { return n; });",
    ),
    errors: [report('autoGen')],
    output: withHeader(
      "const verify = (n: number) => op('cli.verify')(async () => { return n; });",
    ),
  },
  {
    name: '[SP-15] a span wrapper around Effect.gen names the migrated op',
    code: withHeader(
      "const job = Effect.gen(function* () { return 1; }).pipe(Effect.withSpan('jobs.run'));",
    ),
    errors: [report('autoGen')],
    output: withHeader(
      "const job = op('jobs.run')(async () => { return 1; }).pipe(Effect.withSpan('jobs.run'));",
    ),
  },
];

runRuleCases('op-naming', migrateGenRule, { valid, invalid }, { hosts: ['eslint'] });
