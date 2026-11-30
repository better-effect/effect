/*
Feature: repair sees a `use(...)` argument in the ESTree shape lint reads (T-1373)
  As the repair stage of the migration CLI, which asks lint's `callSpecOf` what a `use` argument declares
  I want a TypeScript expression turned into the small ESTree subset `callSpecOf` reads, and core callees told apart
    from look-alikes by their import binding
  So that repair and the lint rules give the same answer, and a shape outside the subset gives no answer at all

  Background:
    Given a source text parsed by TypeScript with parent pointers
    And the argument under test is the first argument of the first `use(...)` call in that source

  @T-1373
  Scenario: a bare name and a parenthesised expression (valid)
    Given `use(target)` and `use((deliver)(target))`
    When the argument is converted
    Then `target` is an `Identifier` named `target`
    And the parentheses vanish: the callee of the second is the `Identifier` `deliver`

  @T-1373
  Scenario: a call keeps its callee, its arguments and its type arguments (valid)
    Given `use(deliver(a, b))` and `use(load<Row, Boom>(id))`
    When the arguments are converted
    Then each is a `CallExpression` with the converted callee and arguments in order
    And the call without type arguments has `typeArguments` undefined
    And the call with type arguments lists one param per type argument, and each param reads back as its source text

  @T-1373
  Scenario: member access by name and by index (valid)
    Given `use(svc.repo.load(id))` and `use(table[key](id))`
    When the arguments are converted
    Then the dotted callee is a non-computed `MemberExpression` chain `svc` → `repo` → `load`
    And the indexed callee is a computed `MemberExpression` whose property is the converted index expression

  @T-1373
  Scenario: array literals and spreads (valid)
    Given `use(all([first(), ...rest]))`
    When the argument is converted
    Then the array is an `ArrayExpression` whose elements are the converted call and a bare `SpreadElement`

  @T-1373
  Scenario: object literals with every member kind (valid)
    Given `use(provide(op(), { db, log: makeLog, 'q': q, 7: seven, [dynamic]: value, ...more }))`
    When the argument is converted
    Then the object is an `ObjectExpression` with one record per member
    And a shorthand member has `shorthand` true and the same `Identifier` as key and value
    And a named, a string and a numeric key become an `Identifier`, a `Literal` string and a `Literal` number
    And a computed key is the converted key expression with `computed` true
    And a spread member is a bare `SpreadElement`

  @T-1373
  Scenario: arrows with an expression body and with a block body (valid)
    Given `use(all(xs.map((x) => deliver(x))))`, `use(all(xs.map(async (x) => deliver(x))))` and
      `use(all(xs.map((x) => { return deliver(x); })))`
    When the arguments are converted
    Then an expression body is converted, async or not
    And a block body is a bare `BlockStatement`

  @T-1373
  Scenario: every converted node reads back as its own source text (valid)
    Given `use(svc.load<Row>((id)))`
    When the argument is converted
    Then the text of the root, the callee, the member object and the type argument is the source text of each
    And the text of the unwrapped `(id)` is `id`
    And the text of a record the view did not make is the empty string

  @T-1373
  Scenario: a named core import resolves to its export, aliased or not (valid)
    Given a file importing `all` and `recover as rescue` from `@better-effect/core`, `race` from `@better-effect/kit`,
      and `'any' as first` from `@better-effect/core`
    When callees are resolved
    Then `all` is `all`, `rescue` is `recover`, `race` is `race` and `first` is `any`
    And the name `recover` itself, which the file never binds, is no core export

  @T-1373
  Scenario: lint's `callSpecOf` answers through the view as the lint rules do (valid)
    Given core `all`, `recover as rescue` and `op` imported, an own `deliver` op
    When `callSpecOf` reads `use(all(xs.map((x) => deliver(x))))`, `use(rescue(deliver(t), { Boom: () => 0 }))`
      and `use(op<{ errors: Boom }>('step')(async () => 1))`
    Then the mapped `all` has the query of `deliver` inside an `Op<unknown, ...>` type
    And `rescue` has deps `Deps<ReturnType<typeof deliver>>`, an empty error and no `typeof rescue`
    And the migrated op call reads its spec back through the text: `ReturnType<ReturnType<typeof op<{ errors: Boom }>>>`

  @T-1373
  Scenario: shapes outside the subset become `Unsupported` (invalid)
    Given an optional call, an optional member callee, a non-null member object, a `this` member object, `new`,
      `as`, a function expression, a template literal, a string literal, an array hole, a bigint key, a computed
      template key and a method member
    When each is converted
    Then the node itself (or the part named) is a record of type `Unsupported` and nothing else
    And `callSpecOf` gives no answer for an unsupported root or an unsupported callee

  @T-1373
  Scenario: a look-alike of a core name is no core export (invalid)
    Given `all` declared by the file itself, imported from `effect`, from a core subpath, by a type-only import, as
      a type-only specifier, as a default import, or only named by a side-effect import of core
    When the callee `all` is resolved
    Then it is no core export
    And `callSpecOf` reads `use(all([deliver()]))` in the own-function file as `ReturnType<typeof all>`

  @T-1373
  Scenario: a callee that is not a named identifier record resolves to nothing (invalid)
    Given a core import of `all`
    When the resolver is asked about a `MemberExpression`, `undefined`, `null`, the string `all` and an
      `Identifier` whose name is not a string
    Then each answer is undefined

  @T-1373
  Scenario: empty arguments, literals and type argument lists (exceptional)
    Given `use(deliver())`, `use(all([]))`, `use(provide(op(), {}))` and the malformed `use(deliver<>())`
    When the arguments are converted
    Then the empty argument list, the empty array and the empty object convert to empty lists
    And the empty type argument list is a `typeArguments` record with no params

  @T-1373
  Scenario: a malformed argument is converted from what the parser recovered (exceptional)
    Given the unclosed `use(deliver(a)` and the gap `use(deliver(, b))`
    When the arguments are converted
    Then the unclosed call is still a `CallExpression` with its one argument
    And the missing argument is dropped, leaving only `b`

  @T-1373
  Scenario: a file with no usable import declaration knows no core export (exceptional)
    Given an empty file, a file with code but no imports, and a file whose core import misses its module specifier
    When callees `all`, `recover` and the empty name are resolved
    Then every answer is undefined

  @T-1373
  Scenario: a node that never came from a source text (exceptional)
    Given an identifier built by the TypeScript factory, with no position in the file
    When it is converted
    Then the record is still an `Identifier` with its name
    And its text is the empty string: there is no source text to read it from

Unit tests are generated from this BDD description.
*/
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
    expect(specOf('use(all(xs.map((x) => deliver(x))));')).toEqual({
      error: `ErrorOf<${deliverOp}>`,
      deps: `Deps<${deliverOp}>`,
    });
    expect(specOf('use(rescue(deliver(t), { Boom: () => 0 }));')).toEqual({
      error: '',
      deps: 'Deps<ReturnType<typeof deliver>>',
    });
    const migrated = 'ReturnType<ReturnType<typeof op<{ errors: Boom }>>>';
    expect(specOf("use(op<{ errors: Boom }>('step')(async () => 1));")).toEqual({
      error: `ErrorOf<${migrated}>`,
      deps: `Deps<${migrated}>`,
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
