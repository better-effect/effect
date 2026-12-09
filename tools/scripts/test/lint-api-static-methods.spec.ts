import { publicEntries, readPublicApi } from '@better-effect/tools-lint-api';
import type { PublicApi } from '@better-effect/tools-lint-api';
import { afterEach, describe, expect, it } from '@rstest/core';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import { SOURCES } from './support/lint-api-sources.ts';

const CHECK_TIMEOUT_MS = 60_000;
const DEMO_FILE = 'packages/demo/src/index.ts';

const BOX_OF = [
  'export class Box {',
  '  static of(value: string, extra?: number): Box {',
  '    return new Box();',
  '  }',
  '}',
  '',
].join('\n');

const HIDDEN_AND_INHERITED = [
  'export class Base {',
  '  static inherited(flag: boolean): void {',
  '    void flag;',
  '  }',
  '}',
  'export class Box extends Base {',
  '  private static secret(a: number): void {',
  '    void a;',
  '  }',
  '  protected static guarded(a: number): void {',
  '    void a;',
  '  }',
  '  static #hidden(a: number): void {',
  '    void a;',
  '  }',
  '  static [Symbol.iterator](): Iterator<number> {',
  '    return [1][Symbol.iterator]();',
  '  }',
  "  static ['computed'](a: number): void {",
  '    void a;',
  '  }',
  '}',
  '',
].join('\n');

const OVERLOADED = [
  'export class Box {',
  '  static of(a: string): void;',
  '  static of(a: number): void;',
  '  static of(a: string | number): void {',
  '    void a;',
  '  }',
  '}',
  '',
].join('\n');

const SAME_NAME = [
  'export class Counter {',
  '  static make(seed: number): Counter {',
  '    return new Counter(seed);',
  '  }',
  '  make(seed: number): Counter {',
  '    return new Counter(seed);',
  '  }',
  '  constructor(readonly seed: number) {}',
  '}',
  '',
].join('\n');

const NOT_CALLABLE_STATICS = [
  'export class Box {',
  '  static readonly build = (a: number): number => a;',
  '}',
  'class Local {',
  '  static local(a: number): void {',
  '    void a;',
  '  }',
  '}',
  'class Shape {',
  '  static of(a: number): Shape {',
  '    return new Shape(a);',
  '  }',
  '  constructor(readonly size: number) {}',
  '  run(count: number): void {',
  '    void count;',
  '  }',
  '}',
  'export type { Shape as OnlyType };',
  "export type * from './wild.ts';",
  '',
].join('\n');

const WILD_SOURCE = [
  'export class Wild {',
  '  static of(a: number): Wild {',
  '    return new Wild(a);',
  '  }',
  '  constructor(readonly size: number) {}',
  '}',
  '',
].join('\n');

const PLAIN = [
  'export class Plain {',
  '  constructor(readonly seed: number) {}',
  '  run(count: number, label?: string): void {',
  '    void count;',
  '    void label;',
  '  }',
  '}',
  '',
].join('\n');

function readApi(source: string, extra: Readonly<Record<string, string>> = {}): PublicApi {
  const root = createFixtureRoot({ demo: { files: { 'src/index.ts': source, ...extra } } });
  return readPublicApi(root, publicEntries(root), SOURCES);
}

function shapeOf(api: PublicApi, pattern: RegExp) {
  return api.signatures
    .filter((signature) => pattern.test(signature.name))
    .map(({ name, kind, file, line, parameters }) => ({
      name,
      kind,
      file,
      line,
      parameters: parameters.map((parameter) => parameter.name),
    }));
}

function namesOf(api: PublicApi): readonly string[] {
  return api.signatures.map((signature) => signature.name).toSorted();
}

afterEach(removeFixtureRoots);

describe('lint:api static methods', () => {
  it(
    '[SM-01] a public static method is listed as Class.member with its parameters and line (valid)',
    () => {
      expect(shapeOf(readApi(BOX_OF), /^Box\.of$/)).toStrictEqual([
        {
          name: 'Box.of',
          kind: 'method',
          file: DEMO_FILE,
          line: 2,
          parameters: ['value', 'extra'],
        },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SM-02] hidden, computed-name and inherited statics give no signature of the subclass (invalid)',
    () => {
      expect(namesOf(readApi(HIDDEN_AND_INHERITED))).toStrictEqual([
        'Base.constructor',
        'Base.inherited',
        'Box.constructor',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SM-03] each written overload of a static method is listed, the implementation is not (edge)',
    () => {
      const lines = shapeOf(readApi(OVERLOADED), /^Box\.of$/).map((signature) => signature.line);
      expect(lines).toStrictEqual([2, 3]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SM-04] a static and an instance method of one name both stay listed at their own lines (edge)',
    () => {
      expect(shapeOf(readApi(SAME_NAME), /^Counter\.make$/)).toStrictEqual([
        { name: 'Counter.make', kind: 'method', file: DEMO_FILE, line: 2, parameters: ['seed'] },
        { name: 'Counter.make', kind: 'method', file: DEMO_FILE, line: 5, parameters: ['seed'] },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SM-05] [regression] a static property, an unexported class and a type-only export give no static signature (edge)',
    () => {
      const api = readApi(NOT_CALLABLE_STATICS, { 'src/wild.ts': WILD_SOURCE });
      expect(namesOf(api)).toStrictEqual(['Box.constructor', 'OnlyType.run']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SM-06] [regression] a class with no static member keeps its constructor and method signatures (valid)',
    () => {
      expect(shapeOf(readApi(PLAIN), /^Plain\./)).toStrictEqual([
        {
          name: 'Plain.constructor',
          kind: 'constructor',
          file: DEMO_FILE,
          line: 2,
          parameters: ['seed'],
        },
        {
          name: 'Plain.run',
          kind: 'method',
          file: DEMO_FILE,
          line: 3,
          parameters: ['count', 'label'],
        },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );
});
