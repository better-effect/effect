import type { Node } from '@oxlint/plugins';
import type { Type } from 'typescript';
import { asNode, asRecord, droppedValues, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  FLOATING_RESULT_EXPORTS,
  airlockWrappers,
  coreNames,
  isFunctionNode,
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import {
  coreCalleeOf,
  floatingOwnedCall,
  isImportedAirlockCallback,
  isImportedOpBody,
} from '../kit/core-callee.ts';
import type { CoreCallee } from '../kit/core-callee.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { getTypedServices } from '../kit/typed.ts';
import type { TypedServices } from '../kit/typed.ts';
import { messagesOf } from '../catalogue.ts';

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

function peelVoid(expression: NodeRecord): unknown {
  return expression['type'] === 'UnaryExpression' && expression['operator'] === 'void'
    ? expression['argument']
    : expression;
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
    let wrappers: ReadonlySet<string> = new Set();
    let coreOf: CoreCallee = () => undefined;

    /** True when the nearest op body or airlock callback around the node is an op body. */
    const inOpBody = (node: NodeRecord): boolean => {
      let current = parentOf(node);
      while (current !== undefined) {
        if (isFunctionNode(current)) {
          if (isImportedOpBody(context.sourceCode, current, names)) return true;
          if (isImportedAirlockCallback(context.sourceCode, current, names, wrappers)) return false;
        }
        current = parentOf(current);
      }
      return false;
    };

    /** The call is an op-context `use` or a core `run`, `settle` or `asResult`. */
    const isOwnedCall = (call: NodeRecord): boolean => {
      if (floatingOwnedCall(context.sourceCode, call, names) !== undefined) return true;
      const callee = call['callee'];
      if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return false;
      const exported = coreOf(callee);
      return exported !== undefined && FLOATING_RESULT_EXPORTS.has(exported);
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

    const checkValues = (values: readonly NodeRecord[], services: TypedServices): void => {
      for (const value of values) {
        const owned =
          value['type'] === 'CallExpression' &&
          floatingOwnedCall(context.sourceCode, value, names) !== undefined;
        if (!owned && isThenable(services, asNode(value))) {
          context.report({ node: asNode(value), messageId: 'orphanPromise' });
        }
      }
    };

    const checkDropped = (expression: NodeRecord, peeled: NodeRecord): void => {
      const values = droppedValues(peeled);
      const plain = values.length === 1 && values[0] === peeled;
      if (plain && startsAtOwnedCall(peeled)) return;
      const services = getTypedServices(context);
      if (services === undefined) return;
      if (!plain) checkValues(values, services);
      else if (isThenable(services, asNode(peeled))) {
        context.report({ node: asNode(expression), messageId: 'orphanPromise' });
      }
    };

    return {
      Program(program: Node): void {
        names = coreNames(program);
        wrappers = airlockWrappers(program, names);
        coreOf = coreCalleeOf(context.sourceCode);
      },
      ExpressionStatement(node: Node): void {
        const statement = asRecord(node);
        const expression = statement['expression'];
        if (!isRecord(expression) || !inOpBody(statement)) return;
        const peeled = peelVoid(expression);
        if (isRecord(peeled)) checkDropped(expression, peeled);
      },
    };
  },
});
