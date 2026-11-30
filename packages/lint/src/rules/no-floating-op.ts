import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { getTypedServices } from '../kit/typed.ts';
import { messagesOf } from '../catalogue.ts';
import {
  coreExportOf,
  coreNames,
  enclosingFunction,
  isOpBuild,
  opContextAt,
} from './no-floating-op/core-bindings.ts';
import type { CoreNames, OpContextAccess } from './no-floating-op/core-bindings.ts';

/** Core functions whose result carries a failure and must not be dropped. */
export const RESULT_FUNCTIONS: ReadonlySet<string> = new Set(['run', 'settle', 'asResult']);

/** Core functions that return an op, which only `use` or `run` can run. */
const OP_RETURNING: ReadonlySet<string> = new Set(['settle', 'asResult']);

/** Reports a dropped result of `use`, `settle` or `run`, or an op that is built and never run. */
export const noFloatingOpRule: YagniRule = defineYagniRule({
  name: 'no-floating-op',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Report a dropped result of use, settle or run, or an op that is never run.',
    },
    messages: messagesOf('no-floating-op'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: CoreNames = new Map();

    const textOf = (node: NodeRecord): string => context.sourceCode.getText(asNode(node));

    /** `use` is called through the op context at this call: destructured name or `ctx.use`. */
    const isUseCall = (callee: unknown, access: OpContextAccess | undefined): boolean => {
      if (access === undefined || !isRecord(callee)) return false;
      if (access.kind === 'destructured') {
        return callee['type'] === 'Identifier' && callee['name'] === access.name;
      }
      const object = callee['object'];
      const property = callee['property'];
      return (
        callee['type'] === 'MemberExpression' &&
        callee['computed'] !== true &&
        isRecord(object) &&
        object['name'] === access.name &&
        isRecord(property) &&
        property['name'] === 'use'
      );
    };

    /** `await` may be written here: module top level, or the nearest function is async. */
    const canAwait = (statement: NodeRecord): boolean => {
      const fn = enclosingFunction(statement);
      return fn === undefined || fn['async'] === true;
    };

    const checkStatement = (node: Node): void => {
      const statement = asRecord(node);
      const expression = statement['expression'];
      if (!isRecord(expression)) return;
      const dropped =
        expression['type'] === 'UnaryExpression' && expression['operator'] === 'void'
          ? expression['argument']
          : expression;
      if (!isRecord(dropped) || dropped['type'] !== 'CallExpression') return;
      if (isOpBuild(dropped, names)) {
        context.report({ node: asNode(expression), messageId: 'floatingOp' });
        return;
      }
      const access = opContextAt(statement, names);
      const callee = dropped['callee'];
      const exported = coreExportOf(callee, names);
      const isResult = exported !== undefined && RESULT_FUNCTIONS.has(exported);
      if (isResult || isUseCall(callee, access)) {
        reportCall(statement, expression, dropped, access, exported);
        return;
      }
      reportTypedOp(statement, expression, dropped, access);
    };

    const reportCall = (
      statement: NodeRecord,
      expression: NodeRecord,
      call: NodeRecord,
      access: OpContextAccess | undefined,
      exported: string | undefined,
    ): void => {
      const wrapInUse = exported !== undefined && OP_RETURNING.has(exported);
      const fixable = canAwait(statement) && (!wrapInUse || access !== undefined);
      const text =
        wrapInUse && access !== undefined ? `${access.useText}(${textOf(call)})` : textOf(call);
      const [start, end] = rangeOf(expression);
      context.report({
        node: asNode(expression),
        messageId: 'floatingCall',
        ...(fixable
          ? { fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], `await ${text}`) }
          : {}),
      });
    };

    /** Typed branch: an expression statement whose type is `Op<...>`; silent without type information. */
    const reportTypedOp = (
      statement: NodeRecord,
      expression: NodeRecord,
      call: NodeRecord,
      access: OpContextAccess | undefined,
    ): void => {
      const services = getTypedServices(context);
      if (services === undefined) return;
      const symbolName = services.checker
        .getTypeAtLocation(services.toTsNode(asNode(call)))
        .getSymbol()
        ?.getName();
      if (symbolName !== 'Op') return;
      const [start, end] = rangeOf(expression);
      const suggestible = access !== undefined && canAwait(statement);
      context.report({
        node: asNode(expression),
        messageId: 'floatingOp',
        ...(suggestible
          ? {
              suggest: [
                {
                  messageId: 'awaitUse',
                  fix: (fixer: Fixer) =>
                    fixer.replaceTextRange(
                      [start, end],
                      `await ${access.useText}(${textOf(call)})`,
                    ),
                },
              ],
            }
          : {}),
      });
    };

    /** Reports a top-level, non-exported op constant that nothing references. */
    const checkDeclaration = (node: Node): void => {
      const declaration = asRecord(node);
      const parent = parentOf(declaration);
      if (parent?.['type'] !== 'Program' || !Array.isArray(declaration['declarations'])) return;
      for (const declarator of declaration['declarations'] as readonly NodeRecord[]) {
        const id = declarator['id'];
        if (!isRecord(id) || id['type'] !== 'Identifier' || !isOpBuild(declarator['init'], names)) {
          continue;
        }
        const used = context.sourceCode
          .getDeclaredVariables(
            declarator as unknown as Parameters<typeof context.sourceCode.getDeclaredVariables>[0],
          )
          .some((variable) =>
            variable.references.some((reference) => (reference.identifier as unknown) !== id),
          );
        if (!used) context.report({ node: asNode(id), messageId: 'floatingOp' });
      }
    };

    return {
      Program(program: Node): void {
        names = coreNames(program);
      },
      ExpressionStatement: checkStatement,
      VariableDeclaration: checkDeclaration,
    };
  },
});
