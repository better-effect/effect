import { emittedName, isEmitted } from '../../kit/emitted-names.ts';
import { childNodes, identifierName, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { fallbackClock } from './plan.ts';
import type { Plan } from './plan.ts';
import { memberOf } from './duration.ts';
import { argumentsOf, textOf } from './clock-context.ts';
import type { Bindings, ClockContext } from './clock-context.ts';

/** Name of the call that creates a fake clock. */
export const FAKE_CLOCK_NAME = 'fakeClock';

/** True for `TestClock.layer()` without arguments, the virtual-time clock layer of the test module. */
export function isTestClockLayerCall(node: NodeRecord, bindings: Bindings): boolean {
  if (node['type'] !== 'CallExpression') return false;
  const use = memberOf(node['callee'], bindings);
  return use?.module === 'TestClock' && use.member === 'layer';
}

/** Plan of `TestClock.layer()`: a virtual fake clock that starts at 0, like the test clock; a fallback when it has arguments. */
export function testClockLayerPlan(call: NodeRecord, context: ClockContext): Plan | undefined {
  if (!isTestClockLayerCall(call, context.bindings)) return undefined;
  if (argumentsOf(call).length > 0) return fallbackClock();
  return {
    messageId: 'autoFakeClock',
    auto: true,
    fix: {
      range: rangeOf(call),
      text: `${emittedName(context.sourceCode, FAKE_CLOCK_NAME)}({ sleep: 'virtual' })`,
    },
  };
}

/** The bound name of `const x = fakeClock(...)` (or of a test clock layer); undefined for any other node. */
function fakeClockBindingName(node: NodeRecord, bindings: Bindings): string | undefined {
  if (node['type'] !== 'VariableDeclarator') return undefined;
  const init = node['init'];
  const id = identifierName(node['id']);
  if (id === undefined || !isRecord(init) || init['type'] !== 'CallExpression') return undefined;
  const creates =
    isEmitted(identifierName(init['callee']), FAKE_CLOCK_NAME) ||
    isTestClockLayerCall(init, bindings);
  return creates ? id : undefined;
}

/** Name of the only `const x = fakeClock(...)` binding of a program; undefined for none or several. */
export function singleFakeClockName(program: NodeRecord, bindings: Bindings): string | undefined {
  const names: string[] = [];
  const stack: NodeRecord[] = [program];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    const name = fakeClockBindingName(current, bindings);
    if (name !== undefined) names.push(name);
    stack.push(...childNodes(current));
  }
  return names.length === 1 ? names[0] : undefined;
}

/** True for `Date.UTC(...)` with literal arguments only. */
function isDateUtcCall(node: NodeRecord): boolean {
  const callee = node['callee'];
  return (
    isRecord(callee) &&
    callee['type'] === 'MemberExpression' &&
    identifierName(callee['object']) === 'Date' &&
    identifierName(callee['property']) === 'UTC' &&
    argumentsOf(node).every((argument) => isRecord(argument) && argument['type'] === 'Literal')
  );
}

function isConstantTime(node: unknown): node is NodeRecord {
  if (!isRecord(node)) return false;
  const type = node['type'];
  if (type === 'Identifier') return true;
  if (type === 'Literal') return typeof node['value'] === 'number';
  if (type === 'UnaryExpression') {
    return node['operator'] === '-' && isConstantTime(node['argument']);
  }
  if (type === 'MemberExpression') {
    return node['computed'] !== true && isConstantTime(node['object']);
  }
  return type === 'CallExpression' && isDateUtcCall(node);
}

/** `node` when it is a constant time; undefined otherwise. */
function constantTime(node: unknown): NodeRecord | undefined {
  return isConstantTime(node) ? node : undefined;
}

function thunkBody(node: unknown): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'ArrowFunctionExpression') return undefined;
  const params = node['params'];
  const body = node['body'];
  const noParams = Array.isArray(params) && params.length === 0;
  return noParams && isRecord(body) && body['type'] !== 'BlockStatement' ? body : undefined;
}

/** The function of a migrated op call `op(...)(fn)` (at most one name argument); undefined for any other shape. */
function migratedOpFunction(call: NodeRecord): NodeRecord | undefined {
  const callee = call['callee'];
  const args = argumentsOf(call);
  const fn = args[0];
  if (!isRecord(callee) || callee['type'] !== 'CallExpression') return undefined;
  if (!isEmitted(identifierName(callee['callee']), 'op') || argumentsOf(callee).length > 1) {
    return undefined;
  }
  if (args.length !== 1 || fn === undefined) return undefined;
  const isFunction =
    fn['type'] === 'ArrowFunctionExpression' || fn['type'] === 'FunctionExpression';
  return isFunction ? fn : undefined;
}

/** The constant time a block body `{ return x; }` returns; undefined for any other body. */
function returnedConstantTime(body: NodeRecord): NodeRecord | undefined {
  const statements = body['body'];
  const only: unknown =
    Array.isArray(statements) && statements.length === 1 ? (statements[0] as unknown) : undefined;
  if (!isRecord(only) || only['type'] !== 'ReturnStatement') return undefined;
  return constantTime(only['argument']);
}

/** The constant a migrated op `op('name')(async () => x)` returns; undefined for any other shape. */
function migratedOpTime(call: NodeRecord): NodeRecord | undefined {
  const fn = migratedOpFunction(call);
  if (fn === undefined) return undefined;
  const params = fn['params'];
  if (!Array.isArray(params) || params.length !== 0) return undefined;
  const body = fn['body'];
  if (!isRecord(body)) return undefined;
  return body['type'] === 'BlockStatement' ? returnedConstantTime(body) : constantTime(body);
}

/** The constant of `Effect.succeed(x)` or `Effect.sync(() => x)`; undefined for any other call. */
function effectPinnedTime(call: NodeRecord, context: ClockContext): NodeRecord | undefined {
  const use = memberOf(call['callee'], context.bindings);
  const args = argumentsOf(call);
  const first = args[0];
  if (use?.module !== 'Effect' || args.length !== 1 || first === undefined) return undefined;
  if (use.member === 'succeed') return constantTime(first);
  if (use.member !== 'sync') return undefined;
  const body = thunkBody(first);
  return body === undefined ? undefined : constantTime(body);
}

/** The expression a clock's `currentTimeMillis` pins, when it is written as a thunk, `Effect.succeed` or `Effect.sync` of a constant. */
function pinnedTime(value: unknown, context: ClockContext): NodeRecord | undefined {
  const direct = thunkBody(value);
  if (direct !== undefined) return constantTime(direct);
  if (!isRecord(value) || value['type'] !== 'CallExpression') return undefined;
  return migratedOpTime(value) ?? effectPinnedTime(value, context);
}

function isClockService(node: unknown, context: ClockContext): boolean {
  const use = memberOf(node, context.bindings);
  return use?.module === 'Clock' && use.member === 'Clock';
}

/** True for `Layer.succeed(Clock.Clock, ...)`, whose first argument belongs to the whole call. */
export function isClockLayerCall(node: NodeRecord, context: ClockContext): boolean {
  if (node['type'] !== 'CallExpression') return false;
  const use = memberOf(node['callee'], context.bindings);
  const args = argumentsOf(node);
  return use?.module === 'Layer' && use.member === 'succeed' && isClockService(args[0], context);
}

/** The `autoFakeClock` plan that replaces `call` with a fake clock pinned at `now` that sleeps in real time. */
function pinnedFakeClockPlan(call: NodeRecord, context: ClockContext, now: string): Plan {
  return {
    messageId: 'autoFakeClock',
    auto: true,
    fix: {
      range: rangeOf(call),
      text: `${emittedName(context.sourceCode, FAKE_CLOCK_NAME)}({ now: ${now}, sleep: 'real' })`,
    },
  };
}

/** Entries of an object literal; undefined for any other node. */
function objectEntries(node: unknown): readonly NodeRecord[] | undefined {
  if (!isRecord(node) || node['type'] !== 'ObjectExpression') return undefined;
  const properties = node['properties'];
  return Array.isArray(properties) ? (properties as readonly NodeRecord[]) : undefined;
}

/** Key of a plain `key: value` entry; undefined for computed keys and other entry shapes. */
function plainKey(property: NodeRecord): string | undefined {
  const key = identifierName(property['key']);
  return property['type'] === 'Property' && property['computed'] !== true ? key : undefined;
}

/** The pinned time of a clock object whose only entry (spreads aside) is `currentTimeMillis`; undefined otherwise. */
function layerTime(entries: readonly NodeRecord[], context: ClockContext): NodeRecord | undefined {
  let time: NodeRecord | undefined;
  for (const property of entries) {
    if (property['type'] === 'SpreadElement') continue;
    if (plainKey(property) !== 'currentTimeMillis' || time !== undefined) return undefined;
    time = pinnedTime(property['value'], context);
    if (time === undefined) return undefined;
  }
  return time;
}

/** Plan of a `Layer.succeed(Clock.Clock, { ... })` call: a fake clock when the time is a pinned constant, else a fallback report. */
export function clockLayerPlan(call: NodeRecord, context: ClockContext): Plan | undefined {
  if (!isClockLayerCall(call, context)) return undefined;
  const entries = objectEntries(argumentsOf(call)[1]);
  const time = entries === undefined ? undefined : layerTime(entries, context);
  return time === undefined
    ? fallbackClock()
    : pinnedFakeClockPlan(call, context, textOf(context, time));
}

/** The `(real) => ({ ... })` mapper of `Effect.map(Clock.Clock, ...)` that builds a clock from the real one. */
function clockMapper(node: unknown, context: ClockContext): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return undefined;
  const use = memberOf(node['callee'], context.bindings);
  const args = argumentsOf(node);
  const mapper = args[1];
  if (
    use?.module !== 'Effect' ||
    use.member !== 'map' ||
    args.length !== 2 ||
    !isClockService(args[0], context) ||
    mapper === undefined ||
    mapper['type'] !== 'ArrowFunctionExpression'
  ) {
    return undefined;
  }
  return mapper;
}

/** True for `Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ ... })))`, a clock derived from the real one. */
export function isClockEffectLayerCall(node: NodeRecord, context: ClockContext): boolean {
  if (node['type'] !== 'CallExpression') return false;
  const use = memberOf(node['callee'], context.bindings);
  const args = argumentsOf(node);
  return (
    use?.module === 'Layer' &&
    use.member === 'effect' &&
    args.length === 2 &&
    isClockService(args[0], context) &&
    clockMapper(args[1], context) !== undefined
  );
}

/** True for a `Clock.Clock` reference that belongs to a clock effect layer call (the layer call carries the report). */
export function isClockEffectLayerPart(node: NodeRecord, context: ClockContext): boolean {
  const parent = parentOf(node);
  if (parent === undefined || argumentsOf(parent)[0] !== node) return false;
  if (isClockEffectLayerCall(parent, context)) return true;
  const outer = parentOf(parent);
  return (
    outer !== undefined &&
    argumentsOf(outer)[1] === parent &&
    clockMapper(parent, context) !== undefined &&
    isClockEffectLayerCall(outer, context)
  );
}

/** True when `value` is `real.x` or a function whose body only calls `real.x(...)`. */
function delegatesTo(value: unknown, real: string): boolean {
  if (!isRecord(value)) return false;
  if (value['type'] === 'MemberExpression') return identifierName(value['object']) === real;
  if (value['type'] !== 'ArrowFunctionExpression') return false;
  const body = value['body'];
  if (!isRecord(body) || body['type'] !== 'CallExpression') return false;
  const callee = body['callee'];
  return (
    isRecord(callee) &&
    callee['type'] === 'MemberExpression' &&
    identifierName(callee['object']) === real
  );
}

const PINNED_KEYS: ReadonlySet<string> = new Set(['currentTimeMillisUnsafe', 'currentTimeMillis']);
const DERIVED_KEYS: ReadonlySet<string> = new Set(['currentTimeNanosUnsafe', 'currentTimeNanos']);
const REAL_KEYS: ReadonlySet<string> = new Set([
  'monotonicTimeNanosUnsafe',
  'monotonicTimeNanos',
  'sleep',
]);

/** One entry of a derived clock the fake clock absorbs; `time` is set for a pinned wall-time entry. */
interface DerivedEntry {
  readonly time: NodeRecord | undefined;
}

/** The entry of a derived clock when it pins the wall time, derives from it or delegates to `real`; undefined otherwise. */
function derivedEntry(
  property: NodeRecord,
  real: string,
  context: ClockContext,
): DerivedEntry | undefined {
  const key = plainKey(property);
  if (key === undefined) return undefined;
  if (PINNED_KEYS.has(key)) {
    const time = pinnedTime(property['value'], context);
    return time === undefined ? undefined : { time };
  }
  const kept = REAL_KEYS.has(key) ? delegatesTo(property['value'], real) : DERIVED_KEYS.has(key);
  return kept ? { time: undefined } : undefined;
}

/** The pinned times of a derived clock's entries; undefined when any entry keeps it from being a fake clock. */
function derivedTimes(
  entries: readonly NodeRecord[],
  real: string,
  context: ClockContext,
): readonly NodeRecord[] | undefined {
  const times: NodeRecord[] = [];
  for (const property of entries) {
    const entry = derivedEntry(property, real, context);
    if (entry === undefined) return undefined;
    if (entry.time !== undefined) times.push(entry.time);
  }
  return times;
}

/** Text of the one time every pinned entry shares; undefined when there is none or they differ. */
function sharedTimeText(times: readonly NodeRecord[], context: ClockContext): string | undefined {
  const first = times[0];
  if (first === undefined) return undefined;
  const text = textOf(context, first);
  return times.some((time) => textOf(context, time) !== text) ? undefined : text;
}

/** Name of the single plain parameter of a mapper; undefined for any other parameter list. */
function soleParameterName(mapper: NodeRecord | undefined): string | undefined {
  const params = mapper?.['params'];
  return Array.isArray(params) && params.length === 1 ? identifierName(params[0]) : undefined;
}

/**
 * Plan of `Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ ... })))`: a fake clock when the wall time
 * is one pinned constant, the nanosecond members derive from it and the rest delegates to `real`; else a fallback report.
 */
export function clockEffectLayerPlan(call: NodeRecord, context: ClockContext): Plan | undefined {
  if (!isClockEffectLayerCall(call, context)) return undefined;
  const mapper = clockMapper(argumentsOf(call)[1], context);
  const real = soleParameterName(mapper);
  const entries = objectEntries(mapper?.['body']);
  if (real === undefined || entries === undefined) return fallbackClock();
  const times = derivedTimes(entries, real, context);
  const text = times === undefined ? undefined : sharedTimeText(times, context);
  return text === undefined ? fallbackClock() : pinnedFakeClockPlan(call, context, text);
}
