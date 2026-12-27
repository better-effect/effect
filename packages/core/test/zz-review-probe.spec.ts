import { describe, expect, it } from '@rstest/core';
import { parseJsonObject } from '../../kernel/test/support/files.ts';
import { runNode } from '../../kernel/test/support/node-child.ts';

const SHIM = JSON.stringify(new URL('../src/shim.ts', import.meta.url).href);
const LOAD_SHIM = `await import(${SHIM});`;

function child(lines: readonly string[]) {
  const script = [...lines, 'process.stdout.write(JSON.stringify(out));'].join('\n');
  const result = runNode([
    '--conditions=@better-effect/source',
    '--input-type=module',
    '-e',
    script,
  ]);
  return {
    stderr: result.stderr,
    output: result.stdout === '' ? {} : parseJsonObject(result.stdout),
  };
}

describe('review probe', () => {
  it('F01 a mixed join keeps the first abort reason', () => {
    const seen = child([
      'const Host = AbortController;',
      'delete globalThis.AbortController;',
      'delete globalThis.AbortSignal;',
      LOAD_SHIM,
      'const run = (order, nested) => {',
      '  const a = new Host();',
      '  const b = new AbortController();',
      "  a.signal.addEventListener('abort', () => b.abort('b'));",
      '  const first = nested ? AbortSignal.any([a.signal]) : a.signal;',
      "  const joined = AbortSignal.any(order === 'ab' ? [first, b.signal] : [b.signal, first]);",
      '  const heard = [];',
      "  joined.addEventListener('abort', () => heard.push(joined.reason));",
      "  a.abort('a');",
      '  return heard;',
      '};',
      "const out = { all: [run('ab', false), run('ba', false), run('ab', true), run('ba', true)] };",
    ]);
    expect(seen).toStrictEqual({ stderr: '', output: { all: [['a'], ['a'], ['a'], ['a']] } });
  });

  it('F02 a synthetic event does not use up the protected subscription', () => {
    const seen = child([
      'delete AbortSignal.any;',
      LOAD_SHIM,
      'const run = (joins) => {',
      '  const a = new AbortController();',
      "  a.signal.addEventListener('abort', (event) => {",
      '    if (a.signal.aborted) event.stopImmediatePropagation();',
      '  });',
      '  const joined = Array.from({ length: joins }, () => AbortSignal.any([a.signal]));',
      "  a.signal.addEventListener('abort', () => undefined);",
      "  a.signal.dispatchEvent(new Event('abort'));",
      "  a.signal.dispatchEvent(new Event('abort'));",
      '  const live = joined.map((signal) => signal.aborted);',
      "  a.abort('a');",
      '  return { live, after: joined.map((signal) => signal.reason) };',
      '};',
      'const out = { one: run(1), two: run(2) };',
    ]);
    expect(seen).toStrictEqual({
      stderr: '',
      output: {
        one: { live: [false], after: ['a'] },
        two: { live: [false, false], after: ['a', 'a'] },
      },
    });
  });

  it('stopped chain keeps the outer reason in all six orders', () => {
    const seen = child([
      'delete AbortSignal.any;',
      LOAD_SHIM,
      "const orders = ['abc', 'acb', 'bac', 'bca', 'cab', 'cba'];",
      'const all = orders.map((order) => {',
      '  const by = { a: new AbortController(), b: new AbortController(), c: new AbortController() };',
      "  by.a.signal.addEventListener('abort', (event) => {",
      '    event.stopImmediatePropagation();',
      "    by.b.abort('b');",
      '  });',
      "  by.b.signal.addEventListener('abort', () => by.c.abort('c'));",
      '  const joined = AbortSignal.any([...order].map((name) => by[name].signal));',
      "  by.a.abort('a');",
      '  return joined.reason;',
      '});',
      'const out = { all };',
    ]);
    expect(seen).toStrictEqual({ stderr: '', output: { all: ['a', 'a', 'a', 'a', 'a', 'a'] } });
  });
});
