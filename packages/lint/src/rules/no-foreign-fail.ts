import { eslintCompatPlugin } from '@oxlint/plugins';
import type { Node, SourceCode } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, asRecord, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  contextAccessOf,
  createCoreImports,
  isContextCallee,
  isOpBody,
  opBodyAt,
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { scopeAt, visibleVariable } from '../kit/node-guards.ts';

export const UNNAMED_OP = 'an op without a name';

type ContextMember = 'fail' | 'use';

const MEMBERS: readonly ContextMember[] = Object.freeze(['fail', 'use']);

const MESSAGE_IDS: Readonly<Record<ContextMember, 'foreignFail' | 'foreignUse'>> = Object.freeze({
  fail: 'foreignFail',
  use: 'foreignUse',
});

interface ForeignCall {
  readonly outer: NodeRecord;
  readonly inner: NodeRecord;
  readonly member: ContextMember;
}

function calleeRoot(callee: unknown): string | undefined {
  if (!isRecord(callee)) return undefined;
  if (callee['type'] === 'Identifier') return String(callee['name']);
  const object = callee['object'];
  const isMember = callee['type'] === 'MemberExpression' && isRecord(object);
  return isMember && object['type'] === 'Identifier' ? String(object['name']) : undefined;
}

function opNameOf(body: NodeRecord): string {
  const build = parentOf(body);
  const factory = build === undefined ? undefined : build['callee'];
  const args = isRecord(factory) ? factory['arguments'] : undefined;
  const first: unknown = Array.isArray(args) ? args[0] : undefined;
  return isRecord(first) && typeof first['value'] === 'string' ? first['value'] : UNNAMED_OP;
}

function ownsCallee(body: NodeRecord, callee: unknown, member: ContextMember): boolean {
  const access = contextAccessOf(body, member);
  return access !== undefined && isContextCallee(callee, access, member);
}

function ownerOf(
  sourceCode: SourceCode,
  callee: unknown,
  names: CoreNames,
): NodeRecord | undefined {
  const root = calleeRoot(callee);
  if (root === undefined) return undefined;
  const definition = visibleVariable(scopeAt(sourceCode, callee), root)?.defs[0];
  const body = definition?.node;
  if (definition?.type !== 'Parameter' || !isRecord(body) || !isOpBody(body, names)) {
    return undefined;
  }
  return body;
}

function calledMember(body: NodeRecord, callee: unknown): ContextMember | undefined {
  for (const member of MEMBERS) {
    if (ownsCallee(body, callee, member)) return member;
  }
  return undefined;
}

function foreignCallOf(
  sourceCode: SourceCode,
  call: NodeRecord,
  names: CoreNames,
): ForeignCall | undefined {
  const callee = call['callee'];
  const outer = ownerOf(sourceCode, callee, names);
  if (outer === undefined) return undefined;
  const inner = opBodyAt(call, names);
  if (inner === undefined || inner === outer) return undefined;
  const member = calledMember(outer, callee);
  if (member === undefined) return undefined;
  return { outer, inner, member };
}

function noForeignFail(): YagniRule {
  const rule = defineYagniRule({
    name: 'no-foreign-fail',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report a fail call taken from an enclosing op inside a sub-op.' },
      messages: messagesOf('no-foreign-fail'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      const imports = createCoreImports(context);
      return {
        Program(program: Node): void {
          imports.read(program);
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          const found = foreignCallOf(context.sourceCode, call, imports.names());
          if (found === undefined) return;
          context.report({
            node: asNode(call),
            messageId: MESSAGE_IDS[found.member],
            data: { outer: opNameOf(found.outer), inner: opNameOf(found.inner) },
          });
        },
      };
    },
  });
  eslintCompatPlugin({ meta: { name: 'no-foreign-fail' }, rules: { 'no-foreign-fail': rule } });
  return rule;
}

export const noForeignFailRule: YagniRule = Object.freeze(noForeignFail());
