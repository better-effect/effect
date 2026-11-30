/*
Feature: repair resolves a core callee where it is called, through namespaces, and never from a missing name (T-1379)
  As the repair stage of the migration CLI, which asks lint's `callSpecOf` what a `use(...)` argument declares
  I want a core callee recognised by the binding it has at its call site: a core namespace member counts, a parameter
    or local that shadows a core import does not, and a name the parser had to make up is no name at all
  So that repair gives the lint rules' answer (or none) instead of an inert `typeof core.all`, the wrong op's spec,
    or type text that does not parse

  Background:
    Given the end-to-end cases run the repair loop over a real project with the workspace core linked
    And `deliver(t)` is an op with errors `Boom` and deps `{ db: Db }`, `Logged` an op type with errors `Bang` and
      deps `{ log: Log }`, and every enclosing op starts without a spec

  @T-1379
  Scenario: a member of a core namespace import is the core export (valid)
    Given `import * as core from '@better-effect/core'` (or `@better-effect/kit`)
    When the callee `core.all` is resolved, read from the source or built by hand
    Then it is `all`
    And `callSpecOf` reads `use(core.all([deliver()]))` through the query of `deliver`, with no `typeof core.all`

  @T-1379
  Scenario: repair writes the operand query for a namespace combinator (valid)
    Given `use(core.all(targets.map((target) => deliver(target))))` and
      `use(core.recover(deliver(target), { Boom: () => 'fallback' }))` with `op` imported by name
    When repair runs
    Then the `all` spec names the `Op<unknown, ...deliver...>` query and the `recover` spec says
      `deps: Deps<ReturnType<typeof deliver>>`
    And the text names no `typeof core.`, nothing remains, the exit code is 0 and a consumer pins errors `Boom` /
      deps `{ db: Db }` and errors `never` / deps `{ db: Db }`
    And a second repair changes nothing

  @T-1379
  Scenario: an unshadowed core import still resolves at its call site (valid)
    Given `recover as rescue` and `all` imported from core, called inside nested functions that bind other names
    When the callees are resolved at their call sites
    Then `rescue` is `recover` and `all` is `all`

  @T-1379
  Scenario: a parameter or local that shadows a core import is an ordinary function (invalid)
    Given the file imports `all` and `recover as rescue` from core and `* as core`
    And a parameter `rescue`, a local const `all`, a parameter `core`, a catch binding `all` and a nested function
      declaration `rescue` shadow them where they are called
    When the callees are resolved at their call sites
    Then none is a core export
    And a record of the same name built by hand (no call site) still has the file-level answer

  @T-1379
  Scenario: repair reads a shadowing callee as an ordinary call (invalid)
    Given `use(rescue(deliver(target), {}))` where `rescue` is a parameter returning `Logged`,
      `use(all([target]))` where `all` is a local const returning `Logged`, `use(core.all([target]))` where `core` is a
      parameter, and the unshadowed `use(all(targets.map((target) => deliver(target))))`
    When repair runs
    Then the shadowed sites get `ErrorOf/Deps<ReturnType<typeof rescue>>`, `<ReturnType<typeof all>>` and
      `<ReturnType<typeof core.all>>`, never the `deliver` query
    And the unshadowed site still gets the `deliver` query
    And nothing remains, the exit code is 0 and a consumer pins errors `Bang` / deps `{ log: Log }` for every
      shadowed site

  @T-1379
  Scenario: look-alikes of a core namespace member are not core (invalid)
    Given a computed `core['all']`, a deeper `core.x.all`, a type-only `import type * as core`, a namespace import of
      `effect`, a named (not namespace) import `core`, and a namespace member whose property is not an identifier
    When each callee is resolved
    Then each answer is undefined

  @T-1379
  Scenario: a missing name becomes `Unsupported` (exceptional)
    Given the malformed `use(f.)`, `use(core.)` and `use(deliver.(target))`
    When the arguments are converted
    Then the missing property is a record of type `Unsupported`
    And `callSpecOf` gives no answer, so no type text such as `typeof f.` is produced

  @T-1379
  Scenario: repair writes no type text from a missing name (exceptional)
    Given `use(deliver.(target))` next to a well-formed site
    When repair runs with the real compiler
    Then the file is unchanged, the syntax error remains and the exit code is 3
    When repair runs with a compiler that still reports `use: error not declared: Boom` at the malformed site
    Then the spec gets the tag `Boom` from the message and the text names no `typeof deliver.`

  @T-1379
  Scenario: a node with no position in the file keeps the file-level answer (exceptional)
    Given an identifier `rescue` built by the TypeScript factory and converted by the view
    When the callee is resolved against a file importing `recover as rescue`
    Then it is `recover`

Unit tests are generated from this BDD description.
*/
import ts from 'typescript';
import { afterAll, describe, expect, it } from '@rstest/core';
import { callSpecOf } from '@better-effect/lint';
import type { NodeRecord } from '@better-effect/lint';
import { repairLoop } from '../src/repair.ts';
import type { RepairResult } from '../src/repair.ts';
import type { Ports } from '../src/ports.ts';
import { coreCalleeOfFile, estreeView } from '../src/repair-estree.ts';
import type { EstreeView } from '../src/repair-estree.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const UNSUPPORTED = { type: 'Unsupported' };

function parse(source: string): ts.SourceFile {
  return ts.createSourceFile('a.ts', source, ts.ScriptTarget.Latest, true);
}

/** The views of the first arguments of every `use(...)` call in `source`, in source order, with the file. */
function useViews(source: string): {
  readonly file: ts.SourceFile;
  readonly views: readonly EstreeView[];
} {
  const file = parse(source);
  const views: EstreeView[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const arg = node.expression.text === 'use' ? node.arguments[0] : undefined;
      if (arg !== undefined) views.push(estreeView(arg, file));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { file, views };
}

/** The only `use(...)` argument of `source`, failing the test when there is not exactly one. */
function onlyView(source: string): { readonly file: ts.SourceFile; readonly view: EstreeView } {
  const { file, views } = useViews(source);
  const [view] = views;
  if (view === undefined || views.length !== 1) throw new Error(`not one use(...) in: ${source}`);
  return { file, view };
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

/** The first argument record of a call record. */
function firstArgument(node: NodeRecord): NodeRecord {
  const value = node['arguments'];
  const first: unknown = Array.isArray(value) ? value[0] : undefined;
  if (!isNodeRecord(first)) throw new Error('no first argument');
  return first;
}

/** The callee of the only `use(...)` argument of `source`, resolved against the same file. */
function resolvedCallee(source: string): string | undefined {
  const { file, view } = onlyView(source);
  return coreCalleeOfFile(file)(child(view.node, 'callee'));
}

function id(name: string): NodeRecord {
  return { type: 'Identifier', name };
}

function member(object: NodeRecord, property: NodeRecord): NodeRecord {
  return { type: 'MemberExpression', computed: false, object, property };
}

const DELIVER_QUERY =
  'Op<unknown, ErrorOf<ReturnType<typeof deliver>>, Deps<ReturnType<typeof deliver>>>';

describe('coreCalleeOfFile: namespace members and call-site bindings', () => {
  it('[T-1379] a member of a core namespace import is the core export (valid)', () => {
    const { file, views } = useViews(
      [
        "import * as core from '@better-effect/core';",
        "import * as kit from '@better-effect/kit';",
        'use(core.all([deliver()]));',
        'use(kit.race([deliver()]));',
      ].join('\n'),
    );
    const coreOf = coreCalleeOfFile(file);
    expect(views.map((view) => coreOf(child(view.node, 'callee')))).toEqual(['all', 'race']);
    expect(coreOf(member(id('core'), id('all')))).toBe('all');
    expect(coreOf(member(id('kit'), id('race')))).toBe('race');

    const [view] = views;
    if (view === undefined) throw new Error('no use(...)');
    const spec = callSpecOf(view.node, coreOf, view.text);
    expect(spec).toEqual({ error: `ErrorOf<${DELIVER_QUERY}>`, deps: `Deps<${DELIVER_QUERY}>` });
    expect(JSON.stringify(spec)).not.toContain('typeof core');
  });

  it('[T-1379] an unshadowed core import still resolves at its call site (valid)', () => {
    const { file, views } = useViews(
      [
        "import { all, recover as rescue } from '@better-effect/core';",
        'function outer(x: number) {',
        '  const inner = (z: string) => use(rescue(all([deliver(z)]), {}));',
        '  return [x, inner];',
        '}',
      ].join('\n'),
    );
    const coreOf = coreCalleeOfFile(file);
    const [view] = views;
    if (view === undefined) throw new Error('no use(...)');
    expect(coreOf(child(view.node, 'callee'))).toBe('recover');
    expect(coreOf(child(firstArgument(view.node), 'callee'))).toBe('all');
  });

  it('[T-1379] a parameter or local that shadows a core import is an ordinary function (invalid)', () => {
    const header = [
      "import { all, recover as rescue } from '@better-effect/core';",
      "import * as core from '@better-effect/core';",
    ];
    const shadows = [
      'function h(rescue: (a: unknown, b: object) => unknown) { use(rescue(f(), {})); }',
      'function h() { const all = (xs: unknown) => xs; use(all([f()])); }',
      'const h = (core: { all: (xs: unknown) => unknown }) => use(core.all([f()]));',
      'try { f(); } catch (all) { use(all([f()])); }',
      'function h() { use(rescue(f(), {})); function rescue(a: unknown, b: object) { return [a, b]; } }',
    ];
    for (const shadow of shadows) {
      expect(resolvedCallee([...header, shadow].join('\n'))).toBeUndefined();
    }

    const coreOf = coreCalleeOfFile(parse([...header, ...shadows].join('\n')));
    expect(coreOf(id('rescue'))).toBe('recover');
    expect(coreOf(id('all'))).toBe('all');
    expect(coreOf(member(id('core'), id('all')))).toBe('all');
  });

  it('[T-1379] look-alikes of a core namespace member are not core (invalid)', () => {
    const lookAlikes = [
      "import * as core from '@better-effect/core';\nuse(core['all']([f()]));",
      "import * as core from '@better-effect/core';\nuse(core.x.all([f()]));",
      "import type * as core from '@better-effect/core';\nuse(core.all([f()]));",
      "import * as core from 'effect';\nuse(core.all([f()]));",
      "import { core } from '@better-effect/core';\nuse(core.all([f()]));",
    ];
    for (const source of lookAlikes) {
      expect(resolvedCallee(source)).toBeUndefined();
    }
    const coreOf = coreCalleeOfFile(parse("import * as core from '@better-effect/core';"));
    expect(coreOf(member(id('core'), { type: 'Literal', value: 'all' }))).toBeUndefined();
    expect(coreOf(member(id('core'), UNSUPPORTED))).toBeUndefined();
    expect(coreOf({ ...member(id('core'), id('all')), computed: true })).toBeUndefined();
  });
});

describe('repair-estree: missing and detached nodes', () => {
  it('[T-1379] a missing name becomes Unsupported (exceptional)', () => {
    const cases = [
      { source: 'use(f.);', node: member(id('f'), UNSUPPORTED) },
      {
        source: "import * as core from '@better-effect/core';\nuse(core.);",
        node: member(id('core'), UNSUPPORTED),
      },
      {
        source: 'use(deliver.(target));',
        node: {
          type: 'CallExpression',
          callee: member(id('deliver'), UNSUPPORTED),
          arguments: [id('target')],
          typeArguments: undefined,
        },
      },
    ];
    for (const { source, node } of cases) {
      const { file, view } = onlyView(source);
      expect(view.node).toEqual(node);
      expect(callSpecOf(view.node, coreCalleeOfFile(file), view.text)).toBeUndefined();
    }
  });

  it('[T-1379] a node with no position in the file keeps the file-level answer (exceptional)', () => {
    const file = parse("import { recover as rescue } from '@better-effect/core';\nuse(target);");
    const view = estreeView(ts.factory.createIdentifier('rescue'), file);
    expect(coreCalleeOfFile(file)(view.node)).toBe('recover');
  });
});

const SHARED = [
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'export class Bang {',
  "  readonly name = 'Bang';",
  '}',
  'export interface Db {',
  '  query(sql: string): string;',
  '}',
  'export interface Log {',
  '  info(message: string): void;',
  '}',
  'export const deliver = (target: string) =>',
  "  op<{ errors: Boom; deps: { db: Db } }>('deliver')(async ({ deps }) => deps.db.query(target));",
];

const NAMESPACE = [
  "import { op } from '@better-effect/core';",
  "import * as core from '@better-effect/core';",
  ...SHARED,
  'export const fanOut = (targets: readonly string[]) =>',
  "  op('fan_out')(async ({ use }) => use(core.all(targets.map((target) => deliver(target)))));",
  'export const routed = (target: string) =>',
  "  op('routed')(async ({ use }) =>",
  "    use(core.recover(deliver(target), { Boom: () => 'fallback' })),",
  '  );',
  '',
].join('\n');

const NAMESPACE_CONSUMER = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import type { Boom, Db, fanOut, routed } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type R<F extends (...args: never[]) => unknown> = ReturnType<F>;',
  '',
  'export const fanOutErrors: Same<ErrorOf<R<typeof fanOut>>, Boom> = true;',
  'export const fanOutDeps: Same<Deps<R<typeof fanOut>>, { db: Db }> = true;',
  'export const routedErrors: Same<ErrorOf<R<typeof routed>>, never> = true;',
  'export const routedDeps: Same<Deps<R<typeof routed>>, { db: Db }> = true;',
  '',
].join('\n');

const SHADOW = [
  "import { all, op, recover as rescue } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
  "import * as core from '@better-effect/core';",
  ...SHARED,
  'export type Logged = Op<string, Bang, { log: Log }>;',
  'declare function logged(target: string): Logged;',
  'export const shadowed = (rescue: (o: unknown, h: object) => Logged, target: string) =>',
  "  op('shadowed')(async ({ use }) => use(rescue(deliver(target), {})));",
  'export const local = (target: string) => {',
  '  const all = (targets: readonly string[]): Logged => logged(targets.join());',
  "  return op('local')(async ({ use }) => use(all([target])));",
  '};',
  'export const nsShadow = (core: { all: (xs: readonly string[]) => Logged }, target: string) =>',
  "  op('ns_shadow')(async ({ use }) => use(core.all([target])));",
  'export const kept = (targets: readonly string[]) =>',
  "  op('kept')(async ({ use }) => use(all(targets.map((target) => deliver(target)))));",
  'export const unused = rescue;',
  '',
].join('\n');

const SHADOW_CONSUMER = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import type { Bang, Boom, Db, Log, kept, local, nsShadow, shadowed } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type R<F extends (...args: never[]) => unknown> = ReturnType<F>;',
  '',
  'export const shadowedErrors: Same<ErrorOf<R<typeof shadowed>>, Bang> = true;',
  'export const shadowedDeps: Same<Deps<R<typeof shadowed>>, { log: Log }> = true;',
  'export const localErrors: Same<ErrorOf<R<typeof local>>, Bang> = true;',
  'export const localDeps: Same<Deps<R<typeof local>>, { log: Log }> = true;',
  'export const nsShadowErrors: Same<ErrorOf<R<typeof nsShadow>>, Bang> = true;',
  'export const nsShadowDeps: Same<Deps<R<typeof nsShadow>>, { log: Log }> = true;',
  'export const keptErrors: Same<ErrorOf<R<typeof kept>>, Boom> = true;',
  'export const keptDeps: Same<Deps<R<typeof kept>>, { db: Db }> = true;',
  '',
].join('\n');

const BROKEN_SITE = "  op('broken')(async ({ use }) => use(deliver.(target)));";

const MISSING = [
  "import { op } from '@better-effect/core';",
  ...SHARED,
  'export const broken = (target: string) =>',
  BROKEN_SITE,
  'export const fine = (target: string) =>',
  "  op('fine')(async ({ use }) => use(deliver(target)));",
  '',
].join('\n');

interface Repaired {
  readonly dir: string;
  readonly result: RepairResult;
  readonly text: string;
}

async function repair(
  files: Readonly<Record<string, string>>,
  ports: Ports = realPorts,
  maxRounds?: number,
): Promise<Repaired> {
  const dir = await makeProject({ ...files, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core']);
  const options = maxRounds === undefined ? undefined : { maxRounds };
  const result = await repairLoop(await projectInfo(dir), ports, options);
  return { dir, result, text: await readFileText(dir, 'src/a.ts') };
}

function once(files: Readonly<Record<string, string>>): () => Promise<Repaired> {
  let pending: Promise<Repaired> | undefined;
  return () => {
    pending ??= repair(files);
    return pending;
  };
}

const namespaced = once({ 'src/a.ts': NAMESPACE, 'src/check.ts': NAMESPACE_CONSUMER });
const shadowing = once({ 'src/a.ts': SHADOW, 'src/check.ts': SHADOW_CONSUMER });

/** Real ports whose compiler reports `use: error not declared: Boom` at the malformed site of MISSING. */
function scriptedCompiler(): Ports {
  const lines = MISSING.split('\n');
  const line = lines.indexOf(BROKEN_SITE) + 1;
  const column = BROKEN_SITE.indexOf('deliver.(') + 1;
  const stdout =
    `src/a.ts(${String(line)},${String(column)}): error TS2345: Argument of type ` +
    `'Op<string, Boom, { db: Db; }>' is not assignable to parameter of type ` +
    `'"use: error not declared: Boom"'.`;
  return { ...realPorts, exec: { run: () => Promise.resolve({ code: 2, stdout, stderr: '' }) } };
}

describe('repair loop: call-site resolution end to end', () => {
  it('[T-1379] repair writes the operand query for a namespace combinator (valid)', async () => {
    const { dir, result, text } = await namespaced();
    expect(text).toContain(
      `op<{ errors: ErrorOf<${DELIVER_QUERY}>; deps: Deps<${DELIVER_QUERY}> }>('fan_out')`,
    );
    expect(text).toContain("op<{ deps: Deps<ReturnType<typeof deliver>> }>('routed')");
    expect(text).not.toContain('typeof core.');
    expect(result.remaining).toEqual([]);
    expect(result.exitCode).toBe(0);

    const again = await repairLoop(await projectInfo(dir), realPorts);
    expect(again.rounds).toBe(0);
    expect(again.changedFiles).toEqual([]);
    expect(await readFileText(dir, 'src/a.ts')).toBe(text);
  });

  it('[T-1379] repair reads a shadowing callee as an ordinary call (invalid)', async () => {
    const { result, text } = await shadowing();
    const ordinary = (callee: string): string =>
      `op<{ errors: ErrorOf<ReturnType<typeof ${callee}>>; deps: Deps<ReturnType<typeof ${callee}>> }>`;
    expect(text).toContain(`${ordinary('rescue')}('shadowed')`);
    expect(text).toContain(`${ordinary('all')}('local')`);
    expect(text).toContain(`${ordinary('core.all')}('ns_shadow')`);
    expect(text).toContain(
      `op<{ errors: ErrorOf<${DELIVER_QUERY}>; deps: Deps<${DELIVER_QUERY}> }>('kept')`,
    );
    expect(result.remaining).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[T-1379] repair writes no type text from a missing name (exceptional)', async () => {
    const real = await repair({ 'src/a.ts': MISSING });
    expect(real.text).toBe(MISSING);
    expect(real.result.remaining.map((diagnostic) => diagnostic.message)).toEqual([
      'Identifier expected.',
    ]);
    expect(real.result.exitCode).toBe(3);

    const scripted = await repair({ 'src/a.ts': MISSING }, scriptedCompiler(), 1);
    expect(scripted.text).toContain("op<{ errors: Boom }>('broken')");
    expect(scripted.text).not.toContain('typeof deliver.');
  });
});
