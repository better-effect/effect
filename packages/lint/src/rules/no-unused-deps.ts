import type { Context, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf, stringTextOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreExportOf, coreNames, isFunctionNode } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { listOf } from '../kit/node-guards.ts';
import { depReadsOf } from './no-unused-deps/reads.ts';
import { messagesOf } from '../catalogue.ts';

type Edit = ReturnType<Fixer['replaceTextRange']>;

function signatureName(member: NodeRecord): string | undefined {
  if (member['type'] !== 'TSPropertySignature') return undefined;
  const key = member['key'];
  if (!isRecord(key)) return undefined;
  if (member['computed'] !== true && key['type'] === 'Identifier') return String(key['name']);
  return stringTextOf(key);
}

function literalTypeOf(member: NodeRecord): NodeRecord | undefined {
  const annotation = member['typeAnnotation'];
  const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  return isRecord(type) && type['type'] === 'TSTypeLiteral' ? type : undefined;
}

function membersOf(literal: NodeRecord): readonly NodeRecord[] {
  const members = literal['members'];
  return listOf(members).filter(isRecord);
}

function depsLiteralOf(factory: NodeRecord, names: CoreNames): NodeRecord | undefined {
  if (coreExportOf(factory['callee'], names) !== 'op') return undefined;
  const typeArguments = factory['typeArguments'] ?? factory['typeParameters'];
  const params = isRecord(typeArguments) ? typeArguments['params'] : undefined;
  const spec: unknown = Array.isArray(params) ? params[0] : undefined;
  if (!isRecord(spec) || spec['type'] !== 'TSTypeLiteral') return undefined;
  const deps = membersOf(spec).find((member) => signatureName(member) === 'deps');
  return deps === undefined ? undefined : literalTypeOf(deps);
}

function contentEnd(member: NodeRecord, text: string): number {
  const [start, end] = rangeOf(member);
  return start + text.slice(start, end).replace(/[\s;,]+$/, '').length;
}

function removalOf(
  literal: NodeRecord,
  members: readonly NodeRecord[],
  index: number,
  text: string,
): { readonly range: [number, number]; readonly replacement: string } {
  const member = members[index];
  const next = members[index + 1];
  const previous = members[index - 1];
  if (member === undefined || (next === undefined && previous === undefined)) {
    const [start, end] = rangeOf(literal);
    return { range: [start, end], replacement: '{}' };
  }
  const [start] = rangeOf(member);
  if (next !== undefined) return { range: [start, rangeOf(next)[0]], replacement: '' };
  const from = previous === undefined ? start : contentEnd(previous, text);
  return { range: [from, contentEnd(member, text)], replacement: '' };
}

function reportUnused(
  context: Context,
  literal: NodeRecord,
  members: readonly NodeRecord[],
  reads: ReadonlySet<string>,
): void {
  const text = context.sourceCode.text;
  for (const [index, member] of members.entries()) {
    const name = signatureName(member);
    const key = member['key'];
    if (name === undefined || reads.has(name) || !isRecord(key)) continue;
    const { range, replacement } = removalOf(literal, members, index, text);
    context.report({
      node: asNode(key),
      messageId: 'unusedDep',
      suggest: [
        {
          messageId: 'unusedDep',
          fix: (fixer): Edit => fixer.replaceTextRange(range, replacement),
        },
      ],
    });
  }
}

export const noUnusedDepsRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-unused-deps',
    meta: {
      type: 'suggestion',
      hasSuggestions: true,
      schema: [],
      docs: { description: 'Report a dep an op declares but its body never reads.' },
      messages: messagesOf('no-unused-deps'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let names: CoreNames = new Map();

      return {
        Program(program: Node): void {
          names = coreNames(program);
        },
        CallExpression(node: Node): void {
          if (names.size === 0) return;
          const call = asRecord(node);
          const factory = call['callee'];
          const args = call['arguments'];
          if (!isRecord(factory) || factory['type'] !== 'CallExpression') return;
          const body: unknown = Array.isArray(args) ? args[0] : undefined;
          if (!isRecord(body) || !isFunctionNode(body)) return;
          const literal = depsLiteralOf(factory, names);
          if (literal === undefined) return;
          const members = membersOf(literal);
          if (members.some((member) => signatureName(member) === undefined)) return;
          const reads = depReadsOf(body);
          if (reads === 'whole') return;
          reportUnused(context, literal, members, reads);
        },
      };
    },
  }),
);
