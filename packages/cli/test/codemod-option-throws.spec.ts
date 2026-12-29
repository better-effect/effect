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
  '    function none<A = never>(): Option<A>;',
  '    function isNone<A>(self: Option<A>): self is None<A>;',
  '  }',
  '}',
  '',
].join('\n');

const sourceOf = (...rows: string[]): string => [...rows, ''].join('\n');

const SOURCE = sourceOf(
  "import { Option } from 'effect';",
  'declare const a: Option.Option<string>;',
  'export function first(): string {',
  '  const v = Option.getOrThrow(a);',
  '  return v;',
  '}',
  'export function second(): string {',
  '  return Option.getOrThrow(a);',
  '}',
);

const MIGRATED = sourceOf(
  'declare const a: string | undefined;',
  'export function first(): string {',
  "  if (a === undefined) throw new Error('a is missing');",
  '  const v = a;',
  '  return v;',
  '}',
  'export function second(): string {',
  "  if (a === undefined) throw new Error('a is missing');",
  '  return a;',
  '}',
);

const IN_ARRAY = sourceOf(
  "import { Option } from 'effect';",
  'declare const a: Option.Option<string>;',
  'export const all = [Option.getOrThrow(a)];',
);

const IN_ARRAY_AFTER = sourceOf(
  "import { Option } from 'effect';",
  'declare const a: string | undefined;',
  'export const all = [Option.getOrThrow(a)];',
);

const MAYBE = 'Option.Option<string | undefined>';
const MAYBE_AFTER = "{ kind: 'some'; value: string | undefined } | { kind: 'none' }";

const HIDDEN = sourceOf(
  "import { Option } from 'effect';",
  'declare const a: Option.Option<string>;',
  'declare function onNone(): Error;',
  "export function first(undefined = ''): string {",
  '  const v = Option.getOrThrow(a);',
  '  return v + undefined;',
  '}',
  "export function second(undefined = ''): string {",
  "  let v = Option.getOrThrowWith(a, () => new Error('m'));",
  '  return v + undefined;',
  '}',
  "export function third(undefined = ''): string {",
  '  return Option.getOrThrowWith(a, onNone);',
  '}',
  "export function fourth(undefined = ''): string {",
  '  Option.getOrThrow(a);',
  '  return undefined;',
  '}',
  'export function fifth(): string {',
  '  const undefined = Option.getOrThrow(a);',
  '  return undefined;',
  '}',
);

const HIDDEN_AFTER = sourceOf(
  'declare const a: string | undefined;',
  'declare function onNone(): Error;',
  "export function first(undefined = ''): string {",
  "  if (a === void 0) throw new Error('a is missing');",
  '  const v = a;',
  '  return v + undefined;',
  '}',
  "export function second(undefined = ''): string {",
  "  if (a === void 0) throw new Error('m');",
  '  let v = a;',
  '  return v + undefined;',
  '}',
  "export function third(undefined = ''): string {",
  '  if (a === void 0) throw onNone();',
  '  return a;',
  '}',
  "export function fourth(undefined = ''): string {",
  "  if (a === void 0) throw new Error('a is missing');",
  '  return undefined;',
  '}',
  'export function fifth(): string {',
  "  if (a === void 0) throw new Error('a is missing');",
  '  const undefined = a;',
  '  return undefined;',
  '}',
);

const TYPED_THUNKS = sourceOf(
  "import { Option } from 'effect';",
  'declare const a: Option.Option<string>;',
  `declare const u: ${MAYBE};`,
  'export function first(): string {',
  '  const v = Option.getOrThrowWith(a, <T>() => new Set<T>());',
  '  return v;',
  '}',
  'export function second(): string | undefined {',
  '  return Option.getOrThrowWith(u, (): ((s: string) => string) => (s) => s.trim());',
  '}',
);

const TYPED_THUNKS_AFTER = sourceOf(
  'declare const a: string | undefined;',
  `declare const u: ${MAYBE_AFTER};`,
  'export function first(): string {',
  '  if (a === undefined) throw (<T>() => new Set<T>())();',
  '  const v = a;',
  '  return v;',
  '}',
  'export function second(): string | undefined {',
  "  if (u.kind !== 'some') throw ((): ((s: string) => string) => (s) => s.trim())();",
  '  return u.value;',
  '}',
);

const absentSource = (type: string, call: string): string =>
  sourceOf(
    "import { Option } from 'effect';",
    'export declare function onNone(): Error;',
    `const a: Option.Option<${type}> = Option.none<${type}>();`,
    `const v = Option.${call};`,
    'export const size = v?.length;',
  );

const NONE_BRANCH = sourceOf(
  "import { Option } from 'effect';",
  `declare const u: ${MAYBE};`,
  'export function first(): string | undefined {',
  '  if (Option.isNone(u)) {',
  '    const v = Option.getOrThrow(u);',
  '    return v;',
  '  }',
  '  return undefined;',
  '}',
);

const ABSENT_SOURCES: readonly (readonly [id: string, form: string, source: string])[] = [
  ['[OP-3434-85] OP-62', 'a tagged none', absentSource('string | undefined', 'getOrThrow(a)')],
  [
    '[OP-3434-81] OP-62',
    'a tagged none with a thunk',
    absentSource('string | undefined', "getOrThrowWith(a, () => new Error('m'))"),
  ],
  [
    '[OP-3434-82] OP-62',
    'a tagged none with a named handler',
    absentSource('string | undefined', 'getOrThrowWith(a, onNone)'),
  ],
  ['[OP-3434-83] OP-62', 'a plain none', absentSource('string', 'getOrThrow(a)')],
  ['[OP-3434-84] OP-62', 'a branch where isNone holds', NONE_BRANCH],
];

async function projectOf(source: string): Promise<{
  readonly dir: string;
  readonly migrate: () => Promise<string>;
}> {
  const dir = await makeProject({ 'src/effect.d.ts': EFFECT_SHIM, 'src/user.ts': source });
  const options = { cwd: dir, files: ['src/user.ts'], plugin: await loadRealPlugin() };
  const migrate = async (): Promise<string> => {
    expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
    return readFileText(dir, 'src/user.ts');
  };
  return { dir, migrate };
}

async function expectStableMigration(source: string, expected: string): Promise<void> {
  const { dir, migrate } = await projectOf(source);
  expect(diagnosticsOf(dir, 'src/user.ts')).toStrictEqual([]);
  expect(await migrate()).toBe(expected);
  expect(diagnosticsOf(dir, 'src/user.ts')).toStrictEqual([]);
  expect(await migrate()).toBe(expected);
}

describe('codemod over a module that uses the throwing Option members', () => {
  it(
    '[OP-45] a declaration and a return get a guard and the result type-checks',
    async () => {
      const { dir, migrate } = await projectOf(SOURCE);
      expect(await migrate()).toBe(MIGRATED);
      expect(diagnosticsOf(dir, 'src/user.ts')).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OP-3434-52] OP-45 a second run keeps the migrated file as it is',
    async () => {
      const { migrate } = await projectOf(SOURCE);
      await migrate();
      expect(await migrate()).toBe(MIGRATED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OP-3434-53] [regression] OP-45 a call inside an array stays as it is',
    async () => {
      const { migrate } = await projectOf(IN_ARRAY);
      expect(await migrate()).toBe(IN_ARRAY_AFTER);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OP-3434-79] OP-60 a local undefined changes no guard and the result type-checks',
    async () => {
      await expectStableMigration(HIDDEN, HIDDEN_AFTER);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OP-3434-80] OP-61 typed thunks keep their types and the result type-checks',
    async () => {
      await expectStableMigration(TYPED_THUNKS, TYPED_THUNKS_AFTER);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each(ABSENT_SOURCES)(
    '%s %s stays as it is and type-checks',
    async (_id, _form, source) => {
      await expectStableMigration(source, source);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
