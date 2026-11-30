import { emittedName, isEmitted } from '../../kit/emitted-names.ts';
import type { SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isInsideEffectGenerator } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { applyEdits } from '../../kit/edits.ts';
import type { Edit } from '../../kit/edits.ts';
import type { Fix, Plan } from './plan.ts';
import { durationArgument, memberOf } from './duration.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Name of the call that creates a fake clock. */
export const FAKE_CLOCK_NAME = 'fakeClock';

/** Name of the migrated run function. */
const RUN_NAME = 'run';

/** Name of the op context function that runs a nested op. */
const USE_NAME = 'use';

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
  if (argumentsOf(call).length > 0) return { messageId: 'fallbackClock', auto: false };
  return {
    messageId: 'autoFakeClock',
    auto: true,
    fix: {
      range: rangeOf(call),
      text: `${emittedName(context.sourceCode, FAKE_CLOCK_NAME)}({ sleep: 'virtual' })`,
    },
  };
}

/** Name of the only `const x = fakeClock(...)` binding of a program; undefined for none or several. */
export function singleFakeClockName(program: NodeRecord, bindings: Bindings): string | undefined {
  const names: string[] = [];
  const stack: NodeRecord[] = [program];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    if (current['type'] === 'VariableDeclarator') {
      const init = current['init'];
      const id = nameOf(current['id']);
      if (id !== undefined && isRecord(init) && init['type'] === 'CallExpression') {
        if (
          isEmitted(nameOf(init['callee']), FAKE_CLOCK_NAME) ||
          isTestClockLayerCall(init, bindings)
        ) {
          names.push(id);
        }
      }
    }
    stack.push(...childNodes(current));
  }
  return names.length === 1 ? names[0] : undefined;
}

function isConstantTime(node: unknown): boolean {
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
  if (type === 'CallExpression') {
    const callee = node['callee'];
    return (
      isRecord(callee) &&
      callee['type'] === 'MemberExpression' &&
      nameOf(callee['object']) === 'Date' &&
      nameOf(callee['property']) === 'UTC' &&
      argumentsOf(node).every((argument) => isRecord(argument) && argument['type'] === 'Literal')
    );
  }
  return false;
}

function thunkBody(node: unknown): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'ArrowFunctionExpression') return undefined;
  const params = node['params'];
  const body = node['body'];
  const noParams = Array.isArray(params) && params.length === 0;
  return noParams && isRecord(body) && body['type'] !== 'BlockStatement' ? body : undefined;
}

/** The constant a migrated op `op('name')(async () => x)` returns; undefined for any other shape. */
function migratedOpTime(call: NodeRecord): NodeRecord | undefined {
  const callee = call['callee'];
  const args = argumentsOf(call);
  const fn = args[0];
  if (
    !isRecord(callee) ||
    callee['type'] !== 'CallExpression' ||
    !isEmitted(nameOf(callee['callee']), 'op') ||
    argumentsOf(callee).length > 1 ||
    args.length !== 1 ||
    fn === undefined ||
    (fn['type'] !== 'ArrowFunctionExpression' && fn['type'] !== 'FunctionExpression')
  ) {
    return undefined;
  }
  const params = fn['params'];
  if (!Array.isArray(params) || params.length !== 0) return undefined;
  const body = fn['body'];
  if (!isRecord(body)) return undefined;
  if (body['type'] !== 'BlockStatement') return isConstantTime(body) ? body : undefined;
  const statements = body['body'];
  const only: unknown =
    Array.isArray(statements) && statements.length === 1 ? (statements[0] as unknown) : undefined;
  if (!isRecord(only) || only['type'] !== 'ReturnStatement') return undefined;
  const result = only['argument'];
  return isRecord(result) && isConstantTime(result) ? result : undefined;
}

/** The expression a clock's `currentTimeMillis` pins, when it is written as a thunk, `Effect.succeed` or `Effect.sync` of a constant. */
function pinnedTime(value: unknown, context: ClockContext): NodeRecord | undefined {
  const direct = thunkBody(value);
  if (direct !== undefined) return isConstantTime(direct) ? direct : undefined;
  if (!isRecord(value) || value['type'] !== 'CallExpression') return undefined;
  const migrated = migratedOpTime(value);
  if (migrated !== undefined) return migrated;
  const use = memberOf(value['callee'], context.bindings);
  const args = argumentsOf(value);
  const first = args[0];
  if (use?.module !== 'Effect' || args.length !== 1 || first === undefined) return undefined;
  if (use.member === 'succeed') return isConstantTime(first) ? first : undefined;
  if (use.member !== 'sync') return undefined;
  const body = thunkBody(first);
  return body !== undefined && isConstantTime(body) ? body : undefined;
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

/** Plan of a `Layer.succeed(Clock.Clock, { ... })` call: a fake clock when the time is a pinned constant, else a fallback report. */
export function clockLayerPlan(call: NodeRecord, context: ClockContext): Plan | undefined {
  if (!isClockLayerCall(call, context)) return undefined;
  const fallback: Plan = { messageId: 'fallbackClock', auto: false };
  const implementation = argumentsOf(call)[1];
  if (!isRecord(implementation) || implementation['type'] !== 'ObjectExpression') return fallback;
  const properties = implementation['properties'];
  if (!Array.isArray(properties)) return fallback;
  let time: NodeRecord | undefined;
  for (const property of properties as readonly NodeRecord[]) {
    if (property['type'] === 'SpreadElement') continue;
    const key = nameOf(property['key']);
    if (property['type'] !== 'Property' || property['computed'] === true || key === undefined) {
      return fallback;
    }
    if (key !== 'currentTimeMillis' || time !== undefined) return fallback;
    time = pinnedTime(property['value'], context);
    if (time === undefined) return fallback;
  }
  if (time === undefined) return fallback;
  return {
    messageId: 'autoFakeClock',
    auto: true,
    fix: {
      range: rangeOf(call),
      text: `${emittedName(context.sourceCode, FAKE_CLOCK_NAME)}({ now: ${textOf(context, time)}, sleep: 'real' })`,
    },
  };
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

/**
 * Plan of `Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ ... })))`: a fake clock when the wall time
 * is one pinned constant, the nanosecond members derive from it and the rest delegates to `real`; else a fallback report.
 */
export function clockEffectLayerPlan(call: NodeRecord, context: ClockContext): Plan | undefined {
  if (!isClockEffectLayerCall(call, context)) return undefined;
  const fallback: Plan = { messageId: 'fallbackClock', auto: false };
  const mapper = clockMapper(argumentsOf(call)[1], context);
  const params = mapper?.['params'];
  const real = Array.isArray(params) && params.length === 1 ? nameOf(params[0]) : undefined;
  const body = mapper?.['body'];
  if (real === undefined || !isRecord(body) || body['type'] !== 'ObjectExpression') return fallback;
  const properties = body['properties'];
  if (!Array.isArray(properties)) return fallback;
  const times: NodeRecord[] = [];
  for (const property of properties as readonly NodeRecord[]) {
    const key = nameOf(property['key']);
    if (property['type'] !== 'Property' || property['computed'] === true || key === undefined) {
      return fallback;
    }
    if (PINNED_KEYS.has(key)) {
      const time = pinnedTime(property['value'], context);
      if (time === undefined) return fallback;
      times.push(time);
    } else if (REAL_KEYS.has(key)) {
      if (!delegatesTo(property['value'], real)) return fallback;
    } else if (!DERIVED_KEYS.has(key)) {
      return fallback;
    }
  }
  const first = times[0];
  if (first === undefined) return fallback;
  const text = textOf(context, first);
  if (times.some((time) => textOf(context, time) !== text)) return fallback;
  return {
    messageId: 'autoFakeClock',
    auto: true,
    fix: {
      range: rangeOf(call),
      text: `${emittedName(context.sourceCode, FAKE_CLOCK_NAME)}({ now: ${text}, sleep: 'real' })`,
    },
  };
}

function isEffectRunner(node: NodeRecord, context: ClockContext): boolean {
  const use = memberOf(node['callee'], context.bindings);
  return use?.module === 'Effect' && use.member.startsWith('run');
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
  if (third['type'] !== 'ObjectExpression') {
    return [head, { range: rangeOf(third), text: `{ ...${textOf(context, third)}, ${option} }` }];
  }
  const members = Array.isArray(third['properties']) ? (third['properties'] as NodeRecord[]) : [];
  if (members.some((member) => nameOf(member['key']) === 'clock')) return undefined;
  const last = members[members.length - 1];
  if (last === undefined) return [head, { range: rangeOf(third), text: `{ ${option} }` }];
  const end = rangeOf(last)[1];
  return [head, { range: [end, end], text: `, ${option}` }];
}

/**
 * Plan of `Effect.provide(program, clock)` where `clock` is the file's fake clock: a run option when it is the
 * program of a migrated `run`, a pending report when a not yet migrated runner holds it, a fallback elsewhere.
 */
export function provideClockPlan(call: NodeRecord, context: ClockContext): Plan | undefined {
  if (call['type'] !== 'CallExpression' || context.clockName === undefined) return undefined;
  const use = memberOf(call['callee'], context.bindings);
  const args = argumentsOf(call);
  if (use?.module !== 'Effect' || use.member !== 'provide' || args.length !== 2) return undefined;
  if (nameOf(args[1]) !== context.clockName) return undefined;
  const parent = parentOf(call);
  if (
    parent === undefined ||
    parent['type'] !== 'CallExpression' ||
    argumentsOf(parent)[0] !== call
  ) {
    return { messageId: 'fallbackClock', auto: false };
  }
  if (isEffectRunner(parent, context)) return { messageId: 'pendingInner', auto: false };
  if (nameOf(parent['callee']) !== emittedName(context.sourceCode, RUN_NAME))
    return { messageId: 'fallbackClock', auto: false };
  const edits = runOptionsEdit(context, parent, context.clockName);
  if (edits === undefined) return { messageId: 'fallbackClock', auto: false };
  const outer = rangeOf(parent);
  const text = applyEdits(context.sourceCode, outer, edits);
  return { messageId: 'autoFakeClock', auto: true, fix: { range: outer, text } };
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

function siteOf(
  call: NodeRecord,
  context: ClockContext,
  pending: (node: NodeRecord) => boolean,
): MoverSite | undefined {
  const member = moverMember(call, context);
  const mover = member === undefined ? undefined : MOVER_OF[member];
  const args = argumentsOf(call);
  const argument = args[0];
  const wrapper = parentOf(call);
  if (
    member === undefined ||
    mover === undefined ||
    context.clockName === undefined ||
    args.length !== 1 ||
    argument === undefined ||
    wrapper === undefined ||
    wrapper['type'] !== 'CallExpression' ||
    nameOf(wrapper['callee']) !== USE_NAME ||
    argumentsOf(wrapper).length !== 1
  ) {
    return undefined;
  }
  const value =
    member === 'adjust'
      ? durationArgument(argument, context.bindings, context.sourceCode)?.text
      : epochMillisText(argument, context);
  if (value === undefined) return undefined;
  return {
    call,
    wrapper,
    text: `${context.clockName}.${mover}(${value})`,
    rewritable: !pending(argument),
  };
}

function countUses(root: NodeRecord, ignored: ReadonlySet<NodeRecord>): number {
  let count = 0;
  const stack: NodeRecord[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    if (current['type'] === 'Identifier' && current['name'] === USE_NAME && !ignored.has(current)) {
      const parent = parentOf(current);
      const isMemberName =
        parent !== undefined &&
        parent['type'] === 'MemberExpression' &&
        parent['property'] === current &&
        parent['computed'] !== true;
      const isKey =
        parent !== undefined &&
        parent['type'] === 'Property' &&
        parent['key'] === current &&
        parent['computed'] !== true &&
        parent['shorthand'] !== true;
      if (!isMemberName && !isKey) count += 1;
    }
    stack.push(...childNodes(current));
  }
  return count;
}

/** Edit that drops `use` from the destructured context parameter of `fn`, when that parameter has the simple shape. */
function contextParameterEdit(context: ClockContext, fn: NodeRecord): Edit | undefined {
  const params = Array.isArray(fn['params']) ? (fn['params'] as readonly NodeRecord[]) : [];
  const pattern = params[0];
  if (pattern === undefined || pattern['type'] !== 'ObjectPattern') return undefined;
  if (pattern['typeAnnotation'] !== undefined && pattern['typeAnnotation'] !== null)
    return undefined;
  const properties = Array.isArray(pattern['properties'])
    ? (pattern['properties'] as NodeRecord[])
    : [];
  if (
    properties.some((property) => property['type'] !== 'Property' || property['computed'] === true)
  ) {
    return undefined;
  }
  const rest = properties.filter((property) => nameOf(property['key']) !== USE_NAME);
  if (rest.length === properties.length) return undefined;
  const text =
    rest.length === 0
      ? params.length === 1
        ? ''
        : '{}'
      : `{ ${rest.map((property) => textOf(context, property)).join(', ')} }`;
  return { range: rangeOf(pattern), text };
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
  const last = rewritable[rewritable.length - 1];
  if (first === undefined || last === undefined) return result;
  const body = fn?.['body'];
  const parameter = fn === undefined ? undefined : contextParameterEdit(context, fn);
  const ignored = new Set<NodeRecord>();
  for (const site of rewritable) {
    const callee = site.wrapper['callee'];
    if (isRecord(callee)) ignored.add(callee);
  }
  if (parameter !== undefined && isRecord(body) && countUses(body, ignored) === 0) {
    const outer: readonly [number, number] = [parameter.range[0], rangeOf(last.wrapper)[1]];
    const edits: Edit[] = [
      parameter,
      ...rewritable.map((site) => ({ range: rangeOf(site.wrapper), text: site.text })),
    ];
    result.set(first.call, { range: outer, text: applyEdits(context.sourceCode, outer, edits) });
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
      plans.set(current, { messageId: 'fallbackClock', auto: false });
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
