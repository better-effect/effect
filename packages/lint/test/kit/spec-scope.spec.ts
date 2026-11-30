/*
Feature: scope checks for the names an op spec reads with `typeof` (T-1395)
  Source: ai-plans/bdd/lint/spec-body-local-names.feature.md
  As a migration rule author
  I want one kit answer to "is this name in scope where the op spec is written"
  So that no rule writes a spec that names a body local, a callback parameter or a shadowed import

  Scenario (valid): the roots of a type text are the names right after each `typeof`, in order
    Given `ErrorOf<ReturnType<typeof svc.load>> | Deps<typeof job>`
    Then the roots are `svc` and `job`, and a text without `typeof` has none

  Scenario (valid): a query whose roots are declared nowhere inside the site is kept
    Given the site `function* () { return yield* lookup('k'); }` and the query `ReturnType<typeof lookup>`
    Then the query is returned unchanged, and a query without `typeof` is kept too

  Scenario (invalid): a query naming a local, a parameter or a block local of the site is dropped
    Given a site that declares `job` as a local, `x` as a callback parameter and `lookup` in a nested block
    Then `typeof job`, `ReturnType<typeof x.load>` and `ReturnType<typeof lookup>` are all undefined

  Scenario (exceptional): no query stays no query
    Given an undefined query
    Then the result is undefined

  Scenario (valid): declaresWithin sees declarations at any depth
    Given `function f(a) { if (a) { var hoisted = 1; } try {} catch (caught) {} }`
    Then `a`, `hoisted` and `caught` are declared within `f`, and `other` is not

  Scenario (valid): a top-level declaration or import is a module name where it is read
    Given `import { lookup } from './deps'; const retry = 1;` and a read inside a nested arrow
    Then `lookup` and `retry` are module names there

  Scenario (invalid): a name bound on the way to the program is not a module name
    Given the same names shadowed by an arrow parameter, a body local of an enclosing function or a block local
    Then none of them is a module name at the read, and a name the module never declares is not one either

  Scenario (exceptional): without parent links nothing is proven
    Given a node that has no parent chain to a program
    Then no name is a module name there

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { asRecord } from '../../src/kit/ast.ts';
import { declaresWithin, inScopeAt, isModuleName, typeofRoots } from '../../src/kit/spec-scope.ts';
import { nodeOf, parse } from '../support/parse.ts';

/** The first node of `type` (with `text`, when given) in `source`, as a record with parent links. */
function recordOf(source: string, type: string, text?: string): NodeRecord {
  return asRecord(nodeOf(parse(source), type, text));
}

describe('typeofRoots', () => {
  it('[T-1395] lists the root after each typeof in order', () => {
    expect(typeofRoots('ErrorOf<ReturnType<typeof svc.load>> | Deps<typeof job>')).toEqual([
      'svc',
      'job',
    ]);
  });

  it('[T-1395] finds no root in a text without typeof', () => {
    expect(typeofRoots('Op<unknown, Boom, {}>')).toEqual([]);
  });
});

describe('inScopeAt', () => {
  const site = recordOf(
    [
      "import { lookup } from './deps';",
      'const program = function* () {',
      "  const job = lookup('k');",
      '  const loaded = xs.map((x) => x.load());',
      '  if (job) {',
      '    const lookup = make();',
      '  }',
      "  return yield* lookup('k');",
      '};',
    ].join('\n'),
    'FunctionExpression',
  );

  it('[T-1395] keeps a query whose roots the site does not declare', () => {
    const outside = recordOf(
      "function* g() { return yield* deliver('k'); }",
      'FunctionDeclaration',
    );
    expect(inScopeAt('ReturnType<typeof deliver>', outside)).toBe('ReturnType<typeof deliver>');
    expect(inScopeAt('Op<unknown, never, {}>', site)).toBe('Op<unknown, never, {}>');
  });

  it('[T-1395] drops a query naming a local, a callback parameter or a block local of the site (invalid)', () => {
    expect(inScopeAt('typeof job', site)).toBeUndefined();
    expect(inScopeAt('ErrorOf<ReturnType<typeof x.load>>', site)).toBeUndefined();
    expect(inScopeAt('Deps<ReturnType<typeof lookup>>', site)).toBeUndefined();
  });

  it('[T-1395] keeps no query as no query (exceptional)', () => {
    expect(inScopeAt(undefined, site)).toBeUndefined();
  });
});

describe('declaresWithin', () => {
  const fn = recordOf(
    'function f(a) { if (a) { var hoisted = 1; } try {} catch (caught) {} }',
    'FunctionDeclaration',
  );

  it('[T-1395] sees a parameter, a nested var and a catch binding', () => {
    expect(declaresWithin(fn, 'a')).toBe(true);
    expect(declaresWithin(fn, 'hoisted')).toBe(true);
    expect(declaresWithin(fn, 'caught')).toBe(true);
  });

  it('[T-1395] does not see a name the node never declares (invalid)', () => {
    expect(declaresWithin(fn, 'other')).toBe(false);
  });
});

describe('isModuleName', () => {
  const MODULE = "import { lookup } from './deps';\nconst retry = 1;\n";

  it('[T-1395] accepts a top-level import and declaration read inside a nested arrow', () => {
    const read = recordOf(`${MODULE}const f = () => () => lookup(retry);`, 'CallExpression');
    expect(isModuleName(read, 'lookup')).toBe(true);
    expect(isModuleName(read, 'retry')).toBe(true);
  });

  it('[T-1395] rejects a name bound by a parameter, an enclosing body or a block (invalid)', () => {
    const param = recordOf(`${MODULE}const f = (lookup) => lookup('k');`, 'CallExpression');
    const body = recordOf(
      `${MODULE}function g() { const retry = 2; return () => retry; }`,
      'ReturnStatement',
    );
    const block = recordOf(`${MODULE}if (x) { const lookup = 2; use(lookup); }`, 'CallExpression');
    expect(isModuleName(param, 'lookup')).toBe(false);
    expect(isModuleName(body, 'retry')).toBe(false);
    expect(isModuleName(block, 'lookup')).toBe(false);
    expect(isModuleName(param, 'undeclared')).toBe(false);
  });

  it('[T-1395] proves nothing without parent links (exceptional)', () => {
    const detached: NodeRecord = {
      type: 'CallExpression',
      callee: { type: 'Identifier', name: 'lookup' },
    };
    expect(isModuleName(detached, 'lookup')).toBe(false);
  });
});
