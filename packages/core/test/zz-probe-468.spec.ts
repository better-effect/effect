import { describe, expect, it } from '@rstest/core';
import { parseJsonObject } from '../../kernel/test/support/files.ts';
import { runNode } from '../../kernel/test/support/node-child.ts';

function urlOf(relative: string): string {
  return JSON.stringify(new URL(relative, import.meta.url).href);
}

const LOAD_SHIM = `await import(${urlOf('../src/shim.ts')});`;
const LOAD_CORE = `const core = await import(${urlOf('../src/index.ts')});`;
const DROP_CLASSES = ['delete globalThis.AbortController;', 'delete globalThis.AbortSignal;'];
const DROP_ANY = 'delete AbortSignal.any;';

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

const ORDERS = [
  'const orders = [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];',
  'const nested = () => orders.map((order) => {',
  '  const all = [0, 1, 2].map(() => new AbortController());',
  "  all[0].signal.addEventListener('abort', () => all[1].abort('b'));",
  "  all[1].signal.addEventListener('abort', () => all[2].abort('c'));",
  '  const joined = AbortSignal.any(order.map((at) => all[at].signal));',
  "  all[0].abort('a');",
  '  return joined.reason;',
  '});',
  'const twice = () => [false, true].map((swap) => {',
  '  const a = new AbortController();',
  '  const b = new AbortController();',
  "  a.signal.addEventListener('abort', () => b.abort('b'));",
  '  const inner = AbortSignal.any([a.signal]);',
  '  const pair = [inner, b.signal];',
  '  const outer = AbortSignal.any(swap ? pair.reverse() : pair);',
  "  a.abort('a');",
  '  return [inner.reason, outer.reason];',
  '});',
  'const deep = () => {',
  '  const root = new AbortController();',
  '  let tail = root.signal;',
  '  let calls = 0;',
  "  tail.addEventListener('abort', () => { calls += 1; });",
  '  for (let at = 0; at < 10000; at += 1) {',
  '    tail = AbortSignal.any([tail]);',
  "    tail.addEventListener('abort', () => { calls += 1; });",
  '  }',
  "  root.abort('a');",
  '  return [calls, tail.reason];',
  '};',
];

const SIX_A = ['a', 'a', 'a', 'a', 'a', 'a'];
const BOTH_A = [
  ['a', 'a'],
  ['a', 'a'],
];

describe('probe 468', () => {
  it('[PROBE-01] host classes without any', () => {
    const seen = child([
      DROP_ANY,
      LOAD_SHIM,
      ...ORDERS,
      'const a = new AbortController();',
      'const b = new AbortController();',
      'const single = AbortSignal.any([a.signal]);',
      'const both = AbortSignal.any([a.signal, b.signal]);',
      "for (const signal of [single, both, a.signal]) signal.dispatchEvent(new Event('abort'));",
      'const live = [single.aborted, both.aborted];',
      "b.abort('b');",
      "a.abort('a');",
      'const c = new AbortController();',
      "c.signal.addEventListener('abort', (event) => event.stopImmediatePropagation());",
      'const stopped = AbortSignal.any([c.signal]);',
      "c.abort('c');",
      'const out = { live, results: [single.reason, both.reason], stopped: stopped.reason,',
      '  nested: nested(), twice: twice(), deep: deep() };',
    ]);
    expect(seen).toStrictEqual({
      stderr: '',
      output: {
        live: [false, false],
        results: ['a', 'b'],
        stopped: 'c',
        nested: SIX_A,
        twice: BOTH_A,
        deep: [10001, 'a'],
      },
    });
  });

  it('[PROBE-02] shim classes', () => {
    const seen = child([
      'const Host = AbortController;',
      'const retained = new Host();',
      ...DROP_CLASSES,
      LOAD_SHIM,
      LOAD_CORE,
      ...ORDERS,
      'const a = new AbortController();',
      'const b = new AbortController();',
      'const extra = typeof AbortSignal.follow;',
      'const joined = AbortSignal.any([a.signal, core.DEFAULT_SIGNAL]);',
      'const mixed = AbortSignal.any([retained.signal, b.signal]);',
      'const calls = [];',
      "a.signal.addEventListener('abort', () => calls.push('a'), { signal: retained.signal });",
      "b.signal.addEventListener('abort', () => calls.push('b'), { signal: retained.signal });",
      "retained.signal.dispatchEvent(new Event('abort'));",
      "a.abort('a');",
      "retained.abort('host');",
      "b.abort('b');",
      'const out = { extra, joined: joined.reason, shared: core.DEFAULT_SIGNAL.aborted,',
      '  mixed: mixed.reason, calls, nested: nested(), twice: twice(), deep: deep() };',
    ]);
    expect(seen).toStrictEqual({
      stderr: '',
      output: {
        extra: 'undefined',
        joined: 'a',
        shared: false,
        mixed: 'host',
        calls: ['a'],
        nested: SIX_A,
        twice: BOTH_A,
        deep: [10001, 'a'],
      },
    });
  });
});
