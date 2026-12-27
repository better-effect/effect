import { isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { commentFreeText } from '../../kit/comment-free-text.ts';
import { descendantsOf, enclosingFunction } from '../migrate-services/edits.ts';
import { isClockFixture } from './clock-fixture.ts';
import type { ClockContext } from './clock.ts';
import type { Plan } from './plan.ts';

function isClockKey(node: NodeRecord): boolean {
  const key = node['key'];
  if (node['computed'] === true || node['shorthand'] === true) return false;
  return isRecord(key) && key['type'] === 'Identifier' && key['name'] === 'clock';
}

function isParameterlessArrow(value: unknown): value is NodeRecord {
  return (
    isRecord(value) &&
    value['type'] === 'ArrowFunctionExpression' &&
    Array.isArray(value['params']) &&
    value['params'].length === 0
  );
}

export function clockEntryBody(node: NodeRecord): NodeRecord | undefined {
  if (parentOf(node)?.['type'] !== 'ObjectExpression' || node['type'] !== 'Property') {
    return undefined;
  }
  const value = node['value'];
  if (!isClockKey(node) || !isParameterlessArrow(value)) return undefined;
  const body = value['body'];
  return isRecord(body) ? body : undefined;
}

function isFactoryCall(node: NodeRecord, factories: ReadonlySet<string>): boolean {
  const callee = node['callee'];
  return (
    node['type'] === 'CallExpression' &&
    isRecord(callee) &&
    callee['type'] === 'Identifier' &&
    typeof callee['name'] === 'string' &&
    factories.has(callee['name'])
  );
}

function factoryCallsAround(
  node: NodeRecord,
  factories: ReadonlySet<string>,
): readonly NodeRecord[] {
  const fn = enclosingFunction(node);
  return fn === undefined
    ? []
    : descendantsOf(fn).filter(
        (candidate) => isFactoryCall(candidate, factories) && enclosingFunction(candidate) === fn,
      );
}

export function hasFactoryCallAround(entry: NodeRecord, factories: ReadonlySet<string>): boolean {
  return factoryCallsAround(entry, factories).length > 0;
}

function isFixtureEntry(node: NodeRecord, context: ClockContext): boolean {
  const body = clockEntryBody(node);
  return body !== undefined && isClockFixture(body, context.sourceCode, context.bindings);
}

function entriesAround(call: NodeRecord, context: ClockContext): readonly NodeRecord[] {
  const fn = enclosingFunction(call);
  return fn === undefined
    ? []
    : descendantsOf(fn).filter(
        (candidate) => isFixtureEntry(candidate, context) && enclosingFunction(candidate) === fn,
      );
}

function hasClockOption(call: NodeRecord): boolean {
  const args = nodesOf(call['arguments']);
  const options = args[1];
  return (
    options?.['type'] === 'ObjectExpression' &&
    nodesOf(options['properties']).some((property) => {
      const key = property['key'];
      return isRecord(key) && key['type'] === 'Identifier' && key['name'] === 'clock';
    })
  );
}

export function clockOptionPlan(
  call: NodeRecord,
  context: ClockContext,
  factories: ReadonlySet<string>,
): Plan | undefined {
  const args = nodesOf(call['arguments']);
  const first = args[0];
  if (!isFactoryCall(call, factories) || args.length !== 1 || first === undefined) return undefined;
  if (first['type'] === 'SpreadElement') return undefined;
  const entries = entriesAround(call, context);
  const body =
    entries.length === 1 && entries[0] !== undefined ? clockEntryBody(entries[0]) : undefined;
  if (body === undefined || factoryCallsAround(call, factories).length !== 1) return undefined;
  const end = rangeOf(first)[1];
  const clock = commentFreeText(context.sourceCode, rangeOf(body));
  return {
    messageId: 'autoFakeClock',
    auto: true,
    fix: { range: [end, end], text: `, { clock: ${clock} }` },
  };
}

export function clockEntryRemoval(
  entry: NodeRecord,
  factories: ReadonlySet<string>,
): Plan | undefined {
  const calls = factoryCallsAround(entry, factories);
  if (calls.length !== 1 || calls[0] === undefined || !hasClockOption(calls[0])) return undefined;
  const object = parentOf(entry);
  const siblings = nodesOf(object?.['properties']);
  const index = siblings.indexOf(entry);
  const [start, end] = rangeOf(entry);
  const next = siblings[index + 1];
  const previous = siblings[index - 1];
  const trailing: readonly [number, number] =
    previous !== undefined ? [rangeOf(previous)[1], end] : [start, end];
  const range: readonly [number, number] =
    next !== undefined ? [start, rangeOf(next)[0]] : trailing;
  return { messageId: 'autoFakeClock', auto: true, fix: { range, text: '' } };
}
