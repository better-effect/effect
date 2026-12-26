import { emittedName } from '../../kit/emitted-names.ts';
import {
  asNode,
  identifierName,
  isRecord,
  parentOf,
  pushChildNodes,
  rangeOf,
  nodesOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isInsideEffectGenerator } from '../../kit/effect-bindings.ts';
import { enclosingFunction, localNameOf } from '../../kit/core-ops.ts';
import { applyEdits } from '../../kit/edits.ts';
import type { Edit } from '../../kit/edits.ts';
import { fallbackClock } from './plan.ts';
import type { Fix, Plan } from './plan.ts';
import { durationArgument, memberOf } from './duration.ts';
import { argumentsOf, textOf } from './clock-context.ts';
import type { ClockContext } from './clock-context.ts';

const RUN_NAME = 'run';

const USE_MEMBER = 'use';

interface Mover {
  readonly method: string;
  readonly messageId: string;
}

const MOVER_OF: Readonly<Record<string, Mover>> = Object.freeze({
  adjust: Object.freeze({ method: 'advance', messageId: 'autoClockMover' }),
  setTime: Object.freeze({ method: 'set', messageId: 'autoClockSet' }),
});

function isEffectRunner(node: NodeRecord, context: ClockContext): boolean {
  const use = memberOf(node['callee'], context.bindings);
  return use?.module === 'Effect' && use.member.startsWith('run');
}

function runOptionEntryEdit(
  context: ClockContext,
  options: NodeRecord,
  option: string,
): Edit | undefined {
  if (options['type'] !== 'ObjectExpression') {
    return { range: rangeOf(options), text: `{ ...${textOf(context, options)}, ${option} }` };
  }
  const members = nodesOf(options['properties']);
  if (members.some((member) => identifierName(member['key']) === 'clock')) return undefined;
  const last = members.at(-1);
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

export function provideClockPlan(call: NodeRecord, context: ClockContext): Plan | undefined {
  const clockName = context.clockName;
  if (clockName === undefined || !isProvideOf(call, clockName, context)) return undefined;
  const parent = parentOf(call);
  if (parent?.['type'] !== 'CallExpression' || argumentsOf(parent)[0] !== call) {
    return fallbackClock();
  }
  if (isEffectRunner(parent, context)) return { messageId: 'pendingInner', auto: false };
  if (identifierName(parent['callee']) !== emittedName(context.sourceCode, RUN_NAME)) {
    return fallbackClock();
  }
  const edits = runOptionsEdit(context, parent, clockName);
  if (edits === undefined) return fallbackClock();
  const outer = rangeOf(parent);
  const text = applyEdits(context.sourceCode, outer, edits);
  return { messageId: 'autoFakeClock', auto: true, fix: { range: outer, text } };
}

function isProvideOf(call: NodeRecord, clockName: string, context: ClockContext): boolean {
  if (call['type'] !== 'CallExpression') return false;
  const use = memberOf(call['callee'], context.bindings);
  const args = argumentsOf(call);
  return (
    use?.module === 'Effect' &&
    use.member === 'provide' &&
    args.length === 2 &&
    identifierName(args[1]) === clockName
  );
}

interface MoverSite {
  readonly call: NodeRecord;
  readonly wrapper: NodeRecord;
  readonly text: string;
  readonly rewritable: boolean;
  readonly messageId: string;
}

function moverMember(call: NodeRecord, context: ClockContext): string | undefined {
  if (call['type'] !== 'CallExpression') return undefined;
  const use = memberOf(call['callee'], context.bindings);
  if (use?.module !== 'TestClock') return undefined;
  return MOVER_OF[use.member] === undefined ? undefined : use.member;
}

export function isMoverCall(call: NodeRecord, context: ClockContext): boolean {
  return moverMember(call, context) !== undefined;
}

function epochMillisText(argument: NodeRecord, context: ClockContext): string {
  if (argument['type'] !== 'NewExpression' || identifierName(argument['callee']) !== 'Date') {
    return textOf(context, argument);
  }
  const only = argumentsOf(argument);
  const first = only.length === 1 ? only[0] : undefined;
  if (first?.['type'] === 'Literal') {
    const raw = first['value'];
    const numeric = typeof raw === 'number' ? raw : Number.NaN;
    const millis = typeof raw === 'string' ? Date.parse(raw) : numeric;
    if (Number.isFinite(millis)) return String(millis);
  }
  return `${textOf(context, argument)}.getTime()`;
}

function useWrapperOf(call: NodeRecord): NodeRecord | undefined {
  const wrapper = parentOf(call);
  if (wrapper?.['type'] !== 'CallExpression') return undefined;
  const useName = localNameOf(enclosingFunction(call), USE_MEMBER);
  const isUse = identifierName(wrapper['callee']) === useName && argumentsOf(wrapper).length === 1;
  return isUse ? wrapper : undefined;
}

function onlyArgumentOf(call: NodeRecord): NodeRecord | undefined {
  const args = argumentsOf(call);
  return args.length === 1 ? args[0] : undefined;
}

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
    text: `${clockName}.${mover.method}(${value})`,
    rewritable: !pending(argument),
    messageId: mover.messageId,
  };
}

function isPropertyName(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined || parent['computed'] === true) return false;
  if (parent['type'] === 'MemberExpression') return parent['property'] === node;
  return parent['type'] === 'Property' && parent['key'] === node && parent['shorthand'] !== true;
}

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
    pushChildNodes(stack, current);
  }
  return count;
}

function plainPatternProperties(
  pattern: NodeRecord | undefined,
): readonly NodeRecord[] | undefined {
  if (pattern?.['type'] !== 'ObjectPattern') return undefined;
  if (pattern['typeAnnotation'] !== undefined && pattern['typeAnnotation'] !== null) {
    return undefined;
  }
  const properties = nodesOf(pattern['properties']);
  const plain = properties.every(
    (property) => property['type'] === 'Property' && property['computed'] !== true,
  );
  return plain ? properties : undefined;
}

function remainingPatternText(
  context: ClockContext,
  rest: readonly NodeRecord[],
  parameterCount: number,
): string {
  if (rest.length > 0) return `{ ${rest.map((property) => textOf(context, property)).join(', ')} }`;
  return parameterCount === 1 ? '' : '{}';
}

function contextParameterEdit(context: ClockContext, fn: NodeRecord): Edit | undefined {
  const params = nodesOf(fn['params']);
  const pattern = params[0];
  const properties = plainPatternProperties(pattern);
  if (pattern === undefined || properties === undefined) return undefined;
  const rest = properties.filter((property) => identifierName(property['key']) !== USE_MEMBER);
  if (rest.length === properties.length) return undefined;
  return { range: rangeOf(pattern), text: remainingPatternText(context, rest, params.length) };
}

function wrapperCallees(sites: readonly MoverSite[]): ReadonlySet<NodeRecord> {
  const callees = new Set<NodeRecord>();
  for (const site of sites) {
    const callee = site.wrapper['callee'];
    if (isRecord(callee)) callees.add(callee);
  }
  return callees;
}

function sharedMoverFix(
  context: ClockContext,
  fn: NodeRecord,
  rewritable: readonly MoverSite[],
): Fix | undefined {
  const last = rewritable.at(-1);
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

function groupFixes(
  context: ClockContext,
  fn: NodeRecord | undefined,
  sites: readonly MoverSite[],
): ReadonlyMap<NodeRecord, Fix | undefined> {
  const result = new Map<NodeRecord, Fix | undefined>();
  const rewritable = sites
    .filter((site) => site.rewritable)
    .toSorted((left, right) => rangeOf(left.wrapper)[0] - rangeOf(right.wrapper)[0]);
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
    pushChildNodes(stack, current);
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
        messageId: site.messageId,
        auto: site.rewritable,
        ...(fix === undefined ? {} : { fix }),
      });
    }
  }
  return plans;
}
