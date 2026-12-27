import { cwd } from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { rowOf } from '../../src/catalogue.ts';
import { unwrapAtEdgesRule } from '../../src/rules/unwrap-at-edges.ts';
import type { RuleOptions } from '../../src/types.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { makeProjects, removeProjects } from '../support/airlock-projects.ts';
import { reportAt, reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { optionsError } from '../support/options.ts';

const NAME = 'unwrap-at-edges';
const OUTSIDE = 'unwrapOutsideEdge';
const IN_OP = 'unwrapInOp';
const UNREADABLE = 'borderConfigUnreadable';
const DEFAULT_BORDERS = 'src/airlocks';
const FILE = 'src/policy.ts';
const OP_FILE = 'src/f.ts';
const ANY: unknown[] = [{ anywhere: true }];
const REPO_MODULES: unknown[] = [
  { anywhere: true, unwrapModules: ['packages/core/src/result', 'packages/core/src/index'] },
];
const KERNEL: unknown[] = [{ anywhere: true, allowDirs: ['packages/kernel'] }];
const GATEWAYS: unknown[] = [{ anywhere: true, airlockDirs: ['src/gateways'] }];

const projects = makeProjects();

afterAll(() => {
  removeProjects(projects);
});

const lines = (...rows: readonly string[]): string => rows.join('\n');
const CORE = "import { unwrap } from '@better-effect/core';";
const NAMESPACE = "import * as be from '@better-effect/core';";
const OP_IMPORT = "import { op, run, unwrap } from '@better-effect/core';";
const CALL = 'export const delay = unwrap(check(1));';
const TOP = lines(CORE, CALL);
const topFrom = (specifier: string): string =>
  lines(`import { unwrap } from '${specifier}';`, CALL);
const bareFrom = (specifier: string): string =>
  lines(`import { unwrap } from '${specifier}';`, 'unwrap(1);');
const OP_CALL = 'unwrap(await run(g(), {}))';
const withUse = lines(OP_IMPORT, `export const f = op()(async ({ use }) => ${OP_CALL});`);

const BEHAVIOURS = {
  'UE-01': 'a top-level call outside a border folder is reported',
  'UE-02': 'a spec, a path that leaves a border and the kernel without allowDirs are reported',
  'UE-03': 'a call in a border folder or an allowed folder is fine',
  'UE-04': 'airlockDirs adds border folders to the detected one',
  'UE-05': 'a renamed import, a namespace member and a const alias are followed',
  'UE-06': 'the unwrap of core imported by a relative path is judged',
  'UE-07': 'what is not a call of the unwrap of core is not judged',
  'UE-08': 'inside an op the report offers use, and a border folder is not judged',
  'UE-09': 'without anywhere a top-level call is not judged',
  'UE-13': 'use is offered only while the names it writes still mean the op context',
  'UE-14': 'use is offered only when the rewrite drops nothing the call says',
  'UE-15': 'use is offered only where the new text binds the same way',
  'UE-16': 'a project whose configuration cannot be read is reported with the reason',
  'UE-17': 'without anywhere an unreadable configuration changes nothing',
  'UE-27': 'inside an op an unreadable configuration is reported in place of the op report',
  'UE-28': 'a forwarder of unwrap outside a border folder is reported',
} as const;

type Behaviour = keyof typeof BEHAVIOURS;

const shown = (filename: string): string =>
  filename.startsWith(projects.root) ? projects.labelOf(filename) : filename;

const title = (id: Behaviour, validity: string, filename: string, code: string): string =>
  `[${id}] ${BEHAVIOURS[id]} (${validity}), ${shown(filename)}: ${code.split('\n').slice(1).join(' ')}`;

const allowed = (
  id: Behaviour,
  filename: string,
  code: string,
  options: unknown[] = ANY,
): ValidCase => ({ name: title(id, 'valid', filename, code), filename, code, options });

const reported = (
  id: Behaviour,
  filename: string,
  code: string,
  errors: InvalidCase['errors'],
  options: unknown[] = ANY,
): InvalidCase => ({
  name: title(id, 'invalid', filename, code),
  filename,
  code,
  errors,
  options,
});

const pinned = (id: Behaviour, entry: InvalidCase, what: string): InvalidCase => ({
  ...entry,
  name: `[${id}][regression] ${what} (invalid)`,
});

const outside = (line: number, column: number, borders: string = DEFAULT_BORDERS) =>
  reportAt(OUTSIDE, line, column, { borders });

const withheld = (id: Behaviour, ...rows: readonly string[]): InvalidCase =>
  reported(id, OP_FILE, lines(OP_IMPORT, ...rows), [reportWithSuggestions(IN_OP, [])]);

const offered = (
  id: Behaviour,
  written: string,
  replacement: string,
  ...rows: readonly string[]
): InvalidCase => {
  const code = lines(OP_IMPORT, ...rows);
  const output = code.replace(written, replacement);
  return reported(id, OP_FILE, code, [
    reportWithSuggestions(IN_OP, [{ messageId: 'useUse', output }]),
  ]);
};

const arrow = (body: string): string => `export const f = op()(async ({ use }) => ${body});`;
const block = (...body: readonly string[]): readonly string[] => [
  'export const f = op()(async ({ use }) => {',
  ...body,
  '});',
];
const context = (...body: readonly string[]): readonly string[] => [
  'export const f = op()(async (ctx) => {',
  ...body,
  '});',
];
const RETURNED = `return ${OP_CALL};`;
const ALIAS = 'const close = unwrap;';

const valid: readonly ValidCase[] = [
  allowed('UE-03', 'src/airlocks/arguments.ts', TOP),
  allowed('UE-03', projects.at('nx', 'src/airlocks/a/b.ts'), TOP),
  allowed('UE-03', 'packages/kernel/src/a.ts', topFrom('@better-effect/kernel'), KERNEL),
  allowed('UE-04', 'src/gateways/a.ts', TOP, GATEWAYS),
  allowed('UE-04', 'src/airlocks/a.ts', TOP, GATEWAYS),
  allowed(
    'UE-07',
    FILE,
    lines('', 'function unwrap(x: number): number {', '  return x;', '}', 'unwrap(1);'),
  ),
  allowed('UE-07', FILE, topFrom('other-lib')),
  allowed(
    'UE-07',
    FILE,
    lines(CORE, 'export const f = (unwrap: (n: number) => number): number => unwrap(1);'),
  ),
  allowed(
    'UE-07',
    FILE,
    lines(
      "import type { unwrap } from '@better-effect/core';",
      'declare const f: typeof unwrap;',
      'export const y = f;',
    ),
  ),
  allowed('UE-07', 'packages/cache/src/policy.ts', topFrom('./result.ts')),
  allowed('UE-08', 'src/airlocks/f.ts', withUse),
  {
    name: `[UE-09][regression] ${BEHAVIOURS['UE-09']} (valid), no options`,
    filename: FILE,
    code: TOP,
  },
  allowed('UE-09', FILE, TOP, [{ anywhere: false }]),
  {
    name: `[UE-17][regression] ${BEHAVIOURS['UE-17']} (valid), a broken project with no options`,
    filename: projects.at('broken', 'src/x.ts'),
    code: TOP,
  },
];

const OFFERED_AT: ExpectedReport = {
  ...reportAt(IN_OP, 2, 42),
  suggestions: [{ messageId: 'useUse', output: withUse.replace(OP_CALL, 'await use(g())') }],
};

const AIRLOCK_AT: ExpectedReport = {
  ...reportAt('unwrapInAirlock', 4, 40, { door: 'airlock' }),
  suggestions: [],
};
const AIRLOCK_CALL = lines(
  "import { airlock, op, run, unwrap } from '@better-effect/core';",
  'const job = op()(async () => 1);',
  "const guard = airlock({ classify: () => 'defect' });",
  'export const value = guard(async () => unwrap(await run(job, {})));',
);

const places: readonly InvalidCase[] = [
  reported('UE-01', FILE, TOP, [outside(2, 22)]),
  pinned(
    'UE-28',
    reported('UE-28', FILE, lines(CORE, 'export const open = (result: R) => unwrap(result);'), [
      outside(2, 36),
    ]),
    BEHAVIOURS['UE-28'],
  ),
  reported('UE-02', 'test/policy.spec.ts', TOP, [outside(2, 22)]),
  reported('UE-02', 'test/airlocks/policy.spec.ts', TOP, [outside(2, 22)]),
  reported('UE-02', 'src/airlocks/../policy.ts', TOP, [outside(2, 22)]),
  reported('UE-02', 'packages/kernel/src/a.ts', TOP, [outside(2, 22)]),
  reported(
    'UE-04',
    'src/other/a.ts',
    TOP,
    [outside(2, 22, 'src/airlocks, src/gateways')],
    GATEWAYS,
  ),
  reported('UE-16', projects.at('broken', 'src/x.ts'), TOP, [reportAt(UNREADABLE, 2, 22)]),
  reported('UE-16', projects.at('unreadable', 'src/x.ts'), TOP, [reportAt(UNREADABLE, 2, 22)]),
  pinned(
    'UE-27',
    reported('UE-27', projects.at('broken', 'src/x.ts'), withUse, [reportAt(UNREADABLE, 2, 42)]),
    'a call inside an op of a broken project',
  ),
  reported(
    'UE-05',
    FILE,
    lines(
      "import { unwrap as open } from '@better-effect/kernel';",
      'export const delay = open(check(1));',
    ),
    [outside(2, 22)],
  ),
  reported('UE-05', FILE, lines(NAMESPACE, 'export const delay = be.unwrap(check(1));'), [
    outside(2, 22),
  ]),
  reported(
    'UE-05',
    FILE,
    lines(CORE, 'const open = unwrap;', 'export const delay = open(check(1));'),
    [outside(3, 22)],
  ),
  pinned(
    'UE-05',
    reported(
      'UE-05',
      FILE,
      lines(NAMESPACE, 'const { unwrap: open } = be;', 'export const delay = open(check(1));'),
      [outside(3, 22)],
    ),
    'unwrap destructured from a core namespace import is reported outside an edge',
  ),
  reported(
    'UE-06',
    'packages/core/test/a.spec.ts',
    bareFrom('../src/index.ts'),
    [outside(2, 1)],
    REPO_MODULES,
  ),
  reported(
    'UE-06',
    'packages/core/src/scope.ts',
    bareFrom('./result.ts'),
    [outside(2, 1)],
    REPO_MODULES,
  ),
  reported('UE-08', OP_FILE, withUse, [OFFERED_AT]),
  {
    ...reported('UE-08', FILE, AIRLOCK_CALL, [AIRLOCK_AT]),
    name: '[UE-08] unwrap inside an airlock callback is reported with no suggestion (invalid)',
  },
];

const names: readonly InvalidCase[] = [
  withheld(
    'UE-13',
    ALIAS,
    ...block(
      '  const run = async (x: unknown, y: unknown) => x;',
      '  return close(await run(g(), {}));',
    ),
  ),
  withheld('UE-13', arrow(`[1].map(async (run) => ${OP_CALL})`)),
  withheld('UE-13', ...block(`  { const use = other; ${RETURNED} }`)),
  withheld(
    'UE-13',
    `export const f = op()(async (ctx) => [other].map(async (ctx) => ${OP_CALL}));`,
  ),
  offered(
    'UE-13',
    'close(await run(g(), {}))',
    'await ctx.use(g())',
    ALIAS,
    'export const f = op()(async (ctx) => close(await run(g(), {})));',
  ),
  withheld('UE-13', ...block('  use = other;', `  ${RETURNED}`)),
  withheld('UE-13', ...context(`  const v = ${OP_CALL};`, '  ctx = other;', '  return v;')),
  withheld('UE-13', ...block('  ({ use } = other);', `  ${RETURNED}`)),
  withheld('UE-13', `export const f = op()(async ({ use } = fallback) => ${OP_CALL});`),
  withheld('UE-13', ...context('  ctx.use = other;', `  ${RETURNED}`)),
  withheld('UE-13', ...context(`  const v = ${OP_CALL};`, '  ctx.use = other;', '  return v;')),
  withheld('UE-13', ...context("  ctx['use'] = other;", `  ${RETURNED}`)),
  withheld('UE-13', ...context('  const alias = ctx;', '  alias.use = other;', `  ${RETURNED}`)),
  withheld('UE-13', ...context('  Object.assign(ctx, { use: other });', `  ${RETURNED}`)),
  withheld('UE-13', ...context('  ({ use: ctx.use } = other);', `  ${RETURNED}`)),
  offered(
    'UE-13',
    OP_CALL,
    'await ctx.use(g())',
    ...context('  await ctx.use(h());', '  log(ctx.signal);', `  ${RETURNED}`),
  ),
];

const DROPPING: readonly string[] = [
  'unwrap(await run(g(), readDeps()))',
  'unwrap(await run(g(), { db }))',
  'unwrap(await run(g(), { ...base }))',
  'unwrap(await run(g(), {}, { signal: readSignal() }))',
  'unwrap(await run(g(), {}), note())',
  'unwrap<number>(await run(g(), {}))',
  'unwrap(await run<number>(g(), {}))',
  'unwrap(await run((note(), g()), {}))',
  'unwrap(await run(...[g(), db]))',
];

const dropping: readonly InvalidCase[] = [
  ...DROPPING.map((call) => withheld('UE-14', arrow(call))),
  withheld('UE-14', ALIAS, arrow('close(await run(g(), readDeps(), { signal: readSignal() }))')),
  offered('UE-14', 'unwrap(await run(g()))', 'await use(g())', arrow('unwrap(await run(g()))')),
  offered(
    'UE-14',
    'unwrap(await run(ready ? g() : other(), {}))',
    'await use(ready ? g() : other())',
    arrow('unwrap(await run(ready ? g() : other(), {}))'),
  ),
];

const UNSAFE: readonly string[] = [
  `${OP_CALL}.name`,
  `${OP_CALL}()`,
  `new (${OP_CALL})()`,
  `${OP_CALL}\`t\``,
  `${OP_CALL}!`,
  `${OP_CALL} ** 2`,
  `class extends ${OP_CALL} {}`,
  `${OP_CALL}<string>`,
];

const SAFE: readonly string[] = [
  `h(${OP_CALL})`,
  `box[${OP_CALL}]`,
  `2 ** ${OP_CALL}`,
  `${OP_CALL} as string`,
];

const positions: readonly InvalidCase[] = [
  ...UNSAFE.map((expression) => withheld('UE-15', arrow(expression))),
  withheld('UE-15', ...block(`  @${OP_CALL}`, '  class A {}')),
  ...SAFE.map((expression) => offered('UE-15', OP_CALL, 'await use(g())', arrow(expression))),
];

runRuleCases(
  NAME,
  unwrapAtEdgesRule,
  { valid, invalid: [...places, ...names, ...dropping, ...positions] },
  { hosts: ['eslint', 'oxlint'], cwd: cwd() },
);

describe(`${NAME} anywhere catalogue and options`, () => {
  it('[UE-10][regression] the catalogue goal of the rule names DL-196', () => {
    expect(rowOf(NAME)?.goal).toBe(
      '`unwrap` is for edges, never inside an op (⚑ LB-02, DL-62); with `anywhere`, only a border folder or the kernel calls it (DL-196)',
    );
  });

  it('[UE-11] ESLint validates the new options', () => {
    const errorOf = (options: unknown): string | undefined =>
      optionsError(NAME, unwrapAtEdgesRule, [options]);
    expect(
      errorOf({
        anywhere: true,
        airlockDirs: ['x'],
        allowDirs: ['packages/kernel'],
        unwrapModules: ['a'],
      }),
    ).toBeUndefined();
    expect(errorOf({ anywhere: 'yes' })).toContain('should be boolean');
    expect(errorOf({ airlockDirs: [] })).toBeUndefined();
    expect(errorOf({ airlockDirs: [''] })).toContain('should NOT be shorter than 1 characters');
    expect(errorOf({ borderDirs: ['x'] })).toContain('should NOT have additional properties');
    expect(errorOf({ allowDirs: [''] })).toContain('should NOT be shorter than 1 characters');
    expect(errorOf({ unwrapModules: 'a' })).toContain('should be array');
  });

  it("[UE-12] the repository's options type-check and load", () => {
    const repository = {
      anywhere: true,
      allowDirs: ['packages/kernel'],
    } satisfies RuleOptions['unwrap-at-edges'];
    expect(optionsError(NAME, unwrapAtEdgesRule, [repository])).toBeUndefined();
  });
});
