import ts from 'typescript';
import { describe, expect, it } from '@rstest/core';
import { callSpecOf } from '@better-effect/lint';
import type { NodeRecord } from '@better-effect/lint';
import { coreCalleeOfFile, estreeView } from '../src/repair-estree.ts';
import type { EstreeView } from '../src/repair-estree.ts';

const UNSUPPORTED = { type: 'Unsupported' };
const SPREAD = { type: 'SpreadElement' };

function parse(source: string): ts.SourceFile {
  return ts.createSourceFile('a.ts', source, ts.ScriptTarget.Latest, true);
}

/** The first argument of the first `use(...)` call in `source`, with the file it was parsed from. */
function useArgument(source: string): {
  readonly arg: ts.Expression;
  readonly file: ts.SourceFile;
} {
  const file = parse(source);
  let arg: ts.Expression | undefined;
  const visit = (node: ts.Node): void => {
    if (
      arg === undefined &&
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'use'
    ) {
      arg = node.arguments[0];
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (arg === undefined) throw new Error(`no use(...) argument in: ${source}`);
  return { arg, file };
}

function viewOf(source: string): EstreeView {
  const { arg, file } = useArgument(source);
  return estreeView(arg, file);
}

function nodeOf(source: string): NodeRecord {
  return viewOf(source).node;
}

function isNodeRecord(value: unknown): value is NodeRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The record under `key`, failing the test when there is none. */
function child(node: NodeRecord, key: string): NodeRecord {
  const value = node[key];
  if (!isNodeRecord(value)) throw new Error(`no record under ${key}`);
  return value;
}

/** The records listed under `key`, failing the test when it is not a list of records. */
function children(node: NodeRecord, key: string): readonly NodeRecord[] {
  const value = node[key];
  if (!Array.isArray(value)) throw new Error(`no list under ${key}`);
  return value.filter(isNodeRecord);
}

function nth(nodes: readonly NodeRecord[], index: number): NodeRecord {
  const found = nodes[index];
  if (found === undefined) throw new Error(`no node at ${String(index)}`);
  return found;
}

function id(name: string): NodeRecord {
  return { type: 'Identifier', name };
}

function call(callee: NodeRecord, args: readonly NodeRecord[]): NodeRecord {
  return { type: 'CallExpression', callee, arguments: args, typeArguments: undefined };
}

function member(object: NodeRecord, property: NodeRecord, computed = false): NodeRecord {
  return { type: 'MemberExpression', computed, object, property };
}

describe('estreeView: shapes the converter handles', () => {
  it('[T-1373] a bare name and a parenthesised expression (valid)', () => {
    expect(nodeOf('use(target)')).toStrictEqual(id('target'));
    expect(nodeOf('use((deliver)(target))')).toStrictEqual(call(id('deliver'), [id('target')]));
  });

  it('[T-1373] a call keeps its callee, its arguments and its type arguments (valid)', () => {
    expect(nodeOf('use(deliver(a, b))')).toStrictEqual(call(id('deliver'), [id('a'), id('b')]));
    expect(nodeOf('use(deliver(a, b))')['typeArguments']).toBeUndefined();

    const view = viewOf('use(load<Row, Boom>(id))');
    const params = children(child(view.node, 'typeArguments'), 'params');
    expect(view.node['callee']).toStrictEqual(id('load'));
    expect(view.node['arguments']).toStrictEqual([id('id')]);
    expect(params.map((param) => view.text(param))).toStrictEqual(['Row', 'Boom']);
  });

  it('[T-1373] member access by name and by index (valid)', () => {
    expect(nodeOf('use(svc.repo.load(id))')).toStrictEqual(
      call(member(member(id('svc'), id('repo')), id('load')), [id('id')]),
    );
    expect(nodeOf('use(table[key](id))')).toStrictEqual(
      call(member(id('table'), id('key'), true), [id('id')]),
    );
  });

  it('[T-1373] array literals and spreads (valid)', () => {
    expect(nodeOf('use(all([first(), ...rest]))')).toStrictEqual(
      call(id('all'), [{ type: 'ArrayExpression', elements: [call(id('first'), []), SPREAD] }]),
    );
  });

  it('[T-1373] object literals with every member kind (valid)', () => {
    const node = nodeOf(
      "use(provide(op(), { db, log: makeLog, 'q': q, 7: seven, [dynamic]: value, ...more }))",
    );
    const property = (key: NodeRecord, value: NodeRecord, flags = {}): NodeRecord => ({
      type: 'Property',
      computed: false,
      shorthand: false,
      key,
      value,
      ...flags,
    });
    expect(nth(children(node, 'arguments'), 1)).toStrictEqual({
      type: 'ObjectExpression',
      properties: [
        property(id('db'), id('db'), { shorthand: true }),
        property(id('log'), id('makeLog')),
        property({ type: 'Literal', value: 'q' }, id('q')),
        property({ type: 'Literal', value: 7 }, id('seven')),
        property(id('dynamic'), id('value'), { computed: true }),
        SPREAD,
      ],
    });
  });

  it('[T-1373] arrows with an expression body and with a block body (valid)', () => {
    const mapped = (arrow: NodeRecord): NodeRecord =>
      call(id('all'), [call(member(id('xs'), id('map')), [arrow])]);
    const expressionArrow = {
      type: 'ArrowFunctionExpression',
      body: call(id('deliver'), [id('x')]),
    };
    expect(nodeOf('use(all(xs.map((x) => deliver(x))))')).toStrictEqual(mapped(expressionArrow));
    expect(nodeOf('use(all(xs.map(async (x) => deliver(x))))')).toStrictEqual(
      mapped(expressionArrow),
    );
    expect(nodeOf('use(all(xs.map((x) => { return deliver(x); })))')).toStrictEqual(
      mapped({ type: 'ArrowFunctionExpression', body: { type: 'BlockStatement' } }),
    );
  });

  it('[T-1373] every converted node reads back as its own source text (valid)', () => {
    const view = viewOf('use(svc.load<Row>((id)))');
    const callee = child(view.node, 'callee');
    expect(view.text(view.node)).toBe('svc.load<Row>((id))');
    expect(view.text(callee)).toBe('svc.load');
    expect(view.text(child(callee, 'object'))).toBe('svc');
    expect(view.text(nth(children(child(view.node, 'typeArguments'), 'params'), 0))).toBe('Row');
    expect(view.text(nth(children(view.node, 'arguments'), 0))).toBe('id');
    expect(view.text(id('svc'))).toBe('');
  });
});

describe('coreCalleeOfFile: core callees by their import binding', () => {
  it('[T-1373] a named core import resolves to its export, aliased or not (valid)', () => {
    const coreOf = coreCalleeOfFile(
      parse(
        [
          "import { all, recover as rescue } from '@better-effect/core';",
          "import { race } from '@better-effect/kit';",
          "import { 'any' as first } from '@better-effect/core';",
        ].join('\n'),
      ),
    );
    expect(coreOf(id('all'))).toBe('all');
    expect(coreOf(id('rescue'))).toBe('recover');
    expect(coreOf(id('race'))).toBe('race');
    expect(coreOf(id('first'))).toBe('any');
    expect(coreOf(id('recover'))).toBeUndefined();
  });

  it('[T-1373] lint callSpecOf answers through the view as the lint rules do (valid)', () => {
    const header = [
      "import { all, op, recover as rescue } from '@better-effect/core';",
      'class Boom {}',
      "const deliver = (t: string) => op<{ errors: Boom }>('deliver')(async () => t);",
    ];
    const specOf = (site: string): ReturnType<typeof callSpecOf> => {
      const { arg, file } = useArgument([...header, site].join('\n'));
      const view = estreeView(arg, file);
      return callSpecOf(view.node, coreCalleeOfFile(file), view.text);
    };
    const deliverOp =
      'Op<unknown, ErrorOf<ReturnType<typeof deliver>>, Deps<ReturnType<typeof deliver>>>';
    expect(specOf('use(all(xs.map((x) => deliver(x))));')).toStrictEqual({
      error: `ErrorOf<${deliverOp}>`,
      deps: `Deps<${deliverOp}>`,
    });
    expect(specOf('use(rescue(deliver(t), { Boom: () => 0 }));')).toStrictEqual({
      error: '',
      deps: 'Deps<ReturnType<typeof deliver>>',
    });
    const migrated = 'ReturnType<ReturnType<typeof op<{ errors: Boom }>>>';
    expect(specOf("use(op<{ errors: Boom }>('step')(async () => 1));")).toStrictEqual({
      error: `ErrorOf<${migrated}>`,
      deps: `Deps<${migrated}>`,
    });
  });
});

describe('repair-estree: invalid input', () => {
  it('[T-1373] shapes outside the subset become Unsupported (invalid)', () => {
    expect(nodeOf('use(deliver?.(a))')).toStrictEqual(UNSUPPORTED);
    expect(nodeOf('use(svc?.load(a))')).toStrictEqual(call(UNSUPPORTED, [id('a')]));
    expect(nodeOf('use(svc!.load())')).toStrictEqual(call(member(UNSUPPORTED, id('load')), []));
    expect(nodeOf('use(this.load())')).toStrictEqual(call(member(UNSUPPORTED, id('load')), []));
    expect(nodeOf('use(new Client())')).toStrictEqual(UNSUPPORTED);
    expect(nodeOf('use(task as Op)')).toStrictEqual(UNSUPPORTED);
    expect(nodeOf('use(function () {})')).toStrictEqual(UNSUPPORTED);
    expect(nodeOf('use(`text`)')).toStrictEqual(UNSUPPORTED);
    expect(nodeOf("use(deliver('text'))")).toStrictEqual(call(id('deliver'), [UNSUPPORTED]));
    expect(nodeOf('use([, a])')).toStrictEqual({
      type: 'ArrayExpression',
      elements: [UNSUPPORTED, id('a')],
    });
    expect(nodeOf('use({ 2n: a, [`k`]: b, m() {} })')).toStrictEqual({
      type: 'ObjectExpression',
      properties: [
        { type: 'Property', computed: false, shorthand: false, key: UNSUPPORTED, value: id('a') },
        { type: 'Property', computed: true, shorthand: false, key: UNSUPPORTED, value: id('b') },
        { type: 'Property', computed: false, shorthand: false, key: id('m'), value: UNSUPPORTED },
      ],
    });

    const noAnswer = [
      'use(deliver?.(a))',
      'use(svc?.load(a))',
      'use(this.load())',
      'use(new Client())',
    ];
    for (const source of noAnswer) {
      const { arg, file } = useArgument(source);
      expect(callSpecOf(estreeView(arg, file).node, coreCalleeOfFile(file))).toBeUndefined();
    }
  });

  it('[T-1373] a look-alike of a core name is no core export (invalid)', () => {
    const lookAlikes = [
      'function all(xs: unknown) { return xs; }',
      "import { all } from 'effect';",
      "import { all } from '@better-effect/core/x';",
      "import type { all } from '@better-effect/core';",
      "import { type all, race } from '@better-effect/core';",
      "import all, { race } from '@better-effect/core';",
      "import '@better-effect/core';",
    ];
    for (const source of lookAlikes) {
      expect(coreCalleeOfFile(parse(source))(id('all'))).toBeUndefined();
    }

    const { arg, file } = useArgument(
      `${lookAlikes[0] ?? ''}\nconst deliver = () => 1;\nuse(all([deliver()]));`,
    );
    expect(callSpecOf(estreeView(arg, file).node, coreCalleeOfFile(file))).toStrictEqual({
      error: 'ErrorOf<ReturnType<typeof all>>',
      deps: 'Deps<ReturnType<typeof all>>',
    });
  });

  it('[T-1373] a callee that is not a named identifier record resolves to nothing (invalid)', () => {
    const coreOf = coreCalleeOfFile(parse("import { all } from '@better-effect/core';"));
    expect(coreOf(member(id('core'), id('all')))).toBeUndefined();
    expect(coreOf(undefined)).toBeUndefined();
    expect(coreOf(null)).toBeUndefined();
    expect(coreOf('all')).toBeUndefined();
    expect(coreOf({ type: 'Identifier', name: 1 })).toBeUndefined();
  });
});

describe('repair-estree: exceptional input', () => {
  it('[T-1373] empty arguments, literals and type argument lists (exceptional)', () => {
    expect(nodeOf('use(deliver())')).toStrictEqual(call(id('deliver'), []));
    expect(nodeOf('use(all([]))')).toStrictEqual(
      call(id('all'), [{ type: 'ArrayExpression', elements: [] }]),
    );
    expect(nodeOf('use(provide(op(), {}))')).toStrictEqual(
      call(id('provide'), [call(id('op'), []), { type: 'ObjectExpression', properties: [] }]),
    );
    expect(nodeOf('use(deliver<>())')).toStrictEqual({
      ...call(id('deliver'), []),
      typeArguments: { params: [] },
    });
  });

  it('[T-1373] a malformed argument is converted from what the parser recovered (exceptional)', () => {
    expect(nodeOf('use(deliver(a)')).toStrictEqual(call(id('deliver'), [id('a')]));
    expect(nodeOf('use(deliver(, b))')).toStrictEqual(call(id('deliver'), [id('b')]));
  });

  it('[T-1373] a file with no usable import declaration knows no core export (exceptional)', () => {
    const files = ['', 'const all = 1;\nuse(all);', 'import { all } from;\nuse(all);'];
    for (const source of files) {
      const coreOf = coreCalleeOfFile(parse(source));
      expect(coreOf(id('all'))).toBeUndefined();
      expect(coreOf(id('recover'))).toBeUndefined();
      expect(coreOf(id(''))).toBeUndefined();
    }
  });

  it('[T-1373] a node that never came from a source text (exceptional)', () => {
    const view = estreeView(ts.factory.createIdentifier('detached'), parse('use(target);'));
    expect(view.node).toStrictEqual(id('detached'));
    expect(view.text(view.node)).toBe('');
  });
});
