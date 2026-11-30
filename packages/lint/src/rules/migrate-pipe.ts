import type { Context, ESTree, Fixer, Node, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { collectEffectBindings, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { guideUrl } from '../mapping.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Effect namespaces whose members may appear as pipeline arguments. */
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
  return resolved !== undefined && PIPE_NAMESPACES.has(resolved.module);
}

/** True for `Ns.m(...)` calls and bare `Ns.m` references of an Effect namespace. */
function isOperator(node: NodeRecord, bindings: Bindings): boolean {
  if (node['type'] === 'CallExpression') {
    return isRecord(node['callee']) && isNamespaceMember(node['callee'], bindings);
  }
  return isNamespaceMember(node, bindings);
}

function isOptionalChain(node: NodeRecord): boolean {
  let current: unknown = node;
  while (isRecord(current)) {
    if (current['optional'] === true) return true;
    current =
      current['type'] === 'CallExpression'
        ? current['callee']
        : current['type'] === 'MemberExpression'
          ? current['object']
          : undefined;
  }
  return false;
}

function isImported(context: Context, node: NodeRecord, name: string): boolean {
  let scope: ReturnType<SourceCode['getScope']> | null = context.sourceCode.getScope(
    node as unknown as Parameters<SourceCode['getScope']>[0],
  );
  while (scope !== null) {
    const variable = scope.set.get(name);
    if (variable !== undefined) return variable.defs.some((def) => def.type === 'ImportBinding');
    scope = scope.upper;
  }
  return false;
}

function isEffectPipeFunction(context: Context, callee: NodeRecord, bindings: Bindings): boolean {
  if (callee['type'] === 'Identifier') {
    const name = String(callee['name']);
    const binding = bindings.get(name);
    if (binding === undefined || binding.shape !== 'named') return false;
    if (binding.source === 'effect') {
      return binding.module === 'pipe' && isImported(context, callee, name);
    }
    const resolved = resolveEffectMember(asNode(callee), bindings);
    return resolved?.module === 'Function' && resolved.member === 'pipe';
  }
  if (callee['type'] !== 'MemberExpression') return false;
  const resolved = resolveEffectMember(asNode(callee), bindings);
  return (
    resolved !== undefined &&
    resolved.member === 'pipe' &&
    ['Function', '*'].includes(resolved.module)
  );
}

function classify(context: Context, call: NodeRecord, bindings: Bindings): Shape {
  const callee = call['callee'];
  if (!isRecord(callee)) return { kind: 'none' };
  const args = call['arguments'] as readonly NodeRecord[];
  let receiver: NodeRecord | undefined;
  let rest: readonly NodeRecord[];
  let certain = false;
  if (
    callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    isRecord(callee['property']) &&
    callee['property']['name'] === 'pipe' &&
    isRecord(callee['object'])
  ) {
    if (isEffectPipeFunction(context, callee, bindings)) {
      receiver = args[0];
      rest = args.slice(1);
      certain = true;
    } else {
      receiver = callee['object'];
      rest = args;
    }
  } else if (isEffectPipeFunction(context, callee, bindings)) {
    receiver = args[0];
    rest = args.slice(1);
    certain = true;
  } else return { kind: 'none' };
  if (receiver === undefined || receiver['type'] === 'SpreadElement') return { kind: 'none' };
  const operatorCount = rest.filter(
    (arg) => arg['type'] !== 'SpreadElement' && isOperator(arg, bindings),
  ).length;
  const receiverIsEffectCall =
    isOperator(receiver, bindings) && receiver['type'] === 'CallExpression';
  const spread = rest.some((arg) => arg['type'] === 'SpreadElement');
  const recognised =
    certain ||
    operatorCount > 0 ||
    (rest.length === 0 && bindings.size > 0) ||
    (spread && receiverIsEffectCall);
  if (!recognised) return { kind: 'none' };
  if (spread || (!certain && isOptionalChain(callee))) return { kind: 'shape' };
  const offending = rest.filter((arg) => !isOperator(arg, bindings));
  if (offending.length > 0) return { kind: 'args', offending };
  return { kind: 'auto', receiver, operators: rest };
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
    stack.push(...childNodes(current));
  }
  return false;
}

/** Receiver text, keeping a comment that sits between the receiver and the dot (with its line break). */
function receiverText(sourceCode: SourceCode, receiver: NodeRecord, call: NodeRecord): string {
  const text = sourceCode.text;
  const [start, end] = rangeOf(receiver);
  let body = text.slice(start, end);
  if (receiver['type'] === 'SequenceExpression') body = `(${body})`;
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression' || callee['object'] !== receiver) {
    return body;
  }
  const property = callee['property'];
  if (!isRecord(property)) return body;
  const dot = text.lastIndexOf('.', rangeOf(property)[0]);
  const gap = dot > end ? text.slice(end, dot) : '';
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
    const args = operator['arguments'] as readonly NodeRecord[];
    const callee = operator['callee'] as NodeRecord;
    const typeArgs = operator['typeArguments'] ?? operator['typeParameters'];
    const headEnd = isRecord(typeArgs) ? rangeOf(typeArgs)[1] : rangeOf(callee)[1];
    const head = text.slice(rangeOf(operator)[0], headEnd);
    const first = args[0];
    const last = args[args.length - 1];
    const tail =
      first === undefined || last === undefined
        ? ''
        : `, ${text.slice(rangeOf(first)[0], rangeOf(last)[1])}`;
    accumulated = `${head}(${accumulated}${tail})`;
  }
  return accumulated;
}

/** Rewrites `recv.pipe(a, b)` and `pipe(recv, a, b)` into nested data-first calls. */
export const migratePipeRule: YagniRule = defineYagniRule({
  name: 'migrate-pipe',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description: 'Replace Effect pipelines with nested data-first calls.',
      url: guideUrl('pipe'),
    },
    messages: {
      autoPipe: 'Write this pipeline as nested data-first calls; see `#pipe`.',
      manualPipeArg:
        'This pipeline argument is not an Effect member and cannot be nested; see `#pipe`.',
      manualPipeShape:
        'This pipeline shape (spread or optional call) cannot be rewritten; see `#pipe`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    return {
      Program(program: Node): void {
        bindings = collectEffectBindings(program as unknown as ESTree.Program);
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
