import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { SAMPLE_FILE, lint, reportsOf } from './support/module-state-lint.ts';

const JOIN = 'function join(this: {items: number[]}) { return this.items.length; } ';
const RETURN = ' function read(): number[] { return X; }';
const BRANCH = 'flag ? { n: 1 } as const : { n: 2 } as const';
const OUTER = 'const X: { readonly a: { n: number } } = Object.freeze(';
const LIST = 'type List = number[]; ';
const CHILD = ' function read(): number[] { return X.a; }';
const SAFE = ' function read(): readonly number[] { return X; }';
const CHECKED = 'const X = [1] satisfies readonly number[];';
const VIRTUAL = '/virtual/check.ts';

function unsafeLists(): readonly string[] {
  return [
    `const X = [1] satisfies object;${RETURN}`,
    `${LIST}const X = [1] satisfies List;${RETURN}`,
    `${LIST}const X = [1] as List;${RETURN}`,
    `${LIST}const X: List = [1];${RETURN}`,
    `${LIST}const X = <List>[1];${RETURN}`,
    `type Table = { a: number[] }; const X: Table = Object.freeze({ a: [1] });${CHILD}`,
    `${LIST}const X = { a: [1] as List } as const;${CHILD}`,
    `const X = Object.freeze<{ a: number[] }>({ a: [1] });${CHILD}`,
    `const X = Object.freeze({ a: [1] } as { a: number[] });${CHILD}`,
    `const X = Object.freeze({ a: [1] } satisfies { a: number[] });${CHILD}`,
    `const X = ([1] as number[]) satisfies readonly number[];${RETURN}`,
    `${CHECKED}${RETURN}`,
    `type ReadonlyArray<T> = T[]; const X = [1] satisfies ReadonlyArray<number>;${RETURN}`,
  ];
}

function diagnostics(sources: readonly string[]): readonly number[] {
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ESNext,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const fromDisk = host.getSourceFile.bind(host);
  const code = sources.map((source) => `{ ${source} }`).join('\n');
  host.getSourceFile = (name, version) =>
    name === VIRTUAL ? ts.createSourceFile(name, code, version) : fromDisk(name, version);
  const program = ts.createProgram([VIRTUAL], options, host);
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => diagnostic.code);
}

function fixed(source: string): string {
  const fixes = lint(source).flatMap((message) => (message.fix === undefined ? [] : [message.fix]));
  return fixes
    .toSorted((left, right) => right.range[0] - left.range[0])
    .reduce(
      (text, { range, text: added }) => text.slice(0, range[0]) + added + text.slice(range[1]),
      source,
    );
}

function expectLiteral(source: string, ...locations: readonly string[]): void {
  expect(reportsOf(source), source).toStrictEqual(
    locations.map((token) => ['unfrozenLiteral', 1, source.indexOf(token) + 1]),
  );
}

describe('module state protection and repairs', () => {
  it('[MSP-4590-1] a rest union contributes elements to a readonly tuple', () => {
    for (const label of ['', 'tail: ']) {
      expectLiteral(`const X: readonly [...${label}(string[] | number[])] = [1];`);
      expectLiteral(`const X: readonly [...${label}(string[][] | number[][])] = [[1]];`, '[[1]]');
      expectLiteral(`const X: readonly [...${label}(string[] | number[][])] = [[1]];`, '[[1]]');
    }
  });

  it('[MSP-4590-2] a getter alone protects only a readonly return', () => {
    expectLiteral('const X: { get a(): readonly number[] } = { a: [1] };');
    expectLiteral('const X: { get a(): number[] } = { a: [1] };', '{ a:');
    expectLiteral(
      'const X: { get a(): readonly number[]; set a(v: readonly number[]) } = { a: [1] };',
      '{ a:',
    );
  });

  it('[MSP-4590-3] declared properties remain writable through both conditional results', () => {
    expectLiteral(
      `declare const flag: boolean; const X: { n: number } = ${BRANCH}; X.n++;`,
      '{ n: 1',
      '{ n: 2',
    );
    expectLiteral(`class C { static readonly X: { n: number } = ${BRANCH}; }`, '{ n: 1', '{ n: 2');
    expectLiteral(`const X = ${BRANCH};`);
    expectLiteral(`const X: { readonly n: number } = ${BRANCH};`);
  });

  it('[MSP-4590-4] a declared property remains writable through a logical fallback', () => {
    for (const op of ['??', '||', '&&']) {
      expectLiteral(`const X: { n: number } = other ${op} { n: 1 } as const;`, '{ n: 1');
    }
  });

  it('[MSP-4590-5] a shallow freeze leaves writable children exposed', () => {
    expectLiteral(`${OUTER}{ a: { n: 1 } as const }); X.a.n++;`, '{ n: 1');
    expectLiteral(`${OUTER}{ a: { n: 1 } } as const); X.a.n++;`, '{ n: 1');
    expectLiteral(
      'const X: readonly { n: number }[] = Object.freeze([{ n: 1 } as const]); X[0].n++;',
      '{ n: 1',
    );
    expectLiteral(`${OUTER}{ a: Object.freeze({ n: 1 }) });`);
    expectLiteral('const X = Object.freeze({ a: { n: 1 } as const });');
  });

  it('[MSP-4590-12] the outer result type controls asserted children and arms', () => {
    const pair = '{ a: { n: number } }';
    const value = '{ a: { n: 1 } as const }';
    const second = '{ a: { n: 2 } as const }';
    const flag = 'declare const flag: boolean; ';
    const other = 'declare const other: { n: number } | undefined; ';
    const fallback = '(other ?? { n: 1 } as const)';
    const rows = [
      `const X = Object.freeze(${value} as ${pair}); X.a.n++;`,
      `${flag}const X = (${BRANCH}) as { n: number }; X.n++;`,
      `${other}const X = ${fallback} as { n: number }; X.n++;`,
      `const X = Object.freeze<${pair}>(${value}); X.a.n++;`,
      `const X = Object.freeze(<${pair}>${value}); X.a.n++;`,
      `${flag}const X = <{ n: number }>(${BRANCH}); X.n++;`,
      `const X = Object.freeze(${value}) as ${pair}; X.a.n++;`,
      `const X = globalThis.Object.freeze<${pair}>(${value}); X.a.n++;`,
      `const X: ${pair} = Object.freeze(${value} as const); X.a.n++;`,
      `const X = Object.freeze<${pair}>(${value} as const); X.a.n++;`,
      `class C { static readonly X = Object.freeze<${pair}>(${value}); } C.X.a.n++;`,
      `const X = Object.freeze<${pair}>(Object.freeze(${value})); X.a.n++;`,
      `${flag}const X = Object.freeze<${pair}>(flag ? ${value} : ${second}); X.a.n++;`,
    ];
    expect(rows.map((code) => reportsOf(code))).toStrictEqual(
      rows.map((code) =>
        ['{ n: 1', '{ n: 2']
          .filter((token) => code.includes(token))
          .map((token) => ['unfrozenLiteral', 1, code.indexOf(token) + 1]),
      ),
    );
  });

  it('[MSP-4590-13] a real freeze and inferred readonly children stay protected', () => {
    expectLiteral('const X = Object.freeze({ a: { n: 1 } as const });');
    expectLiteral('const X = ({ a: [1] } as const) satisfies object;');
    expectLiteral('const X = Object.freeze<{ a: { n: number } }>({ a: Object.freeze({ n: 1 }) });');
    expectLiteral('const X: { readonly n: number } = { n: 1 } as { n: number };');
    expectLiteral('const X = Object.freeze<{ a: { readonly n: number } }>({ a: { n: 1 } });');
    expectLiteral('const X = Object.freeze(flag ? { n: 1 } : { n: 2 });');
  });

  it('[MSP-4590-6] a named member leaves the known readonly sibling protected', () => {
    const type = '{ readonly row: Row; readonly list: readonly number[] }';
    expectLiteral(`const X: ${type} = { row: OTHER, list: [1] };`);
    expectLiteral(`const X: ${type} = { row: { n: 1 }, list: [1] };`, '{ n: 1');
  });

  it('[MSP-4590-7] only a known array receiver permits join narrowing', () => {
    for (const source of [
      `${JOIN}const X = {items: [1], join}; X.join();`,
      `${JOIN}const X = {data: {items: [1], join}}; X.data.join();`,
      `${JOIN}const X = {data: [1], ...other}; X.data.join();`,
      'const X = {data: OTHER}; X.data.join();',
      'const X = {data: [1]}; X.data?.join();',
      'const X = {data: [1], data: OTHER}; X.data.join();',
      'const X = {data: [1]}; X.data.join(); use(X);',
      'const X = {data: [1]}; X["data"].join();',
    ]) {
      expectLiteral(source, source.slice(source.indexOf('= {') + 2));
      expect(lint(source)[0]?.fix, source).toBeUndefined();
    }
    for (const source of ['const X = [1]; X.join();', 'const X = {data: [1]}; X.data.join();']) {
      const expected = source.replace(';', ' as const;');
      expect(fixed(source)).toBe(expected);
      expect(fixed(expected)).toBe(expected);
      expectLiteral(expected);
    }
  });

  it('[MSP-4590-8] a mutable list on the repair target prevents freezing', () => {
    const rows = unsafeLists();
    expect(rows.map((code) => reportsOf(code))).toStrictEqual(
      rows.map((code) => [['unfrozenLiteral', 1, code.indexOf('[1]') + 1]]),
    );
    expect(rows.map(fixed)).toStrictEqual(rows);
    for (const value of [
      '[1] satisfies number[]',
      '[1] as number[]',
      '<number[]>[1]',
      '([1] satisfies Array<number>) satisfies object',
      '[1] as [number]',
    ]) {
      for (const source of [`const X = ${value};`, `const X = { a: ${value} } as const;`]) {
        expectLiteral(source, '[1]');
        expect(lint(source)[0]?.fix, source).toBeUndefined();
      }
    }
  });

  it('[MSP-4590-14] [regression] safe private freezes preserve the exact edits', () => {
    const rewrites: readonly (readonly [string, string])[] = [
      [
        'const X = { a: 1 } satisfies object;',
        'const X = Object.freeze({ a: 1 } satisfies object);',
      ],
      ['const X: Table = { a: 1 };', 'const X: Table = Object.freeze({ a: 1 });'],
      [`${CHECKED}${SAFE}`, `const X = Object.freeze([1] satisfies readonly number[]);${SAFE}`],
    ];
    for (const [source, expected] of rewrites) {
      expect(fixed(source)).toBe(expected);
      expect(fixed(expected)).toBe(expected);
      expectLiteral(expected);
    }
  });

  it('[MSP-4590-9] calls and mutable list returns compile before and after repair', () => {
    const sources = [
      ...unsafeLists(),
      `${JOIN}const X = {items: [1], join}; X.join();`,
      `${JOIN}const X = {data: {items: [1], join}}; X.data.join();`,
      `${JOIN.replace('number[]', 'readonly number[]')}const X = {items: [1], join}; X.join();`,
      'const X = [1]; X.join();',
      'const X = {data: [1]}; X.data.join();',
      `const X = [1] satisfies number[];${RETURN}`,
      `const X: number[] = [1];${RETURN}`,
      'const X = { a: [1] satisfies number[] } as const; function read(): number[] { return X.a; }',
      `const X = [1] as number[];${RETURN}`,
      `const X = [1];${RETURN}`,
      `${CHECKED}${SAFE}`,
      'const X = {n: 1}; X.n + 1;',
    ];
    expect(diagnostics(sources)).toStrictEqual([]);
    expect(diagnostics(sources.map(fixed))).toStrictEqual([]);
  });

  it('[MSP-4590-15] [regression] Object bindings and source text constrain fixes', () => {
    for (const binding of [
      "import type { Object } from './types';",
      'const Object = other; function test(Object: object) { return Object; }',
    ]) {
      const code = `${binding} const X: Table = { a: 1 };`;
      expectLiteral(code, '{ a:');
      expect(fixed(code)).toBe(code);
    }
    const source = 'const X = { a: /* kept */ 1 } satisfies object;';
    const expected = 'const X = Object.freeze({ a: /* kept */ 1 } satisfies object);';
    expect(fixed(source)).toBe(expected);
    expectLiteral(expected);
  });

  it('[MSP-4590-10] [regression] previous getter, rest and setter cases stay covered', () => {
    expectLiteral('const X: Readonly<{ get a(): readonly number[] }> = { a: [1] };');
    expectLiteral('const X: Readonly<{ get a(): number[] }> = { a: [1] };', '{ a:');
    expectLiteral('const X: Readonly<{ set a(value: number[]) }> = { a: [1] };', '{ a:');
    expectLiteral('const X: Readonly<{ a(): void }> = { a() {} };');
    expectLiteral('const X: readonly [...Array<number>] = [1];');
    expectLiteral('const X: readonly [...Array<number[]>] = [[1]];', '[[1]]');
    expectLiteral('const X: readonly [head: string, ...tail: (readonly number[])[]] = ["a", [1]];');
    expectLiteral('const X: readonly [head: string, ...tail: number[][]] = ["a", OTHER];', '["a"');
    expectLiteral(
      'const X: readonly [head: string, ...tail: Array<number[]>] = ["a", OTHER];',
      '["a"',
    );
    expectLiteral('const X: Readonly<[head: string, ...tail: number[][]]> = ["a", OTHER];', '["a"');
  });

  it('[MSP-4590-11] [regression] nested regexes and wrapped defaults retain publication', () => {
    expectLiteral('class C { static r = Object.freeze({ r: /a/u }); }');
    expectLiteral('class C { static accessor r = Object.freeze({ r: /a/u }); }');
    const regex = 'export default Object.freeze({ r: /a/u });';
    expectLiteral(regex);
    expect(reportsOf(regex, SAMPLE_FILE, ['default'])).toStrictEqual([
      ['unfrozenRegex', 1, regex.indexOf('/a/') + 1],
    ]);
    for (const value of ['X satisfies object', 'X as object', '<object>X']) {
      const code = `const X = { n: 1 } as const; export default ${value};`;
      expectLiteral(code);
      expect(reportsOf(code, SAMPLE_FILE, ['default'])).toStrictEqual([
        ['unfrozenLiteral', 1, code.indexOf('{ n') + 1],
      ]);
    }
    for (const code of [
      'export default (class { static readonly a = [1] as const; });',
      'export default Object.freeze({ C: class { static readonly a = [1] as const; } });',
    ]) {
      expectLiteral(code);
      expect(reportsOf(code, SAMPLE_FILE, ['default'])).toStrictEqual([
        ['unfrozenLiteral', 1, code.indexOf('[1]') + 1],
      ]);
    }
  });
});
