import { eslintCompatPlugin } from '@oxlint/plugins';
import type { Node } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, asRecord, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  accessOfParam,
  contextAccessOf,
  createCoreImports,
  enclosingFunction,
  isContextCallee,
  isOpBody,
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const UNNAMED_OP = 'an op without a name';

interface OpPair {
  readonly outer: NodeRecord;
  readonly inner: NodeRecord;
}

function calleeRoot(callee: unknown): string | undefined {
  if (!isRecord(callee)) return undefined;
  if (callee['type'] === 'Identifier') return String(callee['name']);
  const object = callee['object'];
  const isMember = callee['type'] === 'MemberExpression' && isRecord(object);
  return isMember && object['type'] === 'Identifier' ? String(object['name']) : undefined;
}

function bindsRoot(fn: NodeRecord, root: string): boolean {
  const params = fn['params'];
  if (!Array.isArray(params)) return false;
  return params.some((param) => {
    if (!isRecord(param)) return false;
    if (param['type'] === 'Identifier') return param['name'] === root;
    return accessOfParam(param, 'fail')?.name === root;
  });
}

function opNameOf(body: NodeRecord): string {
  const build = parentOf(body);
  const factory = build === undefined ? undefined : build['callee'];
  const args = isRecord(factory) ? factory['arguments'] : undefined;
  const first: unknown = Array.isArray(args) ? args[0] : undefined;
  return isRecord(first) && typeof first['value'] === 'string' ? first['value'] : UNNAMED_OP;
}

function ownsCallee(body: NodeRecord, callee: unknown): boolean {
  const access = contextAccessOf(body, 'fail');
  return access !== undefined && isContextCallee(callee, access, 'fail');
}

function foreignPairOf(call: NodeRecord, names: CoreNames): OpPair | undefined {
  const callee = call['callee'];
  const root = calleeRoot(callee);
  if (root === undefined) return undefined;
  let inner: NodeRecord | undefined;
  for (let fn = enclosingFunction(call); fn !== undefined; fn = enclosingFunction(fn)) {
    const isBody = isOpBody(fn, names);
    if (isBody && ownsCallee(fn, callee)) {
      return inner === undefined ? undefined : { outer: fn, inner };
    }
    if (bindsRoot(fn, root)) return undefined;
    if (isBody) inner ??= fn;
  }
  return undefined;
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
          const pair = foreignPairOf(call, imports.names());
          if (pair === undefined) return;
          context.report({
            node: asNode(call),
            messageId: 'foreignFail',
            data: { outer: opNameOf(pair.outer), inner: opNameOf(pair.inner) },
          });
        },
      };
    },
  });
  eslintCompatPlugin({ meta: { name: 'no-foreign-fail' }, rules: { 'no-foreign-fail': rule } });
  return rule;
}

export const noForeignFailRule: YagniRule = Object.freeze(noForeignFail());
