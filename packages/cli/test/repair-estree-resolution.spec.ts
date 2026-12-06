import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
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
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const UNSUPPORTED = { type: 'Unsupported' };

const TSC_ENTRY_SUFFIX = 'typescript/bin/tsc';

const TYPESCRIPT_7 = createRequire(import.meta.url).resolve('typescript-7/package.json');

const NATIVE_TSC = join(
  dirname(
    createRequire(TYPESCRIPT_7).resolve(
      `@typescript/typescript-${process.platform}-${process.arch}/package.json`,
    ),
  ),
  'lib',
  process.platform === 'win32' ? 'tsc.exe' : 'tsc',
);

const nativePorts: Ports = {
  ...realPorts,
  exec: {
    run: async (command, args, cwd) => {
      const [entry, ...rest] = args;
      return entry?.endsWith(TSC_ENTRY_SUFFIX) === true
        ? await realPorts.exec.run(NATIVE_TSC, rest, cwd)
        : await realPorts.exec.run(command, args, cwd);
    },
  },
};

function stop(message: string): never {
  return expect.unreachable(message);
}

function parse(source: string): ts.SourceFile {
  return ts.createSourceFile('a.ts', source, ts.ScriptTarget.Latest, true);
}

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

function onlyView(source: string): { readonly file: ts.SourceFile; readonly view: EstreeView } {
  const { file, views } = useViews(source);
  const [view] = views;
  if (view === undefined || views.length !== 1) return stop(`not one use(...) in: ${source}`);
  return { file, view };
}

function isNodeRecord(value: unknown): value is NodeRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function child(node: NodeRecord, key: string): NodeRecord {
  const value = node[key];
  if (!isNodeRecord(value)) return stop(`no record under ${key}`);
  return value;
}

function firstArgument(node: NodeRecord): NodeRecord {
  const value = node['arguments'];
  const first: unknown = Array.isArray(value) ? value[0] : undefined;
  if (!isNodeRecord(first)) return stop('no first argument');
  return first;
}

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
    if (view === undefined) return stop('no use(...)');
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
    if (view === undefined) return stop('no use(...)');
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
  ports: Ports = nativePorts,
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
  return async () => {
    pending ??= repair(files);
    return await pending;
  };
}

const namespaced = once({ 'src/a.ts': NAMESPACE, 'src/check.ts': NAMESPACE_CONSUMER });
const shadowing = once({ 'src/a.ts': SHADOW, 'src/check.ts': SHADOW_CONSUMER });

function scriptedCompiler(): Ports {
  const lines = MISSING.split('\n');
  const line = lines.indexOf(BROKEN_SITE) + 1;
  const column = BROKEN_SITE.indexOf('deliver.(') + 1;
  const stdout =
    `src/a.ts(${String(line)},${String(column)}): error TS2345: Argument of type ` +
    `'Op<string, Boom, { db: Db; }>' is not assignable to parameter of type ` +
    `'"use: error not declared: Boom"'.`;
  return {
    ...nativePorts,
    exec: { run: async () => await Promise.resolve({ code: 2, stdout, stderr: '' }) },
  };
}

describe('repair loop: call-site resolution end to end', () => {
  it(
    '[T-1379] repair writes the operand query for a namespace combinator (valid)',
    async () => {
      const { dir, result, text } = await namespaced();
      expect(text).toContain(
        `op<{ errors: ErrorOf<${DELIVER_QUERY}>; deps: Deps<${DELIVER_QUERY}> }>('fan_out')`,
      );
      expect(text).toContain("op<{ deps: Deps<ReturnType<typeof deliver>> }>('routed')");
      expect(text).not.toContain('typeof core.');
      expect(result.remaining).toEqual([]);
      expect(result.exitCode).toBe(0);

      const again = await repairLoop(await projectInfo(dir), nativePorts);
      expect(again.rounds).toBe(0);
      expect(again.changedFiles).toEqual([]);
      expect(await readFileText(dir, 'src/a.ts')).toBe(text);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1379] repair reads a shadowing callee as an ordinary call (invalid)',
    async () => {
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
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1379] repair writes no type text from a missing name (exceptional)',
    async () => {
      const real = await repair({ 'src/a.ts': MISSING });
      expect(real.text).toBe(MISSING);
      expect(real.result.remaining.map((diagnostic) => diagnostic.message)).toEqual([
        'Identifier expected.',
      ]);
      expect(real.result.exitCode).toBe(3);

      const scripted = await repair({ 'src/a.ts': MISSING }, scriptedCompiler(), 1);
      expect(scripted.text).toContain("op<{ errors: Boom }>('broken')");
      expect(scripted.text).not.toContain('typeof deliver.');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
