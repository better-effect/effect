import type { Context, Fixer, Node, SourceCode } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  childNodes,
  isRecord,
  nodesOf,
  pushChildNodes,
  rangeOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { isMember } from '../kit/call-shapes.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { effectBindingsOf, isEffectBinding, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { scopeAt } from '../kit/node-guards.ts';
import { guideURL } from '../mapping.ts';
import { containsLayerListProvide } from './migrate-run/layer-list.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export const PIPE_NAMESPACES: ReadonlySet<string> = new Set([
  'Effect',
  'Layer',
  'Schedule',
  'Stream',
]);

type Shape =
  | { readonly kind: 'none' }
  | { readonly kind: 'shape' }
  | { readonly kind: 'args'; readonly offending: readonly NodeRecord[] }
  | {
      readonly kind: 'auto';
      readonly receiver: NodeRecord;
      readonly operators: readonly NodeRecord[];
    };

function isNamespaceMember(node: NodeRecord, bindings: Bindings): boolean {
  if (node['type'] !== 'MemberExpression') return false;
  const resolved = resolveEffectMember(asNode(node), bindings);
  if (resolved === undefined) return false;
  return PIPE_NAMESPACES.has(resolved.module) || isMember(resolved, 'Random', 'withSeed');
}

function isOperator(node: NodeRecord, bindings: Bindings): boolean {
  if (node['type'] === 'CallExpression') {
    return isRecord(node['callee']) && isNamespaceMember(node['callee'], bindings);
  }
  return isNamespaceMember(node, bindings);
}

function chainParent(node: NodeRecord): unknown {
  if (node['type'] === 'CallExpression') return node['callee'];
  return node['type'] === 'MemberExpression' ? node['object'] : undefined;
}

function isOptionalChain(node: NodeRecord): boolean {
  let current: unknown = node;
  while (isRecord(current)) {
    if (current['optional'] === true) return true;
    current = chainParent(current);
  }
  return false;
}

function isImported(context: Context, node: NodeRecord, name: string): boolean {
  let scope = scopeAt(context.sourceCode, node);
  while (scope !== null) {
    const variable = scope.set.get(name);
    if (variable !== undefined) return variable.defs.some((def) => def.type === 'ImportBinding');
    scope = scope.upper;
  }
  return false;
}

function isEffectPipeIdentifier(context: Context, callee: NodeRecord, bindings: Bindings): boolean {
  const name = String(callee['name']);
  const binding = bindings.get(name);
  if (binding?.shape !== 'named') return false;
  if (binding.source === 'effect') {
    return binding.module === 'pipe' && isImported(context, callee, name);
  }
  const resolved = resolveEffectMember(asNode(callee), bindings);
  return resolved?.module === 'Function' && resolved.member === 'pipe';
}

function isEffectPipeMember(callee: NodeRecord, bindings: Bindings): boolean {
  const resolved = resolveEffectMember(asNode(callee), bindings);
  return resolved?.member === 'pipe' && ['Function', '*'].includes(resolved.module);
}

function isEffectPipeFunction(context: Context, callee: NodeRecord, bindings: Bindings): boolean {
  if (callee['type'] === 'Identifier') return isEffectPipeIdentifier(context, callee, bindings);
  return callee['type'] === 'MemberExpression' && isEffectPipeMember(callee, bindings);
}

function isMethodPipeCallee(callee: NodeRecord): boolean {
  return (
    callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    isRecord(callee['property']) &&
    callee['property']['name'] === 'pipe' &&
    isRecord(callee['object'])
  );
}

interface PipeSplit {
  readonly receiver: NodeRecord | undefined;
  readonly rest: readonly NodeRecord[];
  readonly certain: boolean;
}

function splitPipeCall(
  context: Context,
  callee: NodeRecord,
  args: readonly NodeRecord[],
  bindings: Bindings,
): PipeSplit | undefined {
  const functionForm: PipeSplit = { receiver: args[0], rest: args.slice(1), certain: true };
  if (isMethodPipeCallee(callee)) {
    if (isEffectPipeFunction(context, callee, bindings)) return functionForm;
    const object = callee['object'];
    return { receiver: isRecord(object) ? object : undefined, rest: args, certain: false };
  }
  return isEffectPipeFunction(context, callee, bindings) ? functionForm : undefined;
}

function hasEffectBinding(bindings: Bindings): boolean {
  return [...bindings.values()].some((binding) => isEffectBinding(binding));
}

function isRecognisedPipe(
  split: PipeSplit & { readonly receiver: NodeRecord },
  bindings: Bindings,
): boolean {
  const { receiver, rest, certain } = split;
  if (certain) return true;
  const operatorCount = rest.filter(
    (arg) => arg['type'] !== 'SpreadElement' && isOperator(arg, bindings),
  ).length;
  if (operatorCount > 0) return true;
  if (rest.length === 0 && hasEffectBinding(bindings)) return true;
  const receiverIsEffectCall =
    isOperator(receiver, bindings) && receiver['type'] === 'CallExpression';
  return receiverIsEffectCall && rest.some((arg) => arg['type'] === 'SpreadElement');
}

function classify(context: Context, call: NodeRecord, bindings: Bindings): Shape {
  const callee = call['callee'];
  if (!isRecord(callee)) return { kind: 'none' };
  const split = splitPipeCall(context, callee, nodesOf(call['arguments']), bindings);
  if (split === undefined) return { kind: 'none' };
  const { receiver, rest, certain } = split;
  if (receiver === undefined || receiver['type'] === 'SpreadElement') return { kind: 'none' };
  if (!isRecognisedPipe({ receiver, rest, certain }, bindings)) return { kind: 'none' };
  const spread = rest.some((arg) => arg['type'] === 'SpreadElement');
  if (spread || (!certain && isOptionalChain(callee))) return { kind: 'shape' };
  const offending = rest.filter((arg) => !isOperator(arg, bindings));
  if (offending.length > 0) return { kind: 'args', offending };
  return { kind: 'auto', receiver, operators: rest };
}

export type PipeUse = 'none' | 'auto' | 'manual';

export function pipeUseOf(context: Context, call: NodeRecord, bindings: Bindings): PipeUse {
  const kind = classify(context, call, bindings).kind;
  if (kind === 'auto') return 'auto';
  if (kind !== 'none') return 'manual';
  const callee = call['callee'];
  return isRecord(callee) && isMethodPipeCallee(callee) ? 'manual' : 'none';
}

export function isReportedPipe(context: Context, call: NodeRecord): boolean {
  const imported = effectBindingsOf(context.sourceCode.ast);
  return classify(context, call, imported).kind !== 'none';
}

function hasPipelineBelow(context: Context, root: NodeRecord, bindings: Bindings): boolean {
  const stack: NodeRecord[] = [...childNodes(root)];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    if (
      current['type'] === 'CallExpression' &&
      classify(context, current, bindings).kind === 'auto'
    ) {
      return true;
    }
    pushChildNodes(stack, current);
  }
  return false;
}

function gapBeforeDot(sourceCode: SourceCode, property: NodeRecord): string {
  const dot = sourceCode.getTokenBefore(asNode(property));
  const last = dot === null ? null : sourceCode.getTokenBefore(dot);
  return dot === null || last === null ? '' : sourceCode.text.slice(last.range[1], dot.range[0]);
}

function receiverText(sourceCode: SourceCode, receiver: NodeRecord, call: NodeRecord): string {
  let body = sourceCode.text.slice(...rangeOf(receiver));
  if (receiver['type'] === 'SequenceExpression') body = `(${body})`;
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression' || callee['object'] !== receiver) {
    return body;
  }
  const property = callee['property'];
  if (!isRecord(property)) return body;
  const gap = gapBeforeDot(sourceCode, property);
  if (!gap.includes('//') && !gap.includes('/*')) return body;
  const kept = gap.includes('//') ? gap.slice(0, gap.lastIndexOf('\n') + 1) : gap.trimEnd();
  return `${body}${kept}`;
}

function nest(
  sourceCode: SourceCode,
  call: NodeRecord,
  receiver: NodeRecord,
  operators: readonly NodeRecord[],
): string {
  const text = sourceCode.text;
  let accumulated = receiverText(sourceCode, receiver, call);
  for (const operator of operators) {
    if (operator['type'] !== 'CallExpression') {
      accumulated = `${sourceCode.getText(asNode(operator))}(${accumulated})`;
      continue;
    }
    const args = nodesOf(operator['arguments']);
    const callee = operator['callee'];
    if (!isRecord(callee)) continue;
    const typeArgs = operator['typeArguments'] ?? operator['typeParameters'];
    const headEnd = isRecord(typeArgs) ? rangeOf(typeArgs)[1] : rangeOf(callee)[1];
    const head = text.slice(rangeOf(operator)[0], headEnd);
    const first = args[0];
    const last = args.at(-1);
    const tail =
      first === undefined || last === undefined
        ? ''
        : `, ${text.slice(rangeOf(first)[0], rangeOf(last)[1])}`;
    accumulated = `${head}(${accumulated}${tail})`;
  }
  return accumulated;
}

function migratePipe(): YagniRule {
  return defineYagniRule({
    name: 'migrate-pipe',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: {
        description: 'Replace Effect pipelines with nested data-first calls.',
        url: guideURL('pipe'),
      },
    },
    createOnce: (context) => {
      let bindings: Bindings = new Map();
      return {
        Program(program: Node): void {
          bindings = effectBindingsOf(program);
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          const shape = classify(context, call, bindings);
          if (shape.kind === 'shape') {
            context.report({ node, messageId: 'manualPipeShape' });
          } else if (shape.kind === 'args') {
            for (const arg of shape.offending) {
              context.report({ node: asNode(arg), messageId: 'manualPipeArg' });
            }
          } else if (shape.kind === 'auto') {
            if (containsLayerListProvide(context, call, bindings)) return;
            if (hasPipelineBelow(context, call, bindings)) {
              context.report({ node, messageId: 'autoPipe' });
              return;
            }
            const text = nest(context.sourceCode, call, shape.receiver, shape.operators);
            const [start, end] = rangeOf(call);
            context.report({
              node,
              messageId: 'autoPipe',
              fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], text),
            });
          }
        },
      };
    },
  });
}

export const migratePipeRule: YagniRule = Object.freeze(migratePipe());
