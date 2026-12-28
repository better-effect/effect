import type { Node, SourceCode } from '@oxlint/plugins';
import type { Type } from 'typescript';
import { asNode, asRecord, literalOf, nodesOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreCalleeOf } from '../kit/core-callee.ts';
import type { CoreCallee } from '../kit/core-callee.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { projectRelativePath } from '../kit/generated.ts';
import { typeArgsOf } from '../kit/op-spec.ts';
import { isTestFile } from '../kit/test-file.ts';
import { getTypedServices } from '../kit/typed.ts';
import type { TypedServices } from '../kit/typed.ts';
import { isUnknownType, typeTestOf, UNKNOWN_TYPE_TEXT } from '../kit/type-flags.ts';
import type { TypeTest } from '../kit/type-flags.ts';
import { messagesOf } from '../catalogue.ts';

export const ANY_TYPE_TEXT = 'any';

export const UNNAMED_OP_NAME = '(unnamed)';

export const OP_EXPORT = 'op';

export const ERRORS_MEMBER = 'errors';

export const ERROR_TYPE_NAME = 'error';

type Declared = typeof ANY_TYPE_TEXT | typeof UNKNOWN_TYPE_TEXT;

const isErrorType = (type: Type): boolean =>
  'intrinsicName' in type && type.intrinsicName === ERROR_TYPE_NAME;

function failureTypeOf(services: TypedServices, spec: Type): Type | undefined {
  const member = services.checker.getPropertyOfType(spec, ERRORS_MEMBER);
  const [declaration] = member?.declarations ?? [];
  return member === undefined || declaration === undefined
    ? undefined
    : services.checker.getTypeOfSymbolAtLocation(member, declaration);
}

function declaredOf(
  services: TypedServices,
  isAny: TypeTest,
  argument: NodeRecord,
): Declared | undefined {
  const isDeclaredAny: TypeTest = (type) => isAny(type) && !isErrorType(type);
  const spec = services.checker.getTypeAtLocation(services.toTsNode(asNode(argument)));
  if (isDeclaredAny(spec)) return ANY_TYPE_TEXT;
  const failures = failureTypeOf(services, spec);
  if (failures === undefined) return undefined;
  if (isDeclaredAny(failures)) return ANY_TYPE_TEXT;
  return isUnknownType(services.checker, failures) ? UNKNOWN_TYPE_TEXT : undefined;
}

function opNameOf(call: NodeRecord, sourceCode: SourceCode): string {
  const [first] = nodesOf(call['arguments']);
  if (first === undefined) return UNNAMED_OP_NAME;
  const [start, end] = rangeOf(first);
  return literalOf(first) ?? sourceCode.text.slice(start, end);
}

export const noUntypedFailureRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-untyped-failure',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report an op whose declared failure type is unknown or any.' },
      messages: messagesOf('no-untyped-failure'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let exempt = false;
      let calleeOf: CoreCallee | undefined;
      return {
        before(): void {
          exempt = isTestFile(projectRelativePath(context.filename, context.cwd));
        },
        Program(): void {
          calleeOf = coreCalleeOf(context.sourceCode);
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          if (exempt || calleeOf?.(call['callee']) !== OP_EXPORT) return;
          const [argument] = typeArgsOf(call);
          const services = getTypedServices(context);
          const isAny =
            services === undefined ? undefined : typeTestOf(services.checker, 'getAnyType');
          if (argument === undefined || services === undefined || isAny === undefined) return;
          const declared = declaredOf(services, isAny, argument);
          if (declared === undefined) return;
          const name = opNameOf(call, context.sourceCode);
          context.report({
            node: asNode(argument),
            messageId: 'untypedFailure',
            data: { name, declared },
          });
        },
      };
    },
  }),
);
