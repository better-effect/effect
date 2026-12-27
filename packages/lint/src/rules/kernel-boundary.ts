import { eslintCompatPlugin } from '@oxlint/plugins';
import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nodesOf, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreNames } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { keyName } from '../kit/failure-provenance.ts';
import {
  ERASED_WRAPPERS,
  globalRoots,
  isWriteOnly,
  memberOn,
  unwrapped,
} from '../kit/platform-globals.ts';
import type { GlobalRoot } from '../kit/platform-globals.ts';
import { someOutsideFunctions } from '../kit/scan.ts';
import { messagesOf } from '../catalogue.ts';
import { reportedCatchCall, reportedCatchClause } from './no-catch-all-in-op.ts';

export const SCHEDULER_GLOBALS: ReadonlySet<string> = new Set([
  'setTimeout',
  'setInterval',
  'setImmediate',
  'queueMicrotask',
  'scheduler',
]);

export const TIMER_MODULES: ReadonlySet<string> = new Set([
  'node:timers',
  'node:timers/promises',
  'timers',
  'timers/promises',
]);

export const ABORT_STATICS: ReadonlySet<string> = new Set(['any', 'timeout']);

export const YIELD_GLOBALS: ReadonlySet<string> = new Set(['setImmediate', 'queueMicrotask']);

const ABORT_CONTROLLER = 'AbortController';
const ABORT_SIGNAL = 'AbortSignal';
const PROCESS = 'process';
const SCHEDULER = 'scheduler';
const NEXT_TICK = 'nextTick';
const SCHEDULER_YIELD = 'yield';
const ABORT_TIMEOUT = 'timeout';
const UNDEFINED_NAME = 'undefined';
const PROMISE = 'Promise';
const ADD_LISTENER = 'addEventListener';
const ABORT_EVENT = 'abort';
const WATCHED: ReadonlySet<string> = new Set([
  ...SCHEDULER_GLOBALS,
  ABORT_CONTROLLER,
  ABORT_SIGNAL,
  PROCESS,
  PROMISE,
]);
const UNDEFINED_NAMES: ReadonlySet<string> = new Set([UNDEFINED_NAME]);
const HANDLER_INDEX: ReadonlyMap<string, number> = new Map([
  ['catch', 0],
  ['then', 1],
]);

type FindingId =
  | 'cancellationController'
  | 'cancellationGraph'
  | 'cancellationTimeout'
  | 'hostScheduler'
  | 'hostYield'
  | 'promiseCatch'
  | 'promiseConstructor'
  | 'promiseThen'
  | 'promiseFinally'
  | 'abortListener';

const CALLBACK_FINDINGS: ReadonlyMap<string, FindingId> = new Map<string, FindingId>([
  ['then', 'promiseThen'],
  ['finally', 'promiseFinally'],
]);

interface Finding {
  readonly node: NodeRecord;
  readonly messageId: FindingId;
  readonly name: string;
}

type Judge = (root: GlobalRoot) => Finding | undefined;

function judgeConstructor(global: string, messageId: FindingId): Judge {
  return ({ node }) => {
    const callee = unwrapped(node);
    const parent = parentOf(callee);
    if (parent?.['type'] !== 'NewExpression' || parent['callee'] !== callee) return undefined;
    return { node: parent, messageId, name: `new ${global}()` };
  };
}

function judgeSignal({ node }: GlobalRoot): Finding | undefined {
  const member = memberOn(node);
  const key = member === undefined ? undefined : keyName(member);
  if (member === undefined || key === undefined || !ABORT_STATICS.has(key)) return undefined;
  const messageId = key === ABORT_TIMEOUT ? 'cancellationTimeout' : 'cancellationGraph';
  return { node: member, messageId, name: `${ABORT_SIGNAL}.${key}` };
}

function judgeProcess({ node }: GlobalRoot): Finding | undefined {
  const member = memberOn(node);
  if (member === undefined || keyName(member) !== NEXT_TICK) return undefined;
  return { node: member, messageId: 'hostYield', name: `${PROCESS}.${NEXT_TICK}` };
}

function judgeScheduler({ node, global }: GlobalRoot): Finding {
  const member = global === SCHEDULER ? memberOn(node) : undefined;
  const key = member === undefined ? undefined : keyName(member);
  if (member === undefined || key === undefined) {
    const messageId = YIELD_GLOBALS.has(global) ? 'hostYield' : 'hostScheduler';
    return { node, messageId, name: global };
  }
  const messageId = key === SCHEDULER_YIELD ? 'hostYield' : 'hostScheduler';
  return { node: member, messageId, name: `${global}.${key}` };
}

const JUDGES: ReadonlyMap<string, Judge> = new Map<string, Judge>([
  ...[...SCHEDULER_GLOBALS].map((name): [string, Judge] => [name, judgeScheduler]),
  [ABORT_CONTROLLER, judgeConstructor(ABORT_CONTROLLER, 'cancellationController')],
  [ABORT_SIGNAL, judgeSignal],
  [PROCESS, judgeProcess],
  [PROMISE, judgeConstructor(PROMISE, 'promiseConstructor')],
]);

function inTypePosition(node: NodeRecord): boolean {
  let parent = parentOf(node);
  while (parent?.['type'] === 'TSQualifiedName') parent = parentOf(parent);
  return parent?.['type'] === 'TSTypeQuery';
}

function isTypeofOperand(node: NodeRecord): boolean {
  const operand = unwrapped(node);
  const parent = parentOf(operand);
  return (
    parent?.['type'] === 'UnaryExpression' &&
    parent['operator'] === 'typeof' &&
    parent['argument'] === operand
  );
}

function findingOf(root: GlobalRoot): Finding | undefined {
  if (inTypePosition(root.node)) return undefined;
  const finding = JUDGES.get(root.global)?.(root);
  if (finding?.messageId === 'promiseConstructor') return finding;
  if (finding === undefined || isTypeofOperand(finding.node) || isWriteOnly(finding.node)) {
    return undefined;
  }
  return finding;
}

function timerSource(statement: NodeRecord): string | undefined {
  const source = statement['source'];
  const value = isRecord(source) ? source['value'] : undefined;
  if (typeof value !== 'string' || !TIMER_MODULES.has(value)) return undefined;
  if (statement['importKind'] === 'type') return undefined;
  const specifiers = nodesOf(statement['specifiers']);
  const allTypes =
    specifiers.length > 0 && specifiers.every((specifier) => specifier['importKind'] === 'type');
  return allTypes ? undefined : value;
}

interface MemberCall {
  readonly name: string;
  readonly property: NodeRecord;
  readonly args: readonly NodeRecord[];
}

const PEELED: ReadonlySet<string> = new Set([
  ...ERASED_WRAPPERS,
  'TSInstantiationExpression',
  'ChainExpression',
]);

function peeled(node: NodeRecord): NodeRecord {
  const inner = node['expression'];
  return PEELED.has(String(node['type'])) && isRecord(inner) ? peeled(inner) : node;
}

function memberCall(call: NodeRecord): MemberCall | undefined {
  const target = call['callee'];
  const callee = isRecord(target) ? peeled(target) : undefined;
  if (callee?.['type'] !== 'MemberExpression') return undefined;
  const name = keyName(callee);
  const property = callee['property'];
  if (name === undefined || !isRecord(property)) return undefined;
  return { name, property, args: nodesOf(call['arguments']) };
}

function isInert(handler: NodeRecord, undefinedReads: ReadonlySet<NodeRecord>): boolean {
  const node = peeled(handler);
  switch (node['type']) {
    case 'Literal':
    case 'TemplateLiteral':
      return true;
    case 'UnaryExpression':
      return node['operator'] === 'void';
    case 'Identifier':
    case 'MemberExpression':
      return undefinedReads.has(node);
    default:
      return false;
  }
}

function isLive(
  argument: NodeRecord | undefined,
  undefinedReads: ReadonlySet<NodeRecord>,
): boolean {
  return argument !== undefined && !isInert(argument, undefinedReads);
}

function callFinding(
  member: MemberCall,
  undefinedReads: ReadonlySet<NodeRecord>,
): FindingId | undefined {
  const index = HANDLER_INDEX.get(member.name);
  if (index !== undefined && isLive(member.args[index], undefinedReads)) return 'promiseCatch';
  const first = member.args[0];
  const chained = CALLBACK_FINDINGS.get(member.name);
  if (chained !== undefined) return isLive(first, undefinedReads) ? chained : undefined;
  if (member.name !== ADD_LISTENER || first === undefined) return undefined;
  return peeled(first)['value'] === ABORT_EVENT ? 'abortListener' : undefined;
}

function isAwaiting(node: NodeRecord): boolean {
  switch (node['type']) {
    case 'AwaitExpression':
      return true;
    case 'ForOfStatement':
      return node['await'] === true;
    case 'VariableDeclaration':
      return node['kind'] === 'await using';
    default:
      return false;
  }
}

function catchMessage(clause: NodeRecord): 'rawCatch' | 'rawCatchSync' {
  const block = parentOf(clause)?.['block'];
  return isRecord(block) && someOutsideFunctions(block, isAwaiting) ? 'rawCatch' : 'rawCatchSync';
}

function kernelBoundary(): YagniRule {
  const rule = defineYagniRule({
    name: 'kernel-boundary',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report raw primitives outside the kernel.' },
      messages: messagesOf('kernel-boundary'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let names: CoreNames = new Map();
      let undefinedReads: ReadonlySet<NodeRecord> = new Set();

      return {
        Program(program: Node): void {
          names = coreNames(program);
          const { globalScope } = context.sourceCode.scopeManager;
          if (globalScope === null) return;
          undefinedReads = new Set(
            globalRoots(globalScope, UNDEFINED_NAMES).map(({ node }) => node),
          );
          for (const root of globalRoots(globalScope, WATCHED)) {
            const finding = findingOf(root);
            if (finding === undefined) continue;
            context.report({
              node: asNode(finding.node),
              messageId: finding.messageId,
              data: { name: finding.name },
            });
          }
        },
        ImportDeclaration(node: Node): void {
          const source = timerSource(asRecord(node));
          if (source === undefined) return;
          context.report({ node, messageId: 'hostScheduler', data: { name: source } });
        },
        CatchClause(node: Node): void {
          const clause = asRecord(node);
          if (reportedCatchClause(clause, names)) return;
          context.report({ node, messageId: catchMessage(clause) });
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          const member = memberCall(call);
          const messageId = member === undefined ? undefined : callFinding(member, undefinedReads);
          if (member === undefined || messageId === undefined) return;
          if (messageId === 'promiseCatch' && reportedCatchCall(call, names)) return;
          context.report({
            node: asNode(member.property),
            messageId,
            data: { name: member.name },
          });
        },
      };
    },
  });
  eslintCompatPlugin({ meta: { name: 'kernel-boundary' }, rules: { 'kernel-boundary': rule } });
  return rule;
}

export const kernelBoundaryRule: YagniRule = Object.freeze(kernelBoundary());
