import { emittedName, isEmitted } from '../../kit/emitted-names.ts';
import type { SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isInsideEffectGenerator } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { localNameOf } from '../../kit/core-ops.ts';
import { applyEdits } from '../../kit/edits.ts';
import type { Edit } from '../../kit/edits.ts';
import { fallbackClock } from './plan.ts';
import type { Fix, Plan } from './plan.ts';
import { durationArgument, memberOf } from './duration.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Name of the call that creates a fake clock. */
export const FAKE_CLOCK_NAME = 'fakeClock';

/** Name of the migrated run function. */
const RUN_NAME = 'run';

/** Name of the op context member that runs a nested op (the body may bind it to another local name). */
const USE_MEMBER = 'use';

/** Mover of the fake clock for each `TestClock` member. */
const MOVER_OF: Readonly<Record<string, string>> = { adjust: 'advance', setTime: 'set' };

/** Source `import` data the clock helpers need. */
export interface ClockContext {
  readonly bindings: Bindings;
  readonly sourceCode: SourceCode;
  readonly filename: string;
  /** Name of the file's only `fakeClock(...)` binding; undefined when there are none or several. */
  readonly clockName: string | undefined;
}

function textOf(context: ClockContext, node: NodeRecord): string {
  return context.sourceCode.getText(asNode(node));
}

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' && typeof node['name'] === 'string'
    ? node['name']
    : undefined;
}

function argumentsOf(call: NodeRecord): readonly NodeRecord[] {
  return Array.isArray(call['arguments']) ? (call['arguments'] as readonly NodeRecord[]) : [];
}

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
  const id = nameOf(node['id']);
  if (id === undefined || !isRecord(init) || init['type'] !== 'CallExpression') return undefined;
  const creates =
    isEmitted(nameOf(init['callee']), FAKE_CLOCK_NAME) || isTestClockLayerCall(init, bindings);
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
    nameOf(callee['object']) === 'Date' &&
    nameOf(callee['property']) === 'UTC' &&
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
  if (!isEmitted(nameOf(callee['callee']), 'op') || argumentsOf(callee).length > 1) {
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
  const key = nameOf(property['key']);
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
  if (value['type'] === 'MemberExpression') return nameOf(value['object']) === real;
  if (value['type'] !== 'ArrowFunctionExpression') return false;
  const body = value['body'];
  if (!isRecord(body) || body['type'] !== 'CallExpression') return false;
  const callee = body['callee'];
  return (
    isRecord(callee) && callee['type'] === 'MemberExpression' && nameOf(callee['object']) === real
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
  return Array.isArray(params) && params.length === 1 ? nameOf(params[0]) : undefined;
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

function isEffectRunner(node: NodeRecord, context: ClockContext): boolean {
  const use = memberOf(node['callee'], context.bindings);
  return use?.module === 'Effect' && use.member.startsWith('run');
}

/** Edit that adds the clock option to the run options argument `options` of `run`; undefined when it already has one. */
function runOptionEntryEdit(
  context: ClockContext,
  options: NodeRecord,
  option: string,
): Edit | undefined {
  if (options['type'] !== 'ObjectExpression') {
    return { range: rangeOf(options), text: `{ ...${textOf(context, options)}, ${option} }` };
  }
  const members = Array.isArray(options['properties'])
    ? (options['properties'] as NodeRecord[])
    : [];
  if (members.some((member) => nameOf(member['key']) === 'clock')) return undefined;
  const last = members[members.length - 1];
  if (last === undefined) return { range: rangeOf(options), text: `{ ${option} }` };
  const end = rangeOf(last)[1];
  return { range: [end, end], text: `, ${option}` };
}

function runOptionsEdit(
  context: ClockContext,
  run: NodeRecord,
  clockName: string,
): readonly Edit[] | undefined {
  const args = argumentsOf(run);
  const program = args[0];
  const provide = isRecord(program) ? argumentsOf(program) : [];
  const programText = provide[0];
  if (program === undefined || programText === undefined) return undefined;
  const option = clockName === 'clock' ? 'clock' : `clock: ${clockName}`;
  const [programStart, programEnd] = rangeOf(program);
  const unwrapped = textOf(context, programText);
  const second = args[1];
  const third = args[2];
  if (second === undefined) {
    return [{ range: [programStart, programEnd], text: `${unwrapped}, {}, { ${option} }` }];
  }
  const head: Edit = { range: [programStart, programEnd], text: unwrapped };
  if (third === undefined) {
    const end = rangeOf(second)[1];
    return [head, { range: [end, end], text: `, { ${option} }` }];
  }
  const entry = runOptionEntryEdit(context, third, option);
  return entry === undefined ? undefined : [head, entry];
}

/**
 * Plan of `Effect.provide(program, clock)` where `clock` is the file's fake clock: a run option when it is the
 * program of a migrated `run`, a pending report when a not yet migrated runner holds it, a fallback elsewhere.
 */
export function provideClockPlan(call: NodeRecord, context: ClockContext): Plan | undefined {
  const clockName = context.clockName;
  if (clockName === undefined || !isProvideOf(call, clockName, context)) return undefined;
  const parent = parentOf(call);
  if (
    parent === undefined ||
    parent['type'] !== 'CallExpression' ||
    argumentsOf(parent)[0] !== call
  ) {
    return fallbackClock();
  }
  if (isEffectRunner(parent, context)) return { messageId: 'pendingInner', auto: false };
  if (nameOf(parent['callee']) !== emittedName(context.sourceCode, RUN_NAME)) {
    return fallbackClock();
  }
  const edits = runOptionsEdit(context, parent, clockName);
  if (edits === undefined) return fallbackClock();
  const outer = rangeOf(parent);
  const text = applyEdits(context.sourceCode, outer, edits);
  return { messageId: 'autoFakeClock', auto: true, fix: { range: outer, text } };
}

/** True for `Effect.provide(program, <clockName>)`. */
function isProvideOf(call: NodeRecord, clockName: string, context: ClockContext): boolean {
  if (call['type'] !== 'CallExpression') return false;
  const use = memberOf(call['callee'], context.bindings);
  const args = argumentsOf(call);
  return (
    use?.module === 'Effect' &&
    use.member === 'provide' &&
    args.length === 2 &&
    nameOf(args[1]) === clockName
  );
}

/** One `use(TestClock.adjust(d))` or `use(TestClock.setTime(t))` call that becomes a mover call. */
interface MoverSite {
  readonly call: NodeRecord;
  readonly wrapper: NodeRecord;
  readonly text: string;
  readonly rewritable: boolean;
}

function isFunction(node: NodeRecord): boolean {
  return (
    node['type'] === 'ArrowFunctionExpression' ||
    node['type'] === 'FunctionExpression' ||
    node['type'] === 'FunctionDeclaration'
  );
}

function enclosingFunction(from: NodeRecord): NodeRecord | undefined {
  let current = parentOf(from);
  while (current !== undefined && !isFunction(current)) current = parentOf(current);
  return current;
}

function moverMember(call: NodeRecord, context: ClockContext): string | undefined {
  if (call['type'] !== 'CallExpression') return undefined;
  const use = memberOf(call['callee'], context.bindings);
  if (use?.module !== 'TestClock') return undefined;
  return MOVER_OF[use.member] === undefined ? undefined : use.member;
}

/** True for a `TestClock.adjust` or `TestClock.setTime` call (the callee member of such a call belongs to the call). */
export function isMoverCall(call: NodeRecord, context: ClockContext): boolean {
  return moverMember(call, context) !== undefined;
}

/** Epoch milliseconds a `set` takes for the argument of `TestClock.setTime`: a `new Date(...)` becomes a number, other shapes stay. */
function epochMillisText(argument: NodeRecord, context: ClockContext): string {
  if (argument['type'] !== 'NewExpression' || nameOf(argument['callee']) !== 'Date') {
    return textOf(context, argument);
  }
  const only = argumentsOf(argument);
  const first = only.length === 1 ? only[0] : undefined;
  if (first !== undefined && first['type'] === 'Literal') {
    const raw = first['value'];
    const millis =
      typeof raw === 'string' ? Date.parse(raw) : typeof raw === 'number' ? raw : Number.NaN;
    if (Number.isFinite(millis)) return String(millis);
  }
  return `${textOf(context, argument)}.getTime()`;
}

/** The `use(<call>)` wrapper of a mover call; undefined unless the call is the only argument of `use`. */
function useWrapperOf(call: NodeRecord): NodeRecord | undefined {
  const wrapper = parentOf(call);
  if (wrapper === undefined || wrapper['type'] !== 'CallExpression') return undefined;
  const useName = localNameOf(enclosingFunction(call), USE_MEMBER);
  const isUse = nameOf(wrapper['callee']) === useName && argumentsOf(wrapper).length === 1;
  return isUse ? wrapper : undefined;
}

/** The only argument of a call; undefined for any other argument count. */
function onlyArgumentOf(call: NodeRecord): NodeRecord | undefined {
  const args = argumentsOf(call);
  return args.length === 1 ? args[0] : undefined;
}

/** The value text a mover takes: milliseconds for `adjust`, epoch milliseconds for `setTime`. */
function moverValueText(
  member: string,
  argument: NodeRecord,
  context: ClockContext,
): string | undefined {
  return member === 'adjust'
    ? durationArgument(argument, context.bindings, context.sourceCode)?.text
    : epochMillisText(argument, context);
}

function siteOf(
  call: NodeRecord,
  context: ClockContext,
  pending: (node: NodeRecord) => boolean,
): MoverSite | undefined {
  const member = moverMember(call, context);
  const clockName = context.clockName;
  const argument = onlyArgumentOf(call);
  const wrapper = useWrapperOf(call);
  if (
    member === undefined ||
    clockName === undefined ||
    argument === undefined ||
    wrapper === undefined
  ) {
    return undefined;
  }
  const mover = MOVER_OF[member];
  const value = moverValueText(member, argument, context);
  if (mover === undefined || value === undefined) return undefined;
  return {
    call,
    wrapper,
    text: `${clockName}.${mover}(${value})`,
    rewritable: !pending(argument),
  };
}

/** True for an identifier that names a member or an object key (not a reference). */
function isPropertyName(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined || parent['computed'] === true) return false;
  if (parent['type'] === 'MemberExpression') return parent['property'] === node;
  return parent['type'] === 'Property' && parent['key'] === node && parent['shorthand'] !== true;
}

/** True for a reference to the local name `useName` of `use` that is not in `ignored`. */
function isUseReference(
  node: NodeRecord,
  useName: string,
  ignored: ReadonlySet<NodeRecord>,
): boolean {
  return (
    node['type'] === 'Identifier' &&
    node['name'] === useName &&
    !ignored.has(node) &&
    !isPropertyName(node)
  );
}

function countUses(root: NodeRecord, useName: string, ignored: ReadonlySet<NodeRecord>): number {
  let count = 0;
  const stack: NodeRecord[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    if (isUseReference(current, useName, ignored)) count += 1;
    stack.push(...childNodes(current));
  }
  return count;
}

/** Properties of an untyped object pattern; undefined for other patterns or when any is a rest or computed entry. */
function plainPatternProperties(
  pattern: NodeRecord | undefined,
): readonly NodeRecord[] | undefined {
  if (pattern === undefined || pattern['type'] !== 'ObjectPattern') return undefined;
  if (pattern['typeAnnotation'] !== undefined && pattern['typeAnnotation'] !== null) {
    return undefined;
  }
  const properties = Array.isArray(pattern['properties'])
    ? (pattern['properties'] as NodeRecord[])
    : [];
  const plain = properties.every(
    (property) => property['type'] === 'Property' && property['computed'] !== true,
  );
  return plain ? properties : undefined;
}

/** Text of the pattern once `use` is gone: the remaining entries, `{}`, or nothing when it was the only parameter. */
function remainingPatternText(
  context: ClockContext,
  rest: readonly NodeRecord[],
  parameterCount: number,
): string {
  if (rest.length > 0) return `{ ${rest.map((property) => textOf(context, property)).join(', ')} }`;
  return parameterCount === 1 ? '' : '{}';
}

/** Edit that drops `use` from the destructured context parameter of `fn`, when that parameter has the simple shape. */
function contextParameterEdit(context: ClockContext, fn: NodeRecord): Edit | undefined {
  const params = Array.isArray(fn['params']) ? (fn['params'] as readonly NodeRecord[]) : [];
  const pattern = params[0];
  const properties = plainPatternProperties(pattern);
  if (pattern === undefined || properties === undefined) return undefined;
  const rest = properties.filter((property) => nameOf(property['key']) !== USE_MEMBER);
  if (rest.length === properties.length) return undefined;
  return { range: rangeOf(pattern), text: remainingPatternText(context, rest, params.length) };
}

/** The `use` callees of the rewritten wrappers, which disappear with the rewrite. */
function wrapperCallees(sites: readonly MoverSite[]): ReadonlySet<NodeRecord> {
  const callees = new Set<NodeRecord>();
  for (const site of sites) {
    const callee = site.wrapper['callee'];
    if (isRecord(callee)) callees.add(callee);
  }
  return callees;
}

/** One fix spanning every rewritable site of `fn` that also drops `use`; undefined when `use` stays referenced. */
function sharedMoverFix(
  context: ClockContext,
  fn: NodeRecord,
  rewritable: readonly MoverSite[],
): Fix | undefined {
  const last = rewritable[rewritable.length - 1];
  const body = fn['body'];
  const parameter = contextParameterEdit(context, fn);
  if (last === undefined || parameter === undefined || !isRecord(body)) return undefined;
  const useName = localNameOf(fn, USE_MEMBER);
  if (countUses(body, useName, wrapperCallees(rewritable)) !== 0) return undefined;
  const outer: readonly [number, number] = [parameter.range[0], rangeOf(last.wrapper)[1]];
  const edits: Edit[] = [
    parameter,
    ...rewritable.map((site) => ({ range: rangeOf(site.wrapper), text: site.text })),
  ];
  return { range: outer, text: applyEdits(context.sourceCode, outer, edits) };
}

/** Fixes of the mover sites of one function: each site carries its own, or the first carries one span that also drops `use`. */
function groupFixes(
  context: ClockContext,
  fn: NodeRecord | undefined,
  sites: readonly MoverSite[],
): ReadonlyMap<NodeRecord, Fix | undefined> {
  const result = new Map<NodeRecord, Fix | undefined>();
  const rewritable = sites
    .filter((site) => site.rewritable)
    .sort((left, right) => rangeOf(left.wrapper)[0] - rangeOf(right.wrapper)[0]);
  for (const site of sites) result.set(site.call, undefined);
  const first = rewritable[0];
  const shared = fn === undefined ? undefined : sharedMoverFix(context, fn, rewritable);
  if (first !== undefined && shared !== undefined) {
    result.set(first.call, shared);
    return result;
  }
  for (const site of rewritable) {
    result.set(site.call, { range: rangeOf(site.wrapper), text: site.text });
  }
  return result;
}

/** Computes the plans of every mover call of a program once. */
export function planMovers(
  program: NodeRecord,
  context: ClockContext,
  pending: (node: NodeRecord) => boolean,
): ReadonlyMap<NodeRecord, Plan> {
  const plans = new Map<NodeRecord, Plan>();
  const groups = new Map<NodeRecord | undefined, MoverSite[]>();
  const stack: NodeRecord[] = [program];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    stack.push(...childNodes(current));
    if (
      !isMoverCall(current, context) ||
      isInsideEffectGenerator(asNode(current), context.bindings)
    ) {
      continue;
    }
    const site = siteOf(current, context, pending);
    if (site === undefined) {
      plans.set(current, fallbackClock());
      continue;
    }
    const fn = enclosingFunction(site.wrapper);
    groups.set(fn, [...(groups.get(fn) ?? []), site]);
  }
  for (const [fn, sites] of groups) {
    const fixes = groupFixes(context, fn, sites);
    for (const site of sites) {
      const fix = fixes.get(site.call);
      plans.set(site.call, {
        messageId: 'autoClockMover',
        auto: site.rewritable,
        ...(fix === undefined ? {} : { fix }),
      });
    }
  }
  return plans;
}
