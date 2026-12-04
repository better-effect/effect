import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { RuleTester as EslintRuleTester } from 'eslint';
import type { Rule } from 'eslint';
import { RuleTester as OxlintRuleTester } from 'oxlint/plugins-dev';
import tseslint from 'typescript-eslint';
import { noRuntimeSniffingRule } from '../../src/rules/no-runtime-sniffing.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';

const NAME = 'no-runtime-sniffing';
const FILE = 'src/sample.ts';

const valid: readonly ValidCase[] = [
  {
    name: `[${NAME}] valid, feature tests, source bindings and optional access are not reported`,
    filename: FILE,
    code: [
      '/* global process */',
      "export const probe = typeof Uint8Array.fromBase64 === 'function';",
      'export const cores = navigator.hardwareConcurrency;',
      "export const mode = process.env['NODE_ENV'];",
      'export function own(process: { versions: string }): string {',
      '  return process.versions;',
      '}',
      'declare const Bun: { version: string };',
      'export const bundled = Bun.version;',
      "export const spelled = 'navigator.userAgent'; // navigator.userAgent",
      'export const probes = [process?.versions, navigator?.userAgent];',
    ].join('\n'),
  },
  {
    name: `[${NAME}] exceptional: a type query reads nothing at run time`,
    filename: FILE,
    code: ['type Versions = typeof process.versions;', 'export type { Versions };'].join('\n'),
  },
  {
    name: `[${NAME}] [regression] optional access of the sniffed member and other keys are not reported`,
    filename: FILE,
    code: [
      "export const probes = [globalThis.process?.versions, self.navigator?.['userAgent']];",
      "export const others = [globalThis['constructor'], globalThis.versions, globalThis.process.env];",
      'const { ...all } = process;',
      'const { env } = process;',
      'export { all, env };',
    ].join('\n'),
  },
  {
    name: `[${NAME}] pattern targets only write`,
    filename: FILE,
    code: [
      'declare const source: Record<string, unknown>;',
      'declare const fallback: never;',
      '({ versions: process.versions } = source);',
      '[process.version] = source;',
      '({ release: globalThis.process.release } = source);',
      '({ versions: process.versions = fallback } = source);',
      '[process.version = fallback] = source;',
      '[...process.versions] = source;',
      '({ ...process.release } = source);',
    ].join('\n'),
  },
  {
    name: `[${NAME}] [regression] aliases, variable keys, nested patterns and source bindings are not judged`,
    filename: FILE,
    code: [
      'const proc = process;',
      'export const aliased = proc.versions;',
      'declare const key: string;',
      'export const keyed = process[key];',
      'const { process: { versions: deep } } = globalThis;',
      'export { deep };',
      'export function own(globalThis: { process: { versions: string } }): string {',
      '  return globalThis.process.versions;',
      '}',
      'declare const self: { navigator: { userAgent: string } };',
      'export const agent = self.navigator.userAgent;',
    ].join('\n'),
  },
  {
    name: `[${NAME}] [regression] deleting the member behind an optional holder link only writes`,
    filename: FILE,
    code: ['delete globalThis?.process.versions;', 'delete (globalThis?.process.release);'].join(
      '\n',
    ),
  },
];

/** The line and the sniffed member of each expected report; every one starts at column 3. */
const READS: readonly (readonly [number, string])[] = [
  [3, 'process.versions'],
  [4, 'process.version'],
  [5, 'process.release'],
  [6, 'navigator.userAgent'],
  [7, 'navigator.userAgentData'],
  [8, 'Deno.version'],
  [9, 'Bun.version'],
  [10, 'process.versions'],
  [13, 'process.version'],
  [15, 'process.release'],
];

/** The sniffed member that each line of the holder case names, from line 2 on. */
const HOLDER_READS: readonly string[] = [
  'process.versions',
  'navigator.userAgent',
  'process.version',
  'process.release',
  'process.versions',
  'Bun.version',
];

const invalid: readonly InvalidCase[] = [
  {
    name: `[${NAME}] every read of a runtime name or version on the real global is reported`,
    filename: FILE,
    code: [
      '/* global navigator */',
      'export const facts = [',
      '  process.versions.node,',
      '  process.version,',
      '  process.release.name,',
      '  navigator.userAgent,',
      '  navigator.userAgentData,',
      '  Deno.version.deno,',
      '  Bun.version,',
      '  process.versions?.node,',
      '];',
      'export function touch(): void {',
      "  process.version += '';",
      '  process.versions = {};',
      '  process.release++;',
      '  for (process.version of []) {}',
      '  delete process.release;',
      '}',
    ].join('\n'),
    errors: READS.map(([line, name]) => reportAt('runtimeSniffing', line, 3, { name })),
    output: null,
  },
  {
    name: `[${NAME}] reads through a holder or with a literal key are reported`,
    filename: FILE,
    code: [
      'export const facts = [',
      '  globalThis.process.versions?.node,',
      "  self.navigator['userAgent'],",
      "  globalThis['process'].version,",
      '  globalThis?.process.release,',
      "  process['versions'],",
      '  Bun[`version`],',
      '];',
    ].join('\n'),
    errors: HOLDER_READS.map((name, index) => reportAt('runtimeSniffing', index + 2, 3, { name })),
    output: null,
  },
  {
    name: `[${NAME}] destructured sniffed keys are reported on the property`,
    filename: FILE,
    code: [
      'const { versions } = process;',
      'const { versions: own, release } = globalThis.process;',
      "const { ['userAgent']: agent } = self.navigator;",
      'let found: unknown;',
      '({ version: found } = Bun);',
      'export const later = versions;',
    ].join('\n'),
    errors: [
      reportAt('runtimeSniffing', 1, 9, { name: 'process.versions' }),
      reportAt('runtimeSniffing', 2, 9, { name: 'process.versions' }),
      reportAt('runtimeSniffing', 2, 24, { name: 'process.release' }),
      reportAt('runtimeSniffing', 3, 9, { name: 'navigator.userAgent' }),
      reportAt('runtimeSniffing', 5, 4, { name: 'Bun.version' }),
    ],
    output: null,
  },
  {
    name: `[${NAME}] [regression] a destructured sniffed key written as a quoted name is reported`,
    filename: FILE,
    code: ["const { 'versions': quoted } = process;", 'export const later = quoted;'].join('\n'),
    errors: [reportAt('runtimeSniffing', 1, 9, { name: 'process.versions' })],
    output: null,
  },
  {
    name: `[${NAME}] [regression] reads inside a pattern are reported`,
    filename: FILE,
    code: [
      'declare const source: Record<string, unknown>;',
      'let own: unknown;',
      'let first: unknown;',
      'let key: unknown;',
      '({ versions: own = process.versions } = source);',
      '[first = process.version] = source;',
      '({ [process.version]: key } = source);',
    ].join('\n'),
    errors: [
      reportAt('runtimeSniffing', 5, 20, { name: 'process.versions' }),
      reportAt('runtimeSniffing', 6, 10, { name: 'process.version' }),
      reportAt('runtimeSniffing', 7, 5, { name: 'process.version' }),
    ],
    output: null,
  },
  {
    name: `[${NAME}] [regression] reads behind an optional holder link are reported`,
    filename: FILE,
    code: [
      'const { versions } = globalThis?.process;',
      'export const grouped = (globalThis?.process).release;',
      'delete globalThis?.process.versions.node;',
      'export { versions };',
    ].join('\n'),
    errors: [
      reportAt('runtimeSniffing', 1, 9, { name: 'process.versions' }),
      reportAt('runtimeSniffing', 2, 24, { name: 'process.release' }),
      reportAt('runtimeSniffing', 3, 8, { name: 'process.versions' }),
    ],
    output: null,
  },
];

/** Declarations of `self` that hold only types, so each is erased and leaves the real global. */
const TYPE_ONLY_NAMESPACES: readonly string[] = [
  'declare namespace self { interface Named {} }',
  'declare namespace self {}',
  'namespace self { export type Named = string }',
  'declare namespace self { namespace inner { interface Named {} } }',
  'declare namespace self { interface Named {} export type { Named } }',
  'interface self { name: string } declare namespace self { type Extra = string }',
];

/** Declarations of `self` as a namespace that holds a value, so the read is not the real global. */
const VALUE_NAMESPACES: readonly string[] = [
  'declare namespace self { const navigator: { userAgent: string } }',
  'namespace self { export const navigator = { userAgent: "" } }',
  'declare namespace self { namespace inner { const size: number } }',
  'declare namespace self { export import navigator = Other.navigator }',
  'declare namespace self { interface Named {} } declare var self: { navigator: { userAgent: string } };',
];

const SCRIPT_READ = 'const agent = self.navigator.userAgent;';
const MODULE_READ = `export ${SCRIPT_READ}`;
const NESTED_NAMESPACE = [
  '/* global self */',
  'namespace outer { namespace self { type Named = string }',
  `  ${SCRIPT_READ}`,
  '}',
].join('\n');

const TYPE_ONLY_IN_SCRIPT = 'in a script, a namespace that holds only types leaves the real global';
const TYPE_ONLY_IN_MODULE = 'in a module, a namespace that holds only types leaves the real global';
const VALUE_NAMESPACE = '[regression] a namespace that holds a value is not the real global';
const NESTED = '[regression] a type-only namespace inside another namespace is not judged';
const DOTTED_TYPE_ONLY =
  '[regression] a dotted namespace that holds only types leaves the real global';
const DOTTED_VALUE = 'a dotted namespace that holds a value binds its first name';
const MERGED_BOUND = 'a dotted namespace name is bound in the blocks of the same namespace';
const MERGED_APART = '[regression] a dotted namespace binds nothing outside its own namespace';

/** A source of `self`: the global comment, the declaration and the read on line 3. */
function selfSource(declaration: string, read: string): string {
  return ['/* global self */', declaration, read].join('\n');
}

/** The cases that must stay silent, for the read as a script or a module writes it. */
function silentNamespaceCases(read: string): readonly ValidCase[] {
  return [
    ...VALUE_NAMESPACES.map((declaration, index) => ({
      name: `[${NAME}] ${VALUE_NAMESPACE} (${String(index + 1)})`,
      filename: FILE,
      code: selfSource(declaration, read),
    })),
    { name: `[${NAME}] ${NESTED}`, filename: FILE, code: NESTED_NAMESPACE },
  ];
}

/** A case that reports the `navigator.userAgent` read of line 3 once. */
function selfReported(
  title: string,
  declaration: string,
  read: string,
  column: number,
): InvalidCase {
  return {
    name: `[${NAME}] ${title}`,
    filename: FILE,
    code: selfSource(declaration, read),
    errors: [reportAt('runtimeSniffing', 3, column, { name: 'navigator.userAgent' })],
    output: null,
  };
}

type SourceForm = 'module' | 'script';

interface ReportedSource {
  readonly lines: readonly string[];
  readonly line: number;
  readonly column: number;
}

const DOTTED_VALUE_NAMESPACES: readonly string[] = [
  'declare namespace self.navigator { const userAgent: string }',
  'namespace self.navigator { export const userAgent = "" }',
  'declare namespace self.navigator.extra { const size: number }',
  'declare namespace self.inner { namespace deeper { const size: number } }',
  'declare namespace self { interface Named {} } declare namespace self.navigator { const userAgent: string }',
];
const MODULE_DOTTED_VALUE: readonly string[] = [
  'export namespace self.navigator { export const userAgent = "" }',
  'declare global { namespace self.navigator { const userAgent: string } }',
];
const SCRIPT_DOTTED_VALUE =
  'declare module "host" { global { namespace self.navigator { const userAgent: string } } }';

const DOTTED_TYPE_NAMESPACES: readonly string[] = [
  'declare namespace self.inner { interface Named {} }',
  'declare namespace self.navigator {}',
];
const MODULE_DOTTED_TYPE = 'declare global { namespace self.navigator { interface Named {} } }';

const DOTTED_ELSEWHERE: readonly string[] = [
  'declare namespace App.self { const size: number }',
  'namespace outer { export namespace self.navigator { export const userAgent = "" } }',
];

const EXPORTED_SELF = 'export namespace self.navigator { export const userAgent = "" }';
const LOCAL_SELF = 'namespace self.navigator { export const userAgent = "" }';
const EXPORTED_IN_OUTER = `namespace outer { ${EXPORTED_SELF} }`;
const EXPORTED_IN_DOTTED = `namespace outer.inner { ${EXPORTED_SELF} }`;
const EXPORTED_IN_LOCAL_INNER = `namespace outer { namespace inner { ${EXPORTED_SELF} } }`;
const READ_IN_OUTER = `namespace outer { ${MODULE_READ} }`;
const READ_IN_DOTTED = `namespace outer.inner { ${MODULE_READ} }`;
const READ_IN_LOCAL_INNER = `namespace outer { namespace inner { ${MODULE_READ} } }`;

function twoLocalInner(declaration: string): readonly string[] {
  return [
    'namespace outer {',
    `  namespace inner { ${declaration} }`,
    `  namespace inner { ${MODULE_READ} }`,
    '}',
  ];
}

function hostGlobalOuter(...members: readonly string[]): readonly string[] {
  return [
    'declare module "host" {',
    '  global {',
    '    namespace outer {',
    ...members.map((member) => `      ${member}`),
    '    }',
    '  }',
    '}',
    READ_IN_OUTER,
  ];
}

const BOUND_BLOCKS: readonly (readonly string[])[] = [
  ['namespace outer {', `  ${EXPORTED_SELF}`, `  ${MODULE_READ}`, '}'],
  [EXPORTED_IN_OUTER, READ_IN_OUTER],
  [EXPORTED_IN_OUTER, READ_IN_LOCAL_INNER],
  [EXPORTED_IN_OUTER, READ_IN_DOTTED],
  [EXPORTED_IN_DOTTED, `namespace outer { export namespace inner { ${MODULE_READ} } }`],
  [
    'declare namespace outer { namespace self.navigator { const userAgent: string } }',
    READ_IN_OUTER,
  ],
  twoLocalInner(EXPORTED_SELF),
  [
    'declare namespace outer { namespace self.navigator { const userAgent: string } export { self } }',
    READ_IN_OUTER,
  ],
];

const SCRIPT_BOUND_BLOCKS: readonly (readonly string[])[] = [
  [
    'declare module "host" { global { namespace outer { namespace self.navigator { const userAgent: string; } } } }',
    READ_IN_OUTER,
  ],
  [
    'declare module "host" { global { namespace outer { export namespace self.navigator { const userAgent: string; } } } }',
    READ_IN_DOTTED,
  ],
];

const APART_BLOCKS: readonly ReportedSource[] = [
  { lines: [`namespace outer { ${LOCAL_SELF} }`, READ_IN_OUTER], line: 3, column: 40 },
  { lines: [`namespace other { ${EXPORTED_SELF} }`, READ_IN_OUTER], line: 3, column: 40 },
  {
    lines: [`namespace outer { export namespace inner { ${EXPORTED_SELF} } }`, READ_IN_OUTER],
    line: 3,
    column: 40,
  },
  { lines: [EXPORTED_IN_LOCAL_INNER, READ_IN_DOTTED], line: 3, column: 46 },
  { lines: [EXPORTED_IN_DOTTED, READ_IN_LOCAL_INNER], line: 3, column: 58 },
  {
    lines: [
      `namespace outer { namespace a.b { ${EXPORTED_SELF} } }`,
      `namespace outer.a.b { ${MODULE_READ} }`,
    ],
    line: 3,
    column: 44,
  },
  { lines: twoLocalInner(LOCAL_SELF), line: 4, column: 42 },
  { lines: [EXPORTED_IN_LOCAL_INNER, READ_IN_LOCAL_INNER], line: 3, column: 58 },
  {
    lines: [
      'declare namespace outer { namespace self.navigator { const userAgent: string } export { Other }; interface Other {} }',
      READ_IN_OUTER,
    ],
    line: 3,
    column: 40,
  },
];

const MODULE_APART_BLOCKS: readonly ReportedSource[] = [
  {
    lines: [
      'declare global { namespace outer { namespace self.navigator { const userAgent: string } } }',
      READ_IN_OUTER,
    ],
    line: 3,
    column: 40,
  },
];

const SCRIPT_APART_BLOCKS: readonly ReportedSource[] = [
  {
    lines: [
      'declare module "host" { global { namespace other { namespace self.navigator { const userAgent: string; } } } }',
      READ_IN_OUTER,
    ],
    line: 3,
    column: 40,
  },
  {
    lines: hostGlobalOuter(
      'namespace self.navigator { const userAgent: string }',
      'export { Other }',
      'interface Other {}',
    ),
    line: 11,
    column: 40,
  },
];

function mergedSource(lines: readonly string[], form: SourceForm): string {
  const header = form === 'module' ? ['/* global self */', 'export {};'] : ['/* global self */'];
  return [...header, ...lines].join('\n');
}

function dottedSilentCases(form: SourceForm): readonly ValidCase[] {
  const read = form === 'module' ? MODULE_READ : SCRIPT_READ;
  const declarations =
    form === 'module'
      ? [...DOTTED_VALUE_NAMESPACES, ...MODULE_DOTTED_VALUE]
      : [...DOTTED_VALUE_NAMESPACES, SCRIPT_DOTTED_VALUE];
  const merged = form === 'module' ? BOUND_BLOCKS : [...BOUND_BLOCKS, ...SCRIPT_BOUND_BLOCKS];
  return [
    ...declarations.map((declaration, index) => ({
      name: `[${NAME}] ${DOTTED_VALUE} (${String(index + 1)})`,
      filename: FILE,
      code: selfSource(declaration, read),
    })),
    ...merged.map((lines, index) => ({
      name: `[${NAME}] ${MERGED_BOUND} (${String(index + 1)})`,
      filename: FILE,
      code: mergedSource(lines, form),
    })),
  ];
}

function dottedReportedCases(form: SourceForm): readonly InvalidCase[] {
  const read = form === 'module' ? MODULE_READ : SCRIPT_READ;
  const column = form === 'module' ? 22 : 15;
  const shift = form === 'module' ? 1 : 0;
  const types =
    form === 'module' ? [...DOTTED_TYPE_NAMESPACES, MODULE_DOTTED_TYPE] : DOTTED_TYPE_NAMESPACES;
  const apart = [
    ...APART_BLOCKS,
    ...(form === 'module' ? MODULE_APART_BLOCKS : SCRIPT_APART_BLOCKS),
  ];
  return [
    ...types.map((declaration, index) =>
      selfReported(`${DOTTED_TYPE_ONLY} (${String(index + 1)})`, declaration, read, column),
    ),
    ...DOTTED_ELSEWHERE.map((declaration, index) =>
      selfReported(`${MERGED_APART} (${String(index + 1)})`, declaration, read, column),
    ),
    ...apart.map((source, index) => ({
      name: `[${NAME}] ${MERGED_APART} (${String(DOTTED_ELSEWHERE.length + index + 1)})`,
      filename: FILE,
      code: mergedSource(source.lines, form),
      errors: [
        reportAt('runtimeSniffing', source.line + shift, source.column, {
          name: 'navigator.userAgent',
        }),
      ],
      output: null,
    })),
  ];
}

const moduleNamespaceInvalid: readonly InvalidCase[] = [
  ...TYPE_ONLY_NAMESPACES.map((declaration, index) =>
    selfReported(`${TYPE_ONLY_IN_MODULE} (${String(index + 1)})`, declaration, MODULE_READ, 22),
  ),
  ...dottedReportedCases('module'),
];

const scriptNamespaceInvalid: readonly InvalidCase[] = [
  ...TYPE_ONLY_NAMESPACES.map((declaration, index) =>
    selfReported(`${TYPE_ONLY_IN_SCRIPT} (${String(index + 1)})`, declaration, SCRIPT_READ, 15),
  ),
  {
    name: `[${NAME}] ${TYPE_ONLY_IN_SCRIPT} (${String(TYPE_ONLY_NAMESPACES.length + 1)})`,
    filename: FILE,
    code: [
      '/* global process */',
      'declare namespace process { interface Named {} }',
      'const found = process.versions;',
    ].join('\n'),
    errors: [reportAt('runtimeSniffing', 3, 15, { name: 'process.versions' })],
    output: null,
  },
  ...dottedReportedCases('script'),
];

runRuleCases(
  'no-runtime-sniffing',
  noRuntimeSniffingRule,
  {
    valid: [...valid, ...silentNamespaceCases(MODULE_READ), ...dottedSilentCases('module')],
    invalid: [...invalid, ...moduleNamespaceInvalid],
  },
  { hosts: ['eslint', 'oxlint'] },
);

const TYPE_ONLY =
  'in a script, a source declaration that only declares a type leaves the real global';
const VALUE =
  '[regression] in a script, a source declaration that binds a value is not the real global';

/** One script source per declaration that only declares a type, with the member its line 3 reads. */
const TYPE_DECLARED: readonly (readonly [string, string, string, string])[] = [
  [
    'self',
    'interface self { name: string }',
    'const agent = self.navigator.userAgent;',
    'navigator.userAgent',
  ],
  ['self', 'type self = string;', 'const agent = self.navigator.userAgent;', 'navigator.userAgent'],
  [
    'process',
    'interface process { name: string }',
    'const found = process.versions;',
    'process.versions',
  ],
];

/** Script sources in which a declaration of the source binds the name as a value. */
const VALUE_DECLARED: readonly (readonly string[])[] = [
  [
    'function read(): string {',
    "  const self = { navigator: { userAgent: '' } };",
    '  return self.navigator.userAgent;',
    '}',
  ],
  [
    'declare var self: { navigator: { userAgent: string } };',
    'const agent = self.navigator.userAgent;',
  ],
  ['interface self { name: string }', 'var self: self;', 'const agent = self.navigator.userAgent;'],
];

const scriptValid: readonly ValidCase[] = [
  ...VALUE_DECLARED.map((lines, index) => ({
    name: `[${NAME}] ${VALUE} (${String(index + 1)})`,
    filename: FILE,
    code: ['/* global self */', ...lines].join('\n'),
  })),
  ...silentNamespaceCases(SCRIPT_READ),
  ...dottedSilentCases('script'),
];

const typeDeclaredInvalid: readonly InvalidCase[] = TYPE_DECLARED.map(
  ([global, declaration, read, name], index) => ({
    name: `[${NAME}] ${TYPE_ONLY} (${String(index + 1)})`,
    filename: FILE,
    code: [`/* global ${global} */`, declaration, read].join('\n'),
    errors: [reportAt('runtimeSniffing', 3, 15, { name })],
    output: null,
  }),
);

const scriptInvalid: readonly InvalidCase[] = [...typeDeclaredInvalid, ...scriptNamespaceInvalid];

/** The shared harness lints every case as a module, so the script cases have testers of their own. */
function runScriptCases(): void {
  EslintRuleTester.describe = describe;
  EslintRuleTester.it = it;
  EslintRuleTester.itOnly = it;
  OxlintRuleTester.describe = describe;
  OxlintRuleTester.it = it;
  OxlintRuleTester.itOnly = it;
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-script' },
    rules: { [NAME]: noRuntimeSniffingRule },
  });
  const eslint = new EslintRuleTester({
    languageOptions: { parser: tseslint.parser, sourceType: 'script' },
  });
  eslint.run(
    `${NAME} script (eslint)`,
    plugin.rules[NAME] as unknown as Rule.RuleModule,
    {
      valid: [...scriptValid],
      invalid: [...scriptInvalid],
    } as Parameters<EslintRuleTester['run']>[2],
  );
  const oxlint = new OxlintRuleTester({
    eslintCompat: true,
    languageOptions: { sourceType: 'script', parserOptions: { lang: 'ts' } },
  });
  oxlint.run(`${NAME} script (oxlint)`, noRuntimeSniffingRule, {
    valid: [...scriptValid],
    invalid: [...scriptInvalid],
  } as Parameters<OxlintRuleTester['run']>[2]);
}

runScriptCases();

describe('no-runtime-sniffing options', () => {
  it(`[${NAME}] the rule takes no options`, () => {
    expect(acceptsOptions(NAME, noRuntimeSniffingRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noRuntimeSniffingRule, [{ allow: [] }])).toBe(false);
  });
});
