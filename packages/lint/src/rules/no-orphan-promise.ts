import type { Node } from '@oxlint/plugins';
import type { Type } from 'typescript';
import { asNode, asRecord, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  airlockWrappers,
  coreMemberOf,
  coreNames,
  coreNamespaces,
  isAirlockCallback,
  isFunctionNode,
  isOpBody,
  opContextAt,
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { getTypedServices } from '../kit/typed.ts';
import type { TypedServices } from '../kit/typed.ts';
import { messagesOf } from '../catalogue.ts';

/** Core calls whose dropped result belongs to `no-floating-op`. */
export const FLOATING_OP_OWNED: ReadonlySet<string> = new Set(['run', 'settle', 'asResult']);

/** True when the type, or one member of a union, has a callable `then`. */
export function isThenable(services: TypedServices, node: Node): boolean {
  const { checker } = services;
  const tsNode = services.toTsNode(node);
  const type = checker.getTypeAtLocation(tsNode);
  const parts: readonly Type[] = type.isUnion() ? type.types : [type];
  return parts.some((part) => {
    const then = part.getProperty('then');
    return (
      then !== undefined &&
      checker.getTypeOfSymbolAtLocation(then, tsNode).getCallSignatures().length > 0
    );
  });
}

/** Reports a thenable statement in an op body (typed). */
export const noOrphanPromiseRule: YagniRule = defineYagniRule({
  name: 'no-orphan-promise',
  meta: {
    type: 'problem',
    schema: [],
    docs: {
      description:
        'Report a promise started inside an op that is not awaited, returned or owned by a scope.',
    },
    messages: messagesOf('no-orphan-promise'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let namespaces: ReadonlySet<string> = new Set();
    let wrappers: ReadonlySet<string> = new Set();

    /** True when the nearest op body or airlock callback around the node is an op body. */
    const inOpBody = (node: NodeRecord): boolean => {
      let current = parentOf(node);
      while (current !== undefined) {
        if (isFunctionNode(current)) {
          if (isOpBody(current, names)) return true;
          if (isAirlockCallback(current, names, wrappers)) return false;
        }
        current = parentOf(current);
      }
      return false;
    };

    /** The call is an op-context `use` or a core `run`, `settle` or `asResult`. */
    const isOwnedCall = (call: NodeRecord): boolean => {
      const callee = call['callee'];
      const access = opContextAt(call, names);
      if (
        isRecord(callee) &&
        access !== undefined &&
        context.sourceCode.getText(asNode(callee)) === access.text
      ) {
        return true;
      }
      const member = coreMemberOf(callee, names, namespaces);
      return member !== undefined && FLOATING_OP_OWNED.has(member);
    };

    /** True when the chain starts at an op-context `use` or a core `run`, `settle` or `asResult`. */
    const startsAtOwnedCall = (expression: unknown): boolean => {
      let current: unknown = expression;
      while (isRecord(current)) {
        if (current['type'] === 'CallExpression') {
          if (isOwnedCall(current)) return true;
          const callee = current['callee'];
          current =
            isRecord(callee) && callee['type'] === 'MemberExpression'
              ? callee['object']
              : undefined;
        } else if (current['type'] === 'MemberExpression') {
          current = current['object'];
        } else {
          return false;
        }
      }
      return false;
    };

    return {
      Program(program: Node): void {
        names = coreNames(program);
        namespaces = coreNamespaces(program);
        wrappers = airlockWrappers(program, names);
      },
      ExpressionStatement(node: Node): void {
        const statement = asRecord(node);
        const expression = statement['expression'];
        if (!isRecord(expression) || !inOpBody(statement)) return;
        const peeled =
          expression['type'] === 'UnaryExpression' && expression['operator'] === 'void'
            ? expression['argument']
            : expression;
        if (!isRecord(peeled) || startsAtOwnedCall(peeled)) return;
        const services = getTypedServices(context);
        if (services === undefined || !isThenable(services, asNode(peeled))) return;
        context.report({ node: asNode(expression), messageId: 'orphanPromise' });
      },
    };
  },
});
