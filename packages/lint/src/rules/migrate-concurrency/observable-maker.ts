import { compatMarker } from '../../compat/table.ts';
import { asNode, isRecord, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { preserveComments } from './gate.ts';
import type { GateEdit } from './gate.ts';
import type { Held, ObservableEnv } from './observable-shared.ts';
import { around, lineBreakAt } from './observable-texts.ts';

export function typeArgumentOf(call: NodeRecord): NodeRecord | undefined {
  const list = call['typeArguments'];
  return isRecord(list) ? nodesOf(list['params'])[0] : undefined;
}

function typeEdits(
  env: ObservableEnv,
  id: NodeRecord,
  start: number,
  argument: NodeRecord,
): readonly GateEdit[] {
  const at = rangeOf(id)[1];
  const range = rangeOf(argument);
  const head: readonly [number, number] = [start, range[0]];
  const type = env.sourceCode.getText(asNode(argument));
  return [
    { range: [at, at], text: `: { current: ${type} }` },
    { range: head, text: preserveComments(env, head, '') },
    { range, text: '' },
  ];
}

export function makerEdits(
  env: ObservableEnv,
  held: Held,
  initial: NodeRecord,
  topic: string,
): readonly GateEdit[] {
  const { name, topicName, statement, id, value, call } = held;
  const [open, close] = around(initial);
  const next = lineBreakAt(env, statement);
  const end = rangeOf(statement)[1];
  const rest: readonly [number, number] = [rangeOf(initial)[1], end];
  const argument = typeArgumentOf(call);
  const start = rangeOf(value)[0];
  const from = argument === undefined ? start : rangeOf(argument)[1];
  const head: readonly [number, number] = [from, rangeOf(initial)[0]];
  const marker = `/** ${compatMarker('unbounded-capacity') ?? ''} */`;
  const made = `const ${topicName} = ${topic}<typeof ${name}.current>(${marker} Number.MAX_SAFE_INTEGER, { replay: 1 });`;
  const seeded = `${topicName}.tryPublish(${name}.current);`;
  const text = `${close} };${next}${made}${next}${seeded}`;
  return [
    ...(argument === undefined ? [] : typeEdits(env, id, start, argument)),
    { range: head, text: preserveComments(env, head, `{ current: ${open}`) },
    { range: rest, text: preserveComments(env, rest, text) },
  ];
}
