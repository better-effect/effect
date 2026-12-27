import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { noUnboundedRetryRule } from '../../src/rules/no-unbounded-retry.ts';

const LOAD = 'declare const load: unknown;';
const HEAD = ["import { retry } from '@better-effect/schedule';", LOAD];
const NAMESPACE = ["import * as sched from '@better-effect/schedule';", LOAD];
const RENAMED = ["import { retry as again } from '@better-effect/schedule';", LOAD];
const CALL = 'retry(load, { times: Infinity })';

function quiet(name: string, body: readonly string[], head = HEAD): ValidCase {
  return { name, code: [...head, ...body].join('\n') };
}

function reported(name: string, body: readonly string[], head = HEAD): InvalidCase {
  const errors = body.flatMap((row, index) => {
    const start = row.indexOf('times:');
    if (start === -1) return [];
    return [{ messageId: 'unboundedRetry', line: head.length + index + 1, column: start + 1 }];
  });
  return { name, code: [...head, ...body].join('\n'), errors, output: null };
}

const valid: readonly ValidCase[] = [
  quiet('local parameter callee', [`function f(retry: Function) { return ${CALL}; }`]),
  quiet('local const callee', [`function f() { const retry = load; return ${CALL}; }`]),
  quiet('local nested var callee', [`function f() { { var retry = load; } return ${CALL}; }`]),
  quiet('marked object pattern parameter', [`function f(/** @deprecated */ { x = ${CALL} }) {}`]),
  quiet('marked array pattern parameter', [`function f(/** @deprecated */ [x = ${CALL}]) {}`]),
  quiet('marked arrow pattern parameter', [`const f = (/** @deprecated */ { x = ${CALL} }) => x;`]),
  quiet('marked rest pattern parameter', [`function f(/** @deprecated */ ...[x = ${CALL}]) {}`]),
  quiet('marked outer declaration of an assignment', [
    'let x;',
    '/** @deprecated */',
    `function f() { [x = ${CALL}] = []; }`,
  ]),
  quiet('compact tag', [`/**@deprecated*/ const x = ${CALL};`]),
  quiet('tag after inline code', ['/** Use `load`. @deprecated */', `const x = ${CALL};`]),
  quiet('tag after a fence', [
    '/**',
    ' * ```ts',
    ' * load();',
    ' * ```',
    ' * @deprecated',
    ' */',
    `const x = ${CALL};`,
  ]),
  quiet('tag after a stray backtick', [
    '/**',
    ' * A stray ` mark.',
    ' * @deprecated Use `load`.',
    ' */',
    `const x = ${CALL};`,
  ]),
];

const invalid: readonly InvalidCase[] = [
  reported('body const beside a parameter default', [
    `function f(x = ${CALL}) { const retry = load; return [x, retry]; }`,
  ]),
  reported('nested var beside a parameter default', [
    `function f(x = ${CALL}) { { var retry = load; } return x; }`,
  ]),
  reported('body function beside a parameter default', [
    `function f(x = ${CALL}) { function retry() {} return x; }`,
  ]),
  reported('arrow let beside a parameter default', [
    `const f = (x = ${CALL}) => { let retry = load; return [x, retry]; };`,
  ]),
  reported(
    'renamed import beside a body const',
    ['function f(x = again(load, { times: Infinity })) { const again = load; return x; }'],
    RENAMED,
  ),
  reported(
    'namespace import beside a body const',
    ['function f(x = sched.retry(load, { times: Infinity })) { const sched = load; return x; }'],
    NAMESPACE,
  ),
  reported('type-only namespace named retry', [
    'namespace Outer {',
    '  namespace retry { export type A = 1; }',
    `  export const a = ${CALL};`,
    '}',
  ]),
  reported(
    'type-only namespace named sched',
    [
      'namespace Outer {',
      '  namespace sched { export type A = 1; }',
      '  export const a = sched.retry(load, { times: Infinity });',
      '}',
    ],
    NAMESPACE,
  ),
  reported('array assignment default', ['let x;', `[/** @deprecated */ x = ${CALL}] = [];`]),
  reported('renamed object assignment default', [
    'let x;',
    `({ a: /** @deprecated */ x = ${CALL} } = {});`,
  ]),
  reported('shorthand assignment default', [
    'let x;',
    `({ /** @deprecated */ x = ${CALL} } = {});`,
  ]),
  reported('nested assignment default', ['let x;', `[[/** @deprecated */ x = ${CALL}]] = [];`]),
  reported('computed assignment key', ['let x;', `({ /** @deprecated */ [${CALL}]: x } = {});`]),
  reported('for-of assignment default', [
    'let x;',
    `for ([/** @deprecated */ x = ${CALL}] of []) {}`,
  ]),
  reported('tag in inline code', [
    '/** Returns the literal `use @deprecated here`. */',
    `const x = ${CALL};`,
  ]),
  reported('tag alone in inline code', ['/** Mentions ` @deprecated `. */', `const x = ${CALL};`]),
  reported('tag in a fence', [
    '/**',
    ' * ```ts',
    ' * const s = " @deprecated ";',
    ' * ```',
    ' */',
    `const x = ${CALL};`,
  ]),
  reported('longer tags', [
    '/** @deprecated-since 2 */',
    `const x = ${CALL};`,
    '/** @deprecatedSince 2 */',
    `const y = ${CALL};`,
  ]),
];

runRuleCases(
  'no-unbounded-retry',
  noUnboundedRetryRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
