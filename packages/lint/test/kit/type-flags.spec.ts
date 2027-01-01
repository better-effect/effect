import { ok } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRecordOrArray } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import {
  createCompilerHost,
  createProgram,
  createSourceFile,
  isFunctionDeclaration,
  isVariableStatement,
  parseJsonConfigFileContent,
  readConfigFile,
  SymbolFlags,
  sys,
} from 'typescript';
import type { Node, Program, Type, TypeChecker } from 'typescript';
import {
  aliasTargetOf,
  isTypeParameterType,
  isUnknownType,
  substitutionBaseOf,
  typeArgumentsOf,
  typeTestOf,
} from '../../src/kit/type-flags.ts';
import type { KnownTypeGetter } from '../../src/kit/type-flags.ts';
import { OPTIONAL_SYMBOL_FLAG } from '../../src/kit/undeclared-uses.ts';
import { TYPED_FIXTURE_DIR } from '../harness.ts';

const SAMPLE_FILE = join(TYPED_FIXTURE_DIR, 'type-flags-sample.ts');

const SAMPLE_SOURCE = [
  'export declare const anyValue: any;',
  'export declare const unknownValue: unknown;',
  'type Hidden = unknown;',
  'export declare const aliasedUnknown: Hidden;',
  'export declare const neverValue: never;',
  'export declare const numberValue: number;',
  'export declare const one: 1;',
  'export declare const text: string;',
  "export declare const word: 'unknown';",
  'export declare const wideUnion: {} | null | undefined;',
  'export declare const list: Array<string>;',
  'export declare const pair: readonly [string, number];',
  'export interface Box<V> { readonly held: V }',
  'export declare const box: Box<number>;',
  'export type Wrapped<V> = { readonly wrapped: V };',
  'export declare const wrapped: Wrapped<string>;',
  'export type Text = string;',
  'export type { Box as Renamed };',
  'export function generic<T, A extends object, B extends object>(',
  '  bare: T,',
  '  both: A & B,',
  '  softened: NoInfer<T>,',
  '): void {}',
].join('\n');

const GETTERS: readonly KnownTypeGetter[] = ['getAnyType', 'getNeverType', 'getNumberType'];

interface Answer {
  readonly any: boolean;
  readonly never: boolean;
  readonly numberLike: boolean;
  readonly unknown: boolean;
  readonly typeParameter: boolean;
  readonly base: string | undefined;
  readonly arguments: readonly string[];
}

const NOTHING: Answer = {
  any: false,
  never: false,
  numberLike: false,
  unknown: false,
  typeParameter: false,
  base: undefined,
  arguments: [],
};

const EXPECTED: Readonly<Record<string, Answer>> = {
  anyValue: { ...NOTHING, any: true },
  unknownValue: { ...NOTHING, unknown: true },
  aliasedUnknown: { ...NOTHING, unknown: true },
  neverValue: { ...NOTHING, never: true },
  numberValue: { ...NOTHING, numberLike: true },
  one: { ...NOTHING, numberLike: true },
  text: NOTHING,
  word: NOTHING,
  wideUnion: NOTHING,
  list: { ...NOTHING, arguments: ['string'] },
  pair: { ...NOTHING, arguments: ['string', 'number'] },
  box: { ...NOTHING, arguments: ['number'] },
  wrapped: { ...NOTHING, arguments: ['string'] },
  bare: { ...NOTHING, typeParameter: true },
  both: NOTHING,
  softened: { ...NOTHING, base: 'T' },
};

function answerOf(checker: TypeChecker, type: Type): Answer {
  const isNumber = typeTestOf(checker, 'getNumberType')?.(type);
  const base = substitutionBaseOf(type);
  return {
    any: typeTestOf(checker, 'getAnyType')?.(type) === true,
    never: typeTestOf(checker, 'getNeverType')?.(type) === true,
    numberLike: type.isNumberLiteral() || isNumber === true,
    unknown: isUnknownType(checker, type),
    typeParameter: isTypeParameterType(type),
    base: base === undefined ? undefined : checker.typeToString(base),
    arguments: typeArgumentsOf(checker, type).map((argument) => checker.typeToString(argument)),
  };
}

function answersOf(
  checker: TypeChecker,
  samples: ReadonlyMap<string, Type>,
): Record<string, Answer> {
  return Object.fromEntries([...samples].map(([name, type]) => [name, answerOf(checker, type)]));
}

function sampleProgram(): Program {
  const config = readConfigFile(join(TYPED_FIXTURE_DIR, 'tsconfig.json'), (file) =>
    sys.readFile(file),
  );
  const parsed = parseJsonConfigFileContent(config.config, sys, TYPED_FIXTURE_DIR);
  const base = createCompilerHost(parsed.options);
  const host = {
    ...base,
    fileExists: (file: string) => file === SAMPLE_FILE || base.fileExists(file),
    getSourceFile: (...given: Parameters<typeof base.getSourceFile>) =>
      given[0] === SAMPLE_FILE
        ? createSourceFile(SAMPLE_FILE, SAMPLE_SOURCE, given[1], true)
        : base.getSourceFile(...given),
  };
  return createProgram({
    rootNames: [...parsed.fileNames, SAMPLE_FILE],
    options: parsed.options,
    host,
  });
}

const PROGRAM = sampleProgram();
const CHECKER = PROGRAM.getTypeChecker();

function declaredNames(statement: Node): readonly Node[] {
  if (isVariableStatement(statement)) {
    return statement.declarationList.declarations.map((declaration) => declaration.name);
  }
  return isFunctionDeclaration(statement)
    ? statement.parameters.map((parameter) => parameter.name)
    : [];
}

function realSamples(): ReadonlyMap<string, Type> {
  const statements = PROGRAM.getSourceFile(SAMPLE_FILE)?.statements ?? [];
  return new Map(
    [...statements]
      .flatMap((statement) => declaredNames(statement))
      .map((name) => [name.getText(), CHECKER.getTypeAtLocation(name)]),
  );
}

function targetNameOf(name: string): string | undefined {
  const source = PROGRAM.getSourceFile(SAMPLE_FILE);
  ok(source !== undefined);
  const module = CHECKER.getSymbolAtLocation(source);
  ok(module !== undefined);
  const symbol = CHECKER.getExportsOfModule(module).find((found) => found.getName() === name);
  expect(symbol, name).toBeDefined();
  return symbol === undefined ? undefined : aliasTargetOf(CHECKER, symbol)?.getName();
}

const FLAG_NAMES = [
  'Any',
  'Unknown',
  'Never',
  'Number',
  'NumberLiteral',
  'String',
  'StringLiteral',
  'TypeParameter',
  'Substitution',
  'Intersection',
  'Union',
  'Object',
] as const;

type FlagName = (typeof FLAG_NAMES)[number];
type FlagTable = (name: FlagName) => number;

const TYPESCRIPT_6_0_3_NUMBERS: Readonly<Record<FlagName, number>> = {
  Any: 1,
  Unknown: 2,
  Never: 262_144,
  Number: 64,
  NumberLiteral: 2_048,
  String: 32,
  StringLiteral: 1_024,
  TypeParameter: 524_288,
  Substitution: 16_777_216,
  Intersection: 268_435_456,
  Union: 134_217_728,
  Object: 1_048_576,
};

const TYPESCRIPT_6_0_3: FlagTable = (name) => TYPESCRIPT_6_0_3_NUMBERS[name];

const SEEDS: readonly number[] = [7, 1_484, 90_210];
const MULTIPLIER = 48_271;
const MODULUS = 2_147_483_647;

function scrambled(seed: number): FlagTable {
  let state = seed;
  const ranked = FLAG_NAMES.map((name) => {
    state = (state * MULTIPLIER) % MODULUS;
    return { name, rank: state };
  }).toSorted((first, second) => first.rank - second.rank);
  const numbers = new Map(ranked.map(({ name }, index) => [name, 2 ** index]));
  return (name) => numbers.get(name) ?? 0;
}

interface Shape {
  readonly flag: FlagName;
  readonly printed: string;
  readonly named?: boolean;
  readonly reference?: 'interface' | 'tuple';
  readonly members?: readonly string[];
  readonly aliasMembers?: readonly string[];
  readonly base?: string;
}

function generic(
  printed: string,
  reference: NonNullable<Shape['reference']>,
  ...members: readonly string[]
): Shape {
  return { flag: 'Object', printed, reference, members };
}

const SHAPES: Readonly<Record<string, Shape>> = {
  anyValue: { flag: 'Any', printed: 'any' },
  unknownValue: { flag: 'Unknown', printed: 'unknown' },
  aliasedUnknown: { flag: 'Unknown', printed: 'unknown' },
  neverValue: { flag: 'Never', printed: 'never' },
  numberValue: { flag: 'Number', printed: 'number' },
  one: { flag: 'NumberLiteral', printed: '1' },
  text: { flag: 'String', printed: 'string' },
  word: { flag: 'StringLiteral', printed: '"unknown"' },
  wideUnion: { flag: 'Union', printed: '{} | null | undefined' },
  list: generic('string[]', 'interface', 'text'),
  pair: generic('readonly [string, number]', 'tuple', 'text', 'numberValue'),
  box: { ...generic('Box<number>', 'interface', 'numberValue'), named: true },
  wrapped: { flag: 'Object', printed: 'Wrapped<string>', named: true, aliasMembers: ['text'] },
  bare: { flag: 'TypeParameter', printed: 'T', named: true },
  both: { flag: 'Intersection', printed: 'A & B' },
  softened: { flag: 'Substitution', printed: 'NoInfer<T>', base: 'bare' },
};

interface Stubs {
  readonly checker: TypeChecker;
  readonly samples: ReadonlyMap<string, Type>;
  readonly printed: string[];
  readonly called: Type[];
}

interface Stubbed {
  readonly shape: Shape;
  readonly members: Type[];
}

const STUBBED = new WeakMap<Type, Stubbed>();

function stubbed(type: Type): Stubbed {
  const found = STUBBED.get(type);
  ok(found !== undefined);
  return found;
}

function isType(value: unknown): value is Type {
  return typeof value === 'object' && value !== null && 'flags' in value;
}

function isChecker(value: unknown): value is TypeChecker {
  return isRecordOrArray(value);
}

function stubsFor(table: FlagTable, hidden: readonly string[] = []): Stubs {
  const built = new Map<string, Type>();
  const printed: string[] = [];
  const called: Type[] = [];
  const build = (name: string): Type => {
    const known = built.get(name);
    if (known !== undefined) return known;
    const shape = SHAPES[name] ?? { flag: 'Object', printed: name };
    const members = (shape.members ?? []).map((member) => build(member));
    const type = {
      flags: table(shape.flag),
      objectFlags: table('Object'),
      getSymbol: () => (shape.named === true ? { name } : undefined),
      isTypeParameter: () => shape.flag === 'TypeParameter',
      isIntersection: () => shape.flag === 'Intersection',
      isNumberLiteral: () => shape.flag === 'NumberLiteral',
      ...(shape.reference === undefined
        ? {}
        : { target: { isClassOrInterface: () => shape.reference === 'interface' } }),
      ...(shape.aliasMembers === undefined
        ? {}
        : { aliasTypeArguments: shape.aliasMembers.map((member) => build(member)) }),
      ...(shape.base === undefined ? {} : { baseType: build(shape.base) }),
    };
    ok(isType(type));
    STUBBED.set(type, { shape, members });
    built.set(name, type);
    return type;
  };
  const samples = new Map(Object.keys(SHAPES).map((name) => [name, build(name)]));
  const members: Record<string, unknown> = {
    getAnyType: () => build('anyValue'),
    getNeverType: () => build('neverValue'),
    getNumberType: () => build('numberValue'),
    getUnknownType: () => build('unknownValue'),
    typeToString: (type: Type) => {
      printed.push(stubbed(type).shape.printed);
      return stubbed(type).shape.printed;
    },
    getTypeArguments: (type: Type) => {
      called.push(type);
      return stubbed(type).members;
    },
    isTupleType: (type: Type) => stubbed(type).shape.reference === 'tuple',
  };
  const checker = Object.fromEntries(
    Object.entries(members).filter(([name]) => !hidden.includes(name)),
  );
  ok(isChecker(checker));
  return { checker, samples, printed, called };
}

function sampleOf(samples: ReadonlyMap<string, Type>, name: string): Type {
  const found = samples.get(name);
  ok(found !== undefined);
  return found;
}

describe('type flags on real TypeScript types', () => {
  const samples = realSamples();

  for (const [name, answer] of Object.entries(EXPECTED)) {
    it(`[TF-01] the tests and helpers answer for the real type of ${name}`, () => {
      expect(answerOf(CHECKER, sampleOf(samples, name))).toStrictEqual(answer);
    });
  }

  it('[TF-02] an exported alias resolves to the declaration it re-exports', () => {
    expect(targetNameOf('Renamed')).toBe('Box');
  });

  it('[TF-03] an exported declaration resolves to itself', () => {
    expect(targetNameOf('Box')).toBe('Box');
  });

  it('[TF-04] a name for a type without a declaration has no target', () => {
    expect(targetNameOf('Text')).toBeUndefined();
  });
});

describe('type flags with other flag numbers', () => {
  it('[TF-05] the answers hold with the flag numbers of TypeScript 6.0.3', () => {
    const stubs = stubsFor(TYPESCRIPT_6_0_3);

    expect(answersOf(stubs.checker, stubs.samples)).toStrictEqual(EXPECTED);
  });

  for (const seed of SEEDS) {
    it(`[TF-06] the answers hold with the flag numbers shuffled by seed ${String(seed)}`, () => {
      const stubs = stubsFor(scrambled(seed));

      expect(answersOf(stubs.checker, stubs.samples)).toStrictEqual(EXPECTED);
    });
  }
});

describe('type flags on a checker that cannot answer', () => {
  for (const getter of GETTERS) {
    it(`[TF-07] without ${getter} only that test is missing`, () => {
      const { checker } = stubsFor(TYPESCRIPT_6_0_3, [getter]);

      expect(GETTERS.filter((other) => typeTestOf(checker, other) === undefined)).toStrictEqual([
        getter,
      ]);
    });

    it(`[TF-08] a known type of ${getter} without numeric flags gives no test`, () => {
      const stubs = stubsFor(TYPESCRIPT_6_0_3);
      const checker = { ...stubs.checker, [getter]: () => ({}) };

      expect(typeTestOf(checker, getter)).toBeUndefined();
    });
  }

  it('[TF-09] without getUnknownType all three tests are there and unknown is still recognised', () => {
    const stubs = stubsFor(TYPESCRIPT_6_0_3, ['getUnknownType']);

    expect(
      GETTERS.filter((getter) => typeTestOf(stubs.checker, getter) === undefined),
    ).toStrictEqual([]);
    expect(isUnknownType(stubs.checker, sampleOf(stubs.samples, 'unknownValue'))).toBe(true);
    expect(isUnknownType(stubs.checker, sampleOf(stubs.samples, 'word'))).toBe(false);
  });

  it('[TF-10] a type with a symbol is not unknown and is not printed', () => {
    const stubs = stubsFor(TYPESCRIPT_6_0_3);

    expect(isUnknownType(stubs.checker, sampleOf(stubs.samples, 'box'))).toBe(false);
    expect(stubs.printed).toStrictEqual([]);
  });

  it('[TF-13] a type without a target is never read as a reference', () => {
    const stubs = stubsFor(TYPESCRIPT_6_0_3);
    const wrapped = sampleOf(stubs.samples, 'wrapped');

    expect(
      typeArgumentsOf(stubs.checker, wrapped).map((one) => stubs.checker.typeToString(one)),
    ).toStrictEqual(['string']);
    expect(stubs.called).toStrictEqual([]);
  });
});

const SOURCE_ROOT = fileURLToPath(new URL('../../src/', import.meta.url));
const READER_FILE = 'kit/type-flags.ts';
const FLAG_READ = /\.(?:flags|objectFlags)\b/u;
const FLAG_NUMBER = /\bFLAG_[A-Z_]+\s*=\s*\d/u;
const SYMBOL_FLAG_FILE = 'kit/undeclared-uses.ts';
const SYMBOL_FLAG_READ = 'symbol.flags & OPTIONAL_SYMBOL_FLAG';

function scannedFiles(): readonly string[] {
  return ['kit', 'rules']
    .flatMap((folder) =>
      readdirSync(join(SOURCE_ROOT, folder), { recursive: true, encoding: 'utf8' }).map(
        (file) => `${folder}/${file}`,
      ),
    )
    .filter((file) => file.endsWith('.ts') && file !== READER_FILE);
}

describe('flag numbers in the lint sources', () => {
  it('[TF-11] no rule or kit module outside the reader reads flags or writes a flag number', () => {
    const offending = scannedFiles().filter((file) => {
      const raw = readFileSync(join(SOURCE_ROOT, file), 'utf8');
      const text = file === SYMBOL_FLAG_FILE ? raw.replace(SYMBOL_FLAG_READ, '') : raw;
      return FLAG_READ.test(text) || FLAG_NUMBER.test(text);
    });

    expect(scannedFiles()).toContain('rules/no-floating-op.ts');
    expect(offending).toStrictEqual([]);
  });
});

describe('the optional symbol flag', () => {
  it("[TF-12] [regression] the optional symbol flag equals the compiler's SymbolFlags.Optional", () => {
    expect(OPTIONAL_SYMBOL_FLAG).toBe(SymbolFlags.Optional);
  });
});
