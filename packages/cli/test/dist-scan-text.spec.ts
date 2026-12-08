import { describe, expect, it } from '@rstest/core';
import { checkSideEffects, scanBuiltText } from '../src/dist-scan.ts';
import { awaitAt, sideFinding } from './support/dist-scan-fixtures.ts';

const SHAPE_MESSAGE =
  'sideEffects must be false or list exactly one file as a ./ path inside the package, without patterns';

describe('scanBuiltText', () => {
  it('[DS-01] a module-level await is reported at its line', () => {
    expect(scanBuiltText('dist/a.js', 'const x = await load();')).toStrictEqual([
      awaitAt('dist/a.js', 1, expect.stringContaining('top-level await')),
    ]);
  });

  it('[DS-02] for await and await using at module level are each one finding', () => {
    expect(scanBuiltText('dist/a.js', 'for await (const item of source) {}')).toStrictEqual([
      awaitAt('dist/a.js', 1),
    ]);
    const using = 'const a = 1;\nconst b = 2;\nawait using handle = open();';
    expect(scanBuiltText('dist/b.js', using)).toStrictEqual([awaitAt('dist/b.js', 3)]);
  });

  it('[DS-03] await inside a module-level block, if or try is reported', () => {
    const text = [
      '{',
      '  await a();',
      '}',
      'if (ready) {',
      '  await b();',
      '}',
      'try {',
      '  await c();',
      '} catch {}',
    ].join('\n');
    expect(scanBuiltText('dist/a.js', text)).toStrictEqual([
      awaitAt('dist/a.js', 2),
      awaitAt('dist/a.js', 5),
      awaitAt('dist/a.js', 8),
    ]);
  });

  it('[DS-04] a using declaration inside a function is left in the output', () => {
    expect(scanBuiltText('dist/a.js', 'function f() { using handle = open(); }')).toStrictEqual([
      awaitAt('dist/a.js', 1, expect.stringContaining('`using` declaration left in the output')),
    ]);
  });

  it('[DS-05] await only inside async function bodies is not reported', () => {
    const text = [
      'async function f() { await a(); }',
      'const g = async () => { await b(); };',
      'class C { async m() { await c(); } }',
      'const o = { async n() { await d(); } };',
    ].join('\n');
    expect(scanBuiltText('dist/a.js', text)).toStrictEqual([]);
  });

  it('[DS-06] await in a part that runs when a class or object is defined is reported', () => {
    const reported = [
      'class C { [await key()]() {} }',
      'class D extends (await base()) {}',
      'const o = { async [await key()]() {} };',
      '@(await deco()) class E {}',
    ];
    for (const text of reported) {
      expect(scanBuiltText('dist/a.js', text)).toStrictEqual([awaitAt('dist/a.js', 1)]);
    }
    const quiet = [
      'class C { async [key()]() { await body(); } }',
      'class D extends base() { async m() { await body(); } }',
      'const o = { async [key()]() { await body(); } };',
      '@(deco()) class E { async m() { await body(); } }',
    ];
    for (const text of quiet) {
      expect(scanBuiltText('dist/a.js', text)).toStrictEqual([]);
    }
  });

  it('[DS-07] await and using inside strings, templates and comments are not code', () => {
    const text = [
      "const a = 'await b; using x = y;';",
      'const c = `await d; using x = ${a};`;',
      '// await e; using x = f;',
      '/* await g();',
      '   using x = h(); */',
    ].join('\n');
    expect(scanBuiltText('dist/a.js', text)).toStrictEqual([]);
  });

  it('[DS-19] [regression] a file without import or export is still read as a module', () => {
    const texts = ['await (value);', 'await [first, second];', 'await (async () => {})();'];
    expect(texts.map((text) => scanBuiltText('dist/a.js', text))).toStrictEqual(
      texts.map(() => [awaitAt('dist/a.js', 1)]),
    );
  });
});

describe('checkSideEffects', () => {
  it('[DS-08] the manifest side-effect entry has one allowed shape', () => {
    const allowed: readonly unknown[] = [
      { sideEffects: false },
      { sideEffects: ['./dist/setup.js'] },
      { sideEffects: ['./..setup.js'] },
    ];
    for (const value of allowed) {
      expect(checkSideEffects('package.json', value)).toStrictEqual([]);
    }
    const patterns = ['*', '?', '[', ']', '{', '}', '!'].map((char) => ({
      sideEffects: [`./dist/a${char}.js`],
    }));
    const refused: readonly unknown[] = [
      { sideEffects: true },
      {},
      { sideEffects: [] },
      { sideEffects: ['./a.js', './b.js'] },
      { sideEffects: ['./dist/*.js'] },
      ...patterns,
      { sideEffects: ['setup.js'] },
      { sideEffects: ['./../outside.js'] },
      { sideEffects: ['./dist/../../outside.js'] },
      { sideEffects: ['./dist/./setup.js'] },
      { sideEffects: ['./dist//setup.js'] },
      { sideEffects: ['./dist\\setup.js'] },
    ];
    expect(refused.map((value) => checkSideEffects('package.json', value))).toStrictEqual(
      refused.map(() => [sideFinding(SHAPE_MESSAGE)]),
    );
  });
});
