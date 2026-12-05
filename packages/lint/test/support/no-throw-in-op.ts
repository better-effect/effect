import assert from 'node:assert/strict';
import { plugin } from '../../src/presets.ts';
import type { InvalidCase } from '../harness.ts';
import type { ExpectedReport } from './cases.ts';

export const lines = (...rows: string[]): string => rows.join('\n');

export function thrown(line: number, column: number, name: string, output: string): ExpectedReport {
  return {
    messageId: 'throwInOp',
    data: { name },
    line,
    column,
    suggestions: [{ messageId: 'returnFail', output }],
  };
}

function pluginRule(name: string): NonNullable<(typeof plugin.rules)[string]> {
  const found = plugin.rules[name];
  assert(found !== undefined, `rule ${name} is not registered`);
  return found;
}

export const rule = pluginRule('no-throw-in-op');

export function plain(line: number, column: number, name: string): ExpectedReport {
  return {
    messageId: 'throwInOp',
    data: { name },
    line,
    column,
    suggestions: [],
  };
}

export interface Throwing {
  readonly before: readonly string[];
  readonly after: readonly string[];
}

export type Swap = readonly [from: string, to: string];

export function rewrite(
  before: readonly string[],
  access: string,
  ...swaps: readonly Swap[]
): Throwing {
  const returned = before.map((row) => row.replace(/throw (new .*);/, `return ${access}($1);`));
  const after = swaps.reduce((rows, [from, to]) => {
    const at = rows.findIndex((row) => row.includes(from));
    assert(at >= 0, `no line holds ${from}`);
    return rows.map((row, index) => (index === at ? row.replace(from, to) : row));
  }, returned);
  return { before, after };
}

export function throwingOp(
  head: string,
  params = '()',
  failure = 'NotFound({ id })',
): readonly string[] {
  const name = head.slice(head.lastIndexOf("('") + 2, -2);
  return [`export const ${name} = ${head}(async ${params} => {`, `  throw new ${failure};`, '});'];
}

export function throwingAfter(
  head: string,
  params: string,
  ...body: readonly string[]
): readonly string[] {
  const [open = '', throwRow = '', close = ''] = throwingOp(head, params);
  return [open, ...body, throwRow, close];
}

export const ADD_FAIL: Swap = ['async ()', 'async ({ fail })'];

export function throwingOps(
  prelude: readonly string[],
  ops: readonly Throwing[],
  report: typeof thrown,
): Pick<InvalidCase, 'code' | 'errors' | 'output'> {
  const written = (changed?: number): string =>
    lines(...prelude, ...ops.flatMap((one, at) => (at === changed ? one.after : one.before)));
  const code = written();
  const rows = code.split('\n');
  let from = prelude.length;
  const errors = ops.map((one, at) => {
    const row = rows.findIndex((text, index) => index >= from && text.includes('throw new '));
    from += one.before.length;
    const text = rows[row] ?? '';
    const name = /throw new (\w+)/.exec(text)?.[1] ?? '';
    return report(row + 1, text.indexOf('throw new ') + 1, name, written(at));
  });
  return { code, errors, output: null };
}

export const CLASSES: readonly string[] = [
  "import { NamedError, op } from '@better-effect/core';",
  "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
  "class Gone extends NamedError('Gone')<{ id: string }> {}",
  'declare const id: string;',
];

export const WITH_FAIL: readonly string[] = [...CLASSES, "const fail = (): string => 'missing';"];
