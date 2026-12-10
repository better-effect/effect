import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from './cases.ts';

export const NAME = 'no-runtime-sniffing';
export const FILE = 'src/sample.ts';

export const TYPE_ONLY_NAMESPACES: readonly string[] = [
  'declare namespace self { interface Named {} }',
  'declare namespace self {}',
  'namespace self { export type Named = string }',
  'declare namespace self { namespace inner { interface Named {} } }',
  'declare namespace self { interface Named {} export type { Named } }',
  'interface self { name: string } declare namespace self { type Extra = string }',
];

const VALUE_NAMESPACES: readonly string[] = [
  'declare namespace self { const navigator: { userAgent: string } }',
  'namespace self { export const navigator = { userAgent: "" } }',
  'declare namespace self { namespace inner { const size: number } }',
  'declare namespace self { export import navigator = Other.navigator }',
  'declare namespace self { interface Named {} } declare var self: { navigator: { userAgent: string } };',
];

export const SCRIPT_READ = 'const agent = self.navigator.userAgent;';
export const MODULE_READ = `export ${SCRIPT_READ}`;
const NESTED_NAMESPACE = [
  '/* global self */',
  'namespace outer { namespace self { type Named = string }',
  `  ${SCRIPT_READ}`,
  '}',
].join('\n');

export const TYPE_ONLY_IN_SCRIPT =
  'in a script, a namespace that holds only types leaves the real global';
export const TYPE_ONLY_IN_MODULE =
  'in a module, a namespace that holds only types leaves the real global';
const VALUE_NAMESPACE = '[regression] a namespace that holds a value is not the real global';
const NESTED = '[regression] a type-only namespace inside another namespace is not judged';
const DOTTED_TYPE_ONLY =
  '[regression] a dotted namespace that holds only types leaves the real global';
const DOTTED_VALUE = 'a dotted namespace that holds a value binds its first name';
const MERGED_BOUND = 'a dotted namespace name is bound in the blocks of the same namespace';
const MERGED_APART = '[regression] a dotted namespace binds nothing outside its own namespace';

function selfSource(declaration: string, read: string): string {
  return ['/* global self */', declaration, read].join('\n');
}

export function silentNamespaceCases(read: string): readonly ValidCase[] {
  return [
    ...VALUE_NAMESPACES.map((declaration, index) => ({
      name: `[${NAME}] ${VALUE_NAMESPACE} (${String(index + 1)})`,
      filename: FILE,
      code: selfSource(declaration, read),
    })),
    { name: `[${NAME}] ${NESTED}`, filename: FILE, code: NESTED_NAMESPACE },
  ];
}

export function selfReported(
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

export function dottedSilentCases(form: SourceForm): readonly ValidCase[] {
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

export function dottedReportedCases(form: SourceForm): readonly InvalidCase[] {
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
