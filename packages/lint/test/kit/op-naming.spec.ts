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
