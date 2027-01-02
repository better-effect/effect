import { asNode, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { lineEnding } from '../migrate-imports/support.ts';
import { preserveComments } from './gate.ts';
import type { GateEdit } from './gate.ts';
import type { ObservableEnv } from './observable-shared.ts';

const NO_BREAK_AFTER: ReadonlySet<string> = new Set(['return', 'throw', 'yield']);

export function around(node: NodeRecord): readonly [string, string] {
  return node['type'] === 'SequenceExpression' ? ['(', ')'] : ['', ''];
}

export function lineBreakAt(env: ObservableEnv, node: NodeRecord): string {
  const source = env.sourceCode.text;
  const [start] = rangeOf(node);
  const before = source.slice(source.lastIndexOf('\n', start - 1) + 1, start);
  const indent = /^\s*/u.exec(before)?.[0] ?? '';
  return `${lineEnding(source)}${indent}`;
}

export function calledWith(callback: NodeRecord, value: string): string {
  return nodesOf(callback['params']).length === 0 ? '()' : `(${value})`;
}

function hasLineBreak(text: string): boolean {
  return /[\n\r\u2028\u2029]/u.test(text);
}

export function bracketsAt(
  env: ObservableEnv,
  node: NodeRecord,
  range: readonly [number, number],
): readonly [string, string] {
  const before = env.sourceCode.getTokenBefore(asNode(node));
  if (before === null || !NO_BREAK_AFTER.has(before.value)) return ['', ''];
  const isApart = hasLineBreak(env.sourceCode.text.slice(before.range[1], rangeOf(node)[0]));
  return !isApart && hasLineBreak(preserveComments(env, range, '')) ? ['(', ')'] : ['', ''];
}

export function split(
  env: ObservableEnv,
  whole: NodeRecord,
  kept: NodeRecord,
  texts: readonly [string, string],
  carried?: readonly [number, number],
): readonly GateEdit[] {
  const [start, end] = rangeOf(whole);
  const [keptStart, keptEnd] = rangeOf(kept);
  const head: readonly [number, number] = [start, keptStart];
  const tail: readonly [number, number] = [keptEnd, end];
  const [open, close] = bracketsAt(env, whole, head);
  const opening =
    carried === undefined
      ? preserveComments(env, head, texts[0])
      : preserveComments(
          env,
          [start, carried[0]],
          preserveComments(env, [carried[1], keptStart], texts[0]),
        );
  return [
    { range: head, text: `${open}${opening}` },
    { range: tail, text: `${preserveComments(env, tail, texts[1])}${close}` },
  ];
}
