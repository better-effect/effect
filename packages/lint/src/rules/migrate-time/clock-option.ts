import { enclosingFunction } from '../../kit/core-ops.ts';
import { asNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { descendantsOf } from '../migrate-services/edits.ts';
import { isClockFixture } from './clock-fixture.ts';
import type { ClockContext } from './clock.ts';
import type { Plan } from './plan.ts';

/** True for a plain (not computed, not shorthand) `clock` key. */
function isClockKey(node: NodeRecord): boolean {
  const key = node['key'];
  if (node['computed'] === true || node['shorthand'] === true) return false;
  return isRecord(key) && key['type'] === 'Identifier' && key['name'] === 'clock';
}

/** True for an arrow function without parameters. */
function isParameterlessArrow(value: unknown): value is NodeRecord {
  return (
    isRecord(value) &&
    value['type'] === 'ArrowFunctionExpression' &&
    Array.isArray(value['params']) &&
    value['params'].length === 0
  );
}

/** The `value` of the object entry `clock: () => <body>` when `node` is one, with the entry's object. */
export function clockEntryBody(node: NodeRecord): NodeRecord | undefined {
  if (parentOf(node)?.['type'] !== 'ObjectExpression' || node['type'] !== 'Property') {
    return undefined;
  }
  const value = node['value'];
  if (!isClockKey(node) || !isParameterlessArrow(value)) return undefined;
  const body = value['body'];
  return isRecord(body) ? body : undefined;
}

/** True when `call` is `<factory>(...)` of a factory the importer scan lists. */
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

/** The factory calls of the function that holds `node`, in source order. */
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

/** True when the function holding `entry` calls a runtime factory that the importer scan lists. */
export function hasFactoryCallAround(entry: NodeRecord, factories: ReadonlySet<string>): boolean {
  return factoryCallsAround(entry, factories).length > 0;
}

/** True for an entry `clock: () => <body>` whose body is a known clock fixture (T-1375: no other body moves). */
function isFixtureEntry(node: NodeRecord, context: ClockContext): boolean {
  const body = clockEntryBody(node);
  return body !== undefined && isClockFixture(body, context.sourceCode, context.bindings);
}

/** The clock entries `clock: () => <fixture>` that sit in the function holding `call`. */
function entriesAround(call: NodeRecord, context: ClockContext): readonly NodeRecord[] {
  const fn = enclosingFunction(call);
  return fn === undefined
    ? []
    : descendantsOf(fn).filter(
        (candidate) => isFixtureEntry(candidate, context) && enclosingFunction(candidate) === fn,
      );
}

/** True when the second argument of the factory call is an object with a `clock` entry. */
function hasClockOption(call: NodeRecord): boolean {
  const args = call['arguments'] as readonly NodeRecord[];
  const options = args[1];
  return (
    options?.['type'] === 'ObjectExpression' &&
    (options['properties'] as readonly NodeRecord[]).some((property) => {
      const key = property['key'];
      return isRecord(key) && key['type'] === 'Identifier' && key['name'] === 'clock';
    })
  );
}

/**
 * Plan for `factory(layer)` where the importer scan lists `factory` as a runtime factory that takes run options and the
 * function holds exactly one `clock: () => <fixture>` entry (a known clock fixture, T-1375): the fixture becomes `{ clock: <fixture> }`, the second
 * argument (a clock is a run option, never a dependency; T-1360).
 */
export function clockOptionPlan(
  call: NodeRecord,
  context: ClockContext,
  factories: ReadonlySet<string>,
): Plan | undefined {
  const args = call['arguments'] as readonly NodeRecord[];
  const first = args[0];
  if (!isFactoryCall(call, factories) || args.length !== 1 || first === undefined) return undefined;
  if (first['type'] === 'SpreadElement') return undefined;
  const entries = entriesAround(call, context);
  const body =
    entries.length === 1 && entries[0] !== undefined ? clockEntryBody(entries[0]) : undefined;
  if (body === undefined || factoryCallsAround(call, factories).length !== 1) return undefined;
  const end = rangeOf(first)[1];
  return {
    messageId: 'autoFakeClock',
    auto: true,
    fix: { range: [end, end], text: `, { clock: ${context.sourceCode.getText(asNode(body))} }` },
  };
}

/**
 * Plan for the entry `clock: () => <fixture>` once the factory call of its function carries the clock option: the entry
 * leaves the deps map. Undefined while no such call exists.
 */
export function clockEntryRemoval(
  entry: NodeRecord,
  factories: ReadonlySet<string>,
): Plan | undefined {
  const calls = factoryCallsAround(entry, factories);
  if (calls.length !== 1 || calls[0] === undefined || !hasClockOption(calls[0])) return undefined;
  const object = parentOf(entry);
  const siblings = Array.isArray(object?.['properties'])
    ? (object['properties'] as readonly NodeRecord[])
    : [];
  const index = siblings.indexOf(entry);
  const [start, end] = rangeOf(entry);
  const next = siblings[index + 1];
  const previous = siblings[index - 1];
  const range: readonly [number, number] =
    next !== undefined
      ? [start, rangeOf(next)[0]]
      : previous !== undefined
        ? [rangeOf(previous)[1], end]
        : [start, end];
  return { messageId: 'autoFakeClock', auto: true, fix: { range, text: '' } };
}
