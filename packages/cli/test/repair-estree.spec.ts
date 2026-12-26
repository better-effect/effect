import { ok as assert } from 'node:assert/strict';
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
  assert(arg !== undefined, `no use(...) argument in: ${source}`);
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

function child(node: NodeRecord, key: string): NodeRecord {
  const value = node[key];
  assert(isNodeRecord(value), `no record under ${key}`);
  return value;
}

function children(node: NodeRecord, key: string): readonly NodeRecord[] {
  const value = node[key];
  assert(Array.isArray(value), `no list under ${key}`);
  return value.filter(isNodeRecord);
}

function nth(nodes: readonly NodeRecord[], index: number): NodeRecord {
  const found = nodes[index];
  assert(found !== undefined, `no node at ${String(index)}`);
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
    expect(nodeOf('use(target)')).toEqual(id('target'));
    expect(nodeOf('use((deliver)(target))')).toEqual(call(id('deliver'), [id('target')]));
  });

  it('[T-1373] a call keeps its callee, its arguments and its type arguments (valid)', () => {
    expect(nodeOf('use(deliver(a, b))')).toEqual(call(id('deliver'), [id('a'), id('b')]));
    expect(nodeOf('use(deliver(a, b))')['typeArguments']).toBeUndefined();

    const view = viewOf('use(load<Row, Boom>(id))');
    const params = children(child(view.node, 'typeArguments'), 'params');
    expect(view.node['callee']).toEqual(id('load'));
    expect(view.node['arguments']).toEqual([id('id')]);
    expect(params.map((param) => view.text(param))).toEqual(['Row', 'Boom']);
  });

  it('[T-1373] member access by name and by index (valid)', () => {
    expect(nodeOf('use(svc.repo.load(id))')).toEqual(
      call(member(member(id('svc'), id('repo')), id('load')), [id('id')]),
    );
    expect(nodeOf('use(table[key](id))')).toEqual(
      call(member(id('table'), id('key'), true), [id('id')]),
    );
  });

  it('[T-1373] array literals and spreads (valid)', () => {
    expect(nodeOf('use(all([first(), ...rest]))')).toEqual(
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
    expect(nth(children(node, 'arguments'), 1)).toEqual({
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
    expect(nodeOf('use(all(xs.map((x) => deliver(x))))')).toEqual(mapped(expressionArrow));
    expect(nodeOf('use(all(xs.map(async (x) => deliver(x))))')).toEqual(mapped(expressionArrow));
    expect(nodeOf('use(all(xs.map((x) => { return deliver(x); })))')).toEqual(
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
    const deliverOp = 'ReturnType<typeof deliver>';
    expect(specOf('use(all(xs.map((x) => deliver(x))));')).toEqual({
      error: `ErrorOf<${deliverOp}>`,
      deps: `Deps<${deliverOp}>`,
    });
    expect(specOf('use(rescue(deliver(t), { Boom: () => 0 }));')).toEqual({
      error: "Exclude<ErrorOf<ReturnType<typeof deliver>>, { readonly name: 'Boom' }>",
      deps: 'Deps<ReturnType<typeof deliver>>',
    });
    expect(specOf("use(op<{ errors: Boom }>('step')(async () => 1));")).toEqual({
      error: 'Boom',
      deps: '{}',
    });
  });

  it('[T-494-11] an inline op spec read through the view gives the flat parts', () => {
    const rows: readonly (readonly [string, string, string])[] = [
      ['{ errors: Boom; deps: { db: Db } }', 'Boom', '{ db: Db }'],
      ['{ errors?: Boom; deps: { db: Db } }', 'never', '{ db: Db }'],
      [`{ "errors": Boom; 'deps'?: { db: Db } }`, 'Boom', '{}'],
      ['{ deps: A | B }', 'never', '(A | B)'],
      ['{ deps: (A | B) }', 'never', '(A | B)'],
      ['{ deps: A extends B ? C : D }', 'never', '(A extends B ? C : D)'],
      ['{ deps: () => A }', 'never', '(() => A)'],
      ['{ deps: new () => A }', 'never', '(new () => A)'],
      ['{ errors: A | B }', 'A | B', '{}'],
    ];
    for (const [spec, error, deps] of rows) {
      expect(specOf(`use(op<${spec}>('n')(fn));`)).toEqual({ error, deps });
    }
    expect(specOf("use(all([op<{ deps: A | B }>('n')(fn), c]));")).toEqual({
      error: 'never | ErrorOf<typeof c>',
      deps: '(A | B) & Deps<typeof c>',
    });
  });

  it('[T-494-12] [regression] an inline op spec outside the subset keeps the nested text through the view', () => {
    for (const spec of [
      'Spec',
      "{ ['errors']: Boom }",
      '{ errors(): Boom }',
      '{ [key: string]: Boom }',
      '{ errors: Boom; "errors": Lost }',
    ]) {
      const migrated = `ReturnType<ReturnType<typeof op<${spec}>>>`;
      expect(specOf(`use(op<${spec}>('n')(fn));`)).toEqual({
        error: `ErrorOf<${migrated}>`,
        deps: `Deps<${migrated}>`,
      });
    }
  });

  it('[T-494-13] leading type operators stay grouped after another operand', () => {
    const operand = "op<{ errors: | A | B; deps: & C & D }>('n')(fn)";
    expect(specOf(`use(${operand});`)).toEqual({ error: '(| A | B)', deps: '(& C & D)' });
    const spec = specOf(`use(all([deliver(t), ${operand}]));`);
    expect(spec).toEqual({
      error: 'ErrorOf<ReturnType<typeof deliver>> | (| A | B)',
      deps: 'Deps<ReturnType<typeof deliver>> & (& C & D)',
    });
    const alias = `type S = { errors: ${String(spec?.error)}; deps: ${String(spec?.deps)} };`;
    const { diagnostics } = ts.transpileModule(alias, { reportDiagnostics: true });
    expect(diagnostics).toEqual([]);
  });

  it('[T-494-13] a leading ampersand on errors and a leading bar on deps stay grouped', () => {
    expect(specOf("use(op<{ errors: & A & B; deps: | C | D }>('n')(fn));")).toEqual({
      error: '(& A & B)',
      deps: '(| C | D)',
    });
  });
});

describe('repair-estree: invalid input', () => {
  it('[T-1373] shapes outside the subset become Unsupported (invalid)', () => {
    expect(nodeOf('use(deliver?.(a))')).toEqual(UNSUPPORTED);
    expect(nodeOf('use(svc?.load(a))')).toEqual(call(UNSUPPORTED, [id('a')]));
    expect(nodeOf('use(svc!.load())')).toEqual(call(member(UNSUPPORTED, id('load')), []));
    expect(nodeOf('use(this.load())')).toEqual(call(member(UNSUPPORTED, id('load')), []));
    expect(nodeOf('use(new Client())')).toEqual(UNSUPPORTED);
    expect(nodeOf('use(task as Op)')).toEqual(UNSUPPORTED);
    expect(nodeOf('use(function () {})')).toEqual(UNSUPPORTED);
    expect(nodeOf('use(`text`)')).toEqual(UNSUPPORTED);
    expect(nodeOf("use(deliver('text'))")).toEqual(call(id('deliver'), [UNSUPPORTED]));
    expect(nodeOf('use([, a])')).toEqual({
      type: 'ArrayExpression',
      elements: [UNSUPPORTED, id('a')],
    });
    expect(nodeOf('use({ 2n: a, [`k`]: b, m() {} })')).toEqual({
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
    expect(callSpecOf(estreeView(arg, file).node, coreCalleeOfFile(file))).toEqual({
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
    expect(nodeOf('use(deliver())')).toEqual(call(id('deliver'), []));
    expect(nodeOf('use(all([]))')).toEqual(
      call(id('all'), [{ type: 'ArrayExpression', elements: [] }]),
    );
    expect(nodeOf('use(provide(op(), {}))')).toEqual(
      call(id('provide'), [call(id('op'), []), { type: 'ObjectExpression', properties: [] }]),
    );
    expect(nodeOf('use(deliver<>())')).toEqual({
      ...call(id('deliver'), []),
      typeArguments: { params: [] },
    });
  });

  it('[T-1373] a malformed argument is converted from what the parser recovered (exceptional)', () => {
    expect(nodeOf('use(deliver(a)')).toEqual(call(id('deliver'), [id('a')]));
    expect(nodeOf('use(deliver(, b))')).toEqual(call(id('deliver'), [id('b')]));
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
    expect(view.node).toEqual(id('detached'));
    expect(view.text(view.node)).toBe('');
  });
});
