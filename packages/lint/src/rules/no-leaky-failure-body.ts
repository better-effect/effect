import type { Node } from '@oxlint/plugins';
import type { Type, TypeChecker } from 'typescript';
import { asNode, asRecord, isRecord, nodesOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { FAILURE_TAG_KEYS } from '../kit/failure-tag.ts';
import { listOf } from '../kit/node-guards.ts';
import { propertyKeyName } from '../kit/options.ts';
import { getTypedServices } from '../kit/typed.ts';
import type { TypedServices } from '../kit/typed.ts';
import { isUnknownType, typeArgumentsOf, typeTestOf } from '../kit/type-flags.ts';
import type { TypeTest } from '../kit/type-flags.ts';
import {
  DEFAULT_RECIPE_DIRS,
  DEFAULT_ROUTE_FUNCTIONS,
  failuresProperties,
  isRecipeCall,
  RECIPE_OPTION_PROPERTIES,
} from './no-unmapped-failure/recipe.ts';
import { messagesOf } from '../catalogue.ts';

interface TypeTests {
  readonly isAny: TypeTest;
  readonly isNever: TypeTest;
  readonly isNumber: TypeTest;
}

function testsOf(checker: TypeChecker): TypeTests | undefined {
  const isAny = typeTestOf(checker, 'getAnyType');
  const isNever = typeTestOf(checker, 'getNeverType');
  const isNumber = typeTestOf(checker, 'getNumberType');
  return isAny === undefined || isNever === undefined || isNumber === undefined
    ? undefined
    : { isAny, isNever, isNumber };
}

function errorTypeOf(checker: TypeChecker, tests: TypeTests, op: Type): Type | undefined {
  const error = typeArgumentsOf(checker, op)[1];
  if (
    error === undefined ||
    tests.isAny(error) ||
    tests.isNever(error) ||
    isUnknownType(checker, error)
  ) {
    return undefined;
  }
  return error;
}

function failureOf(
  services: TypedServices,
  error: Type,
  key: string,
  at: NodeRecord,
): Type | undefined {
  const members = error.isUnion() ? error.types : [error];
  const tsAt = services.toTsNode(asNode(at));
  return members.find((member) =>
    FAILURE_TAG_KEYS.some((tagKey) => {
      const symbol = services.checker.getPropertyOfType(member, tagKey);
      if (symbol === undefined) return false;
      const tagType = services.checker.getTypeOfSymbolAtLocation(symbol, tsAt);
      return tagType.isStringLiteral() && tagType.value === key;
    }),
  );
}

function sensitiveFieldOf(
  services: TypedServices,
  failure: Type,
  fields: readonly string[],
): string | undefined {
  return fields.find((field) => {
    const symbol = services.checker.getPropertyOfType(failure, field);
    return (symbol?.declarations ?? []).some(
      (declaration) => !services.program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
    );
  });
}

export const DEFAULT_SENSITIVE_FIELDS: readonly string[] = Object.freeze([
  'cause',
  'stack',
  'sql',
  'query',
  'token',
  'secret',
  'password',
]);

export interface NoLeakyFailureBodyOptions {
  readonly sensitiveFields: readonly string[];
  readonly routeFunctions: readonly string[];
  readonly recipeDirs: readonly string[];
}

export const DEFAULT_NO_LEAKY_FAILURE_BODY_OPTIONS: NoLeakyFailureBodyOptions = Object.freeze({
  sensitiveFields: DEFAULT_SENSITIVE_FIELDS,
  routeFunctions: DEFAULT_ROUTE_FUNCTIONS,
  recipeDirs: DEFAULT_RECIPE_DIRS,
});

export const noLeakyFailureBodyRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-leaky-failure-body',
    meta: {
      type: 'suggestion',
      schema: [
        {
          type: 'object',
          properties: {
            sensitiveFields: { type: 'array', items: { type: 'string' } },
            ...RECIPE_OPTION_PROPERTIES,
          },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Report a numeric status entry that sends a sensitive failure field.' },
      messages: messagesOf('no-leaky-failure-body'),
    },
    defaultOptions: [DEFAULT_NO_LEAKY_FAILURE_BODY_OPTIONS],
    createOnce: (context) => {
      let options: NoLeakyFailureBodyOptions = DEFAULT_NO_LEAKY_FAILURE_BODY_OPTIONS;

      const checkEntry = (
        services: TypedServices,
        tests: TypeTests,
        error: Type,
        entry: NodeRecord,
      ): void => {
        if (entry['type'] !== 'Property' || entry['computed'] === true) return;
        const key = propertyKeyName(entry);
        const value = entry['value'];
        if (key === undefined || !isRecord(value)) return;
        const valueType = services.checker.getTypeAtLocation(services.toTsNode(asNode(value)));
        if (!valueType.isNumberLiteral() && !tests.isNumber(valueType)) return;
        const failure = failureOf(services, error, key, entry);
        if (failure === undefined) return;
        const field = sensitiveFieldOf(services, failure, options.sensitiveFields);
        if (field === undefined) return;
        context.report({
          node: asNode(entry),
          messageId: 'leakyFailureBody',
          data: { tag: key, field },
        });
      };

      const checkFailures = (
        services: TypedServices,
        tests: TypeTests,
        error: Type,
        node: Node,
      ): void => {
        for (const property of failuresProperties(node)) {
          const map = property['value'];
          if (!isRecord(map) || map['type'] !== 'ObjectExpression') continue;
          for (const entry of nodesOf(map['properties'])) {
            checkEntry(services, tests, error, entry);
          }
        }
      };

      return {
        before(): void {
          [options] = readOptions<readonly [NoLeakyFailureBodyOptions]>(context, [
            DEFAULT_NO_LEAKY_FAILURE_BODY_OPTIONS,
          ]);
        },
        CallExpression(node: Node): void {
          if (!isRecipeCall(node, options)) return;
          const services = getTypedServices(context);
          const tests = services === undefined ? undefined : testsOf(services.checker);
          if (services === undefined || tests === undefined) return;
          const first = listOf(asRecord(node)['arguments']).at(0);
          if (!isRecord(first)) return;
          const error = errorTypeOf(
            services.checker,
            tests,
            services.checker.getTypeAtLocation(services.toTsNode(asNode(first))),
          );
          if (error === undefined) return;
          checkFailures(services, tests, error, node);
        },
      };
    },
  }),
);
