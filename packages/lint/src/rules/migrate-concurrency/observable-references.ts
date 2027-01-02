import { asNode, childNodes, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { emittedNameAt, isEmittedCallee } from '../../kit/emitted-names.ts';
import { awaitedUseOf, preserveComments, sameNode } from './gate.ts';
import type { GateEdit } from './gate.ts';
import { freshName, resolvedCallMember } from './gate-bindings.ts';
import {
  edited,
  isBlock,
  isCallOf,
  isWrittenUndefined,
  memberOf,
  onlyDeclaration,
  OPTION_VALUE,
  refused,
  UNDEFINED_VALUE,
  WRITES,
} from './observable-shared.ts';
import type { Held, ObservableEnv, Step, Write } from './observable-shared.ts';
import { around, bracketsAt, calledWith, lineBreakAt, split } from './observable-texts.ts';

const CALLS: ReadonlySet<string> = new Set([
  'AwaitExpression',
  'CallExpression',
  'NewExpression',
  'TaggedTemplateExpression',
]);

const AS_VALUE = 'it is used as a value';
const NOT_FOR_EACH = 'its changes are read by more than a plain `Stream.runForEach`';
const NO_PLAIN_CALLBACK =
  'the callback of `Stream.runForEach` is not an arrow that returns a plain op';
const NO_ARROW = 'its updater is not an inline arrow';

interface Place {
  readonly statement: NodeRecord;
  readonly result: string;
  readonly carried?: readonly [number, number];
}

function runsCode(node: NodeRecord): boolean {
  if (isFunctionNode(node)) return false;
  return CALLS.has(String(node['type'])) || childNodes(node).some(runsCode);
}

function placeOf(env: ObservableEnv, awaited: NodeRecord, name: string): Place | undefined {
  const parent = parentOf(awaited);
  if (parent?.['type'] === 'ExpressionStatement') return { statement: parent, result: '' };
  const declared = onlyDeclaration(awaited);
  if (declared === undefined) return undefined;
  const { statement, id } = declared;
  const target = `${String(statement['kind'])} ${env.sourceCode.getText(asNode(id))}`;
  return { statement, result: `${target} = ${name}.current;`, carried: rangeOf(id) };
}

function secondArgument(call: NodeRecord): NodeRecord | undefined {
  const [, argument, extra] = nodesOf(call['arguments']);
  return extra !== undefined || argument?.['type'] === 'SpreadElement' ? undefined : argument;
}

function writeTexts(held: Held, write: Write, argument: NodeRecord, result: string) {
  const { name, topicName } = held;
  const called = calledWith(argument, `${name}.current`);
  const [open, close] = write.applies ? ['(', `)${called}`] : around(argument);
  const before = write.reads === 'before' && result !== '' ? `${result} ` : '';
  const after = write.reads === 'after' && result !== '' ? ` ${result}` : '';
  return [
    `${before}${name}.current = ${open}`,
    `${close}; ${topicName}.tryPublish(${name}.current);${after}`,
  ] as const;
}

function writeEdits(
  env: ObservableEnv,
  held: Held,
  write: Write,
  argument: NodeRecord,
  place: Place,
): readonly GateEdit[] {
  const [head, tail] = writeTexts(held, write, argument, place.result);
  return isBlock(parentOf(place.statement))
    ? split(env, place.statement, argument, [head, tail], place.carried)
    : split(env, place.statement, argument, [`{ ${head}`, `${tail} }`], place.carried);
}

const readInside = (member: string): string =>
  `the result of \`${member}\` is read inside another expression`;

function resultReason(write: Write, argument: NodeRecord, member: string): string | undefined {
  if (write.reads === undefined) return readInside(member);
  return write.reads === 'before' && runsCode(argument)
    ? `the argument of \`${member}\` runs code between the read and the change`
    : undefined;
}

function argumentReason(
  write: Write,
  argument: NodeRecord,
  member: string,
  result: string,
): string | undefined {
  if (write.applies && argument['type'] !== 'ArrowFunctionExpression') return NO_ARROW;
  return result === '' ? undefined : resultReason(write, argument, member);
}

function writtenReason(env: ObservableEnv, write: Write, argument: NodeRecord): string | undefined {
  const written = write.applies ? argument['body'] : argument;
  if (isRecord(written) && isWrittenUndefined(written)) return UNDEFINED_VALUE;
  const typed = env.valueTypeOf(argument, write.applies);
  if (typed?.isOption === true) return OPTION_VALUE;
  return typed?.isAbsent === true ? UNDEFINED_VALUE : undefined;
}

function writeStep(env: ObservableEnv, held: Held, call: NodeRecord, member: string): Step {
  const write = WRITES.get(member);
  if (write === undefined) return refused(`\`${member}\` has no automatic rewrite`);
  const argument = secondArgument(call);
  if (argument === undefined) return refused(AS_VALUE);
  const awaited = awaitedUseOf(env, call)?.awaited;
  if (awaited === undefined) {
    return refused(`\`${member}\` needs the \`await use(...)\` of an op body around it`);
  }
  const place = placeOf(env, awaited, held.name);
  if (place === undefined) return refused(readInside(member));
  const reason =
    argumentReason(write, argument, member, place.result) ?? writtenReason(env, write, argument);
  return reason === undefined
    ? edited(...writeEdits(env, held, write, argument, place))
    : refused(reason);
}

function readStep(env: ObservableEnv, held: Held, call: NodeRecord, member: string): Step {
  const read = member === 'get' ? awaitedUseOf(env, call)?.awaited : call;
  if (read === undefined) {
    return refused('`get` needs the `await use(...)` of an op body around it');
  }
  const range = rangeOf(read);
  const [open, close] = bracketsAt(env, read, range);
  const text = preserveComments(env, range, `${held.name}.current`);
  return edited({ range, text: `${open}${text}${close}` });
}

function isPlainOp(env: ObservableEnv, factory: unknown): boolean {
  return (
    isRecord(factory) &&
    factory['type'] === 'CallExpression' &&
    !isRecord(factory['typeArguments']) &&
    isEmittedCallee(env.sourceCode, factory['callee'], 'op')
  );
}

function callbackStep(env: ObservableEnv, callback: NodeRecord): Step | undefined {
  const body = callback['body'];
  if (callback['type'] !== 'ArrowFunctionExpression' || callback['async'] === true) {
    return refused(NO_PLAIN_CALLBACK);
  }
  if (!isRecord(body) || body['type'] !== 'CallExpression') return refused(NO_PLAIN_CALLBACK);
  if (resolvedCallMember(body, env.bindings)?.module === 'Effect') return { kind: 'pending' };
  return isPlainOp(env, body['callee']) ? undefined : refused(NO_PLAIN_CALLBACK);
}

function subscriberTexts(
  env: ObservableEnv,
  held: Held,
  run: NodeRecord,
  callback: NodeRecord,
  op: string,
): readonly [string, string] {
  const fresh = (base: string): string =>
    freshName(env.sourceCode, (attempt) =>
      attempt === 0 ? base : `${base}${String(attempt + 1)}`,
    );
  const [ctx, updates, value] = [fresh('ctx'), fresh('updates'), fresh('value')];
  const next = lineBreakAt(env, run);
  return [
    [
      `${op}('${held.topicName}')(async (${ctx}) => {`,
      `  using ${updates} = ${held.topicName}.subscribe();`,
      '  for (;;) {',
      `    const ${value} = await ${updates}.receive({ signal: ${ctx}.signal });`,
      `    if (${value} === undefined) return;`,
      `    await ${ctx}.use((`,
    ].join(next),
    [`)${calledWith(callback, value)});`, '  }', '})'].join(next),
  ];
}

function streamStep(env: ObservableEnv, held: Held, stream: NodeRecord): Step {
  const run = parentOf(stream);
  const args = run === undefined ? [] : nodesOf(run['arguments']);
  const callback = args[1];
  if (run === undefined || !isCallOf(env, run, 'Stream', 'runForEach')) {
    return refused(NOT_FOR_EACH);
  }
  if (callback === undefined || args.length !== 2 || !sameNode(args[0], stream)) {
    return refused(NOT_FOR_EACH);
  }
  const stopped = callbackStep(env, callback);
  if (stopped !== undefined) return stopped;
  const op = emittedNameAt(env.sourceCode, 'op', run, run);
  if (op === undefined) return refused(NO_PLAIN_CALLBACK);
  return edited(...split(env, run, callback, subscriberTexts(env, held, run, callback, op)));
}

function memberStep(env: ObservableEnv, held: Held, owner: NodeRecord, id: NodeRecord): Step {
  const property = owner['property'];
  const isChanges =
    owner['computed'] !== true &&
    owner['object'] === id &&
    isRecord(property) &&
    property['name'] === 'changes';
  return isChanges ? streamStep(env, held, owner) : refused(AS_VALUE);
}

function callStep(env: ObservableEnv, held: Held, call: NodeRecord, id: NodeRecord): Step {
  const member = memberOf(env, call);
  if (member === undefined || !sameNode(nodesOf(call['arguments'])[0], id)) {
    return refused(AS_VALUE);
  }
  if (member === 'changes') return streamStep(env, held, call);
  if (member === 'get' || member === 'getUnsafe') return readStep(env, held, call, member);
  return writeStep(env, held, call, member);
}

function referenceStep(env: ObservableEnv, held: Held, identifier: unknown): Step {
  const owner = isRecord(identifier) ? parentOf(identifier) : undefined;
  if (!isRecord(identifier) || owner === undefined) return refused(AS_VALUE);
  return owner['type'] === 'MemberExpression'
    ? memberStep(env, held, owner, identifier)
    : callStep(env, held, owner, identifier);
}

export function referenceEdits(
  env: ObservableEnv,
  held: Held,
  identifiers: readonly unknown[],
): Step {
  const edits: GateEdit[] = [];
  for (const identifier of identifiers) {
    const step = referenceStep(env, held, identifier);
    if (step.kind !== 'edits') return step;
    edits.push(...step.edits);
  }
  return edited(...edits);
}
