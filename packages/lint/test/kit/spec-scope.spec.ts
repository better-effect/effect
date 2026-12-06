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
    expect(typeofRoots('ErrorOf<ReturnType<typeof svc.load>> | Deps<typeof job>')).toStrictEqual([
      'svc',
      'job',
    ]);
  });

  it('[T-1395] finds no root in a text without typeof', () => {
    expect(typeofRoots('Op<unknown, Boom, {}>')).toStrictEqual([]);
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
