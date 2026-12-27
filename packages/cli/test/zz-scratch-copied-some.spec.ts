import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { diagnosticsOf } from './support/named-error-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';

afterAll(cleanupProjects);

const EFFECT_SHIM = [
  "declare module 'effect' {",
  '  export interface Some<out A> {',
  '    readonly value: A;',
  '  }',
  '  export interface None<out A> {',
  '    readonly _A: (_: never) => A;',
  '  }',
  '  export namespace Option {',
  '    type Option<A> = None<A> | Some<A>;',
  '    function getOrThrow<A>(self: Option<A>): A;',
  '    function getOrThrowWith<A>(self: Option<A>, onNone: () => unknown): A;',
  '    function isNone<A>(self: Option<A>): self is None<A>;',
  '  }',
  '}',
  '',
].join('\n');

const sourceOf = (type: string, result: string, rows: readonly string[]): string =>
  [
    "import { Option } from 'effect';",
    `export function read(u: Option.Option<${type}>): ${result} {`,
    '  if (!Option.isNone(u)) {',
    ...rows.map((row) => `    ${row}`),
    '  }',
    '  return undefined;',
    '}',
    '',
  ].join('\n');

const FORMS: readonly (readonly [form: string, rows: readonly string[]])[] = [
  ['return', ['const a = u;', 'return Option.getOrThrowWith(a, () => new Error());']],
  ['const', ['const a = u;', 'const v = Option.getOrThrow(a);', 'return v;']],
  ['let', ['const a = u;', 'let v = Option.getOrThrowWith(a, () => new Error());', 'return v;']],
  ['standalone', ['const a = u;', 'Option.getOrThrow(a);', 'return undefined;']],
  ['chain', ['const a = u;', 'const b = a;', 'const c = b;', 'return Option.getOrThrow(c);']],
  [
    'repeated generic',
    [
      'const a = u;',
      'Option.getOrThrowWith(a, <T>() => new Set<T>());',
      'return Option.getOrThrowWith(a, <T>() => new Set<T>());',
    ],
  ],
];

const TYPES: readonly (readonly [type: string, result: string])[] = [
  ['string', 'string | undefined'],
  ['string | undefined', 'string | undefined'],
];

const CASES = TYPES.flatMap(([type, result]) =>
  FORMS.map(([form, rows]) => [`${form} of ${type}`, sourceOf(type, result, rows)] as const),
);

describe('scratch: copies of a narrowed Some', () => {
  it.each(CASES)(
    '%s loses the Effect call, type-checks and stays stable',
    async (_name, source) => {
      const dir = await makeProject({ 'src/effect.d.ts': EFFECT_SHIM, 'src/user.ts': source });
      const options = { cwd: dir, files: ['src/user.ts'], plugin: await loadRealPlugin() };
      const migrate = async (): Promise<string> => {
        expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
        return readFileText(dir, 'src/user.ts');
      };
      expect(diagnosticsOf(dir, 'src/user.ts')).toStrictEqual([]);
      const output = await migrate();
      expect(output).not.toContain('Option');
      expect(diagnosticsOf(dir, 'src/user.ts')).toStrictEqual([]);
      expect(await migrate()).toBe(output);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
