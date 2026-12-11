import type { Fixer, Node } from '@oxlint/plugins';
import type { Node as TsNode, Symbol as TsSymbol, Type, TypeChecker } from 'typescript';
import {
  asNode,
  asRecord,
  droppedValues,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { droppedCallOf } from '../kit/call-shapes.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { declaredVariablesAt } from '../kit/node-guards.ts';
import { getTypedServices } from '../kit/typed.ts';
import type { TypedServices } from '../kit/typed.ts';
import { aliasTargetOf, isTypeParameterType, substitutionBaseOf } from '../kit/type-flags.ts';
import { messagesOf } from '../catalogue.ts';
import { FLOATING_RESULT_EXPORTS, coreNames, isFunctionNode, isOpBuild } from '../kit/core-ops.ts';
import type { CoreNames, OpContextAccess } from '../kit/core-ops.ts';
import { isImportedOpBuild, stableOpContext } from '../kit/core-callee.ts';
import { floatingOwnedValue } from '../kit/owned-chain.ts';

const OP_RETURNING: ReadonlySet<string> = new Set(['settle', 'asResult']);

const MAX_OP_UNWRAP_DEPTH = 4;

const CORE_MODULE = '@better-effect/core';
const OP_TYPE = 'Op';

type CoreOpCache = WeakMap<object, ReadonlySet<TsSymbol>>;

function wrappedTypes(checker: TypeChecker, type: Type): readonly Type[] | undefined {
  const base = substitutionBaseOf(type);
  if (base !== undefined) return [base];
  if (type.isIntersection()) return type.types;
  if (!isTypeParameterType(type)) return undefined;
  const constraint = checker.getBaseConstraintOfType(type);
  return constraint === undefined || constraint === type ? [] : [constraint];
}

function isOpType(
  checker: TypeChecker,
  type: Type,
  depth: number,
  coreOps: ReadonlySet<TsSymbol>,
): boolean {
  const wrapped = wrappedTypes(checker, type);
  if (wrapped !== undefined) {
    return (
      depth < MAX_OP_UNWRAP_DEPTH &&
      wrapped.some((inner) => isOpType(checker, inner, depth + 1, coreOps))
    );
  }
  const symbol = type.getSymbol();
  if (depth === 0) return symbol?.getName() === OP_TYPE;
  return symbol !== undefined && coreOps.has(symbol);
}

const isCoreSpecifier = (node: unknown): node is TsNode =>
  isRecord(node) && node['text'] === CORE_MODULE;

function opExportOf(checker: TypeChecker, specifier: TsNode): readonly TsSymbol[] {
  const core = checker.getSymbolAtLocation(specifier);
  if (core === undefined) return [];
  const exported = checker.getExportsOfModule(core).find((symbol) => symbol.getName() === OP_TYPE);
  if (exported === undefined) return [];
  const target = aliasTargetOf(checker, exported);
  return target === undefined ? [exported] : [exported, target];
}

function findCoreOps({ program, checker }: TypedServices): ReadonlySet<TsSymbol> {
  const specifiers = program
    .getSourceFiles()
    .filter(
      (file) =>
        !program.isSourceFileDefaultLibrary(file) && !program.isSourceFileFromExternalLibrary(file),
    )
    .flatMap((file) =>
      file.statements.map((statement) =>
        'moduleSpecifier' in statement ? statement.moduleSpecifier : undefined,
      ),
    )
    .filter(isCoreSpecifier);
  return new Set(specifiers.flatMap((specifier) => opExportOf(checker, specifier)));
}

function coreOpsOf(cache: CoreOpCache, services: TypedServices): ReadonlySet<TsSymbol> {
  const found = cache.get(services.program) ?? findCoreOps(services);
  cache.set(services.program, found);
  return found;
}

export const noFloatingOpRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-floating-op',
    meta: {
      type: 'problem',
      fixable: 'code',
      hasSuggestions: true,
      schema: [],
      docs: {
        description:
          'Report a dropped result of use, settle or run, also in a compound statement, or an op that is never run.',
      },
      messages: messagesOf('no-floating-op'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let names: CoreNames = new Map();
      const coreOps: CoreOpCache = new WeakMap();

      const textOf = (node: NodeRecord): string => context.sourceCode.getText(asNode(node));

      const reportChain = (node: NodeRecord): void => {
        context.report({ node: asNode(node), messageId: 'floatingChain' });
      };

      const canAwait = (statement: NodeRecord): boolean => {
        let current = parentOf(statement);
        while (current !== undefined) {
          if (current['type'] === 'StaticBlock') return false;
          if (isFunctionNode(current)) return current['async'] === true;
          current = parentOf(current);
        }
        return true;
      };

      const checkCompound = (statement: NodeRecord): void => {
        const expression = statement['expression'];
        if (!isRecord(expression)) return;
        const voided =
          expression['type'] === 'UnaryExpression' && expression['operator'] === 'void';
        const dropped = voided ? expression['argument'] : expression;
        if (!isRecord(dropped)) return;
        const access = stableOpContext(context.sourceCode, statement, names)?.access;
        for (const value of droppedValues(dropped)) {
          if (value['type'] !== 'CallExpression') continue;
          const owned = floatingOwnedValue(context.sourceCode, value, names);
          if (owned === undefined) continue;
          if (owned.chained) reportChain(value);
          else reportCall(statement, value, value, access, owned.exported);
        }
      };

      const checkStatement = (node: Node): void => {
        const statement = asRecord(node);
        const found = droppedCallOf(statement);
        if (found === undefined) {
          checkCompound(statement);
          return;
        }
        const { expression, call: dropped } = found;
        const owned = floatingOwnedValue(context.sourceCode, dropped, names);
        if (owned?.chained === true) {
          reportChain(expression);
          return;
        }
        if (isImportedOpBuild(context.sourceCode, dropped, names)) {
          context.report({ node: asNode(expression), messageId: 'floatingOp' });
          return;
        }
        const access = stableOpContext(context.sourceCode, statement, names)?.access;
        if (owned !== undefined) {
          reportCall(statement, expression, dropped, access, owned.exported);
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
          wrapInUse && access !== undefined ? `${access.text}(${textOf(call)})` : textOf(call);
        const [start, end] = rangeOf(expression);
        context.report({
          node: asNode(reportedFloatingCall(expression, call, exported)),
          messageId: 'floatingCall',
          ...(fixable
            ? { fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], `await ${text}`) }
            : {}),
        });
      };

      const reportTypedOp = (
        statement: NodeRecord,
        expression: NodeRecord,
        call: NodeRecord,
        access: OpContextAccess | undefined,
      ): void => {
        const services = getTypedServices(context);
        if (services === undefined) return;
        const type = services.checker.getTypeAtLocation(services.toTsNode(asNode(call)));
        if (!isOpType(services.checker, type, 0, coreOpsOf(coreOps, services))) return;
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
                      fixer.replaceTextRange([start, end], `await ${access.text}(${textOf(call)})`),
                  },
                ],
              }
            : {}),
        });
      };

      const checkDeclaration = (node: Node): void => {
        const declaration = asRecord(node);
        const parent = parentOf(declaration);
        if (parent?.['type'] !== 'Program' || !Array.isArray(declaration['declarations'])) return;
        for (const declarator of nodesOf(declaration['declarations'])) {
          const id = declarator['id'];
          if (
            !isRecord(id) ||
            id['type'] !== 'Identifier' ||
            !isOpBuild(declarator['init'], names)
          ) {
            continue;
          }
          const used = declaredVariablesAt(context.sourceCode, declarator).some((variable) =>
            variable.references.some((reference) => differentValue(reference.identifier, id)),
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
  }),
);

function reportedFloatingCall(
  expression: NodeRecord,
  call: NodeRecord,
  exported: string | undefined,
): NodeRecord {
  const callee = call['callee'];
  if (
    exported !== undefined &&
    FLOATING_RESULT_EXPORTS.has(exported) &&
    isRecord(callee) &&
    callee['type'] === 'MemberExpression'
  ) {
    return call;
  }
  return expression;
}

function differentValue(left: unknown, right: unknown): boolean {
  return left !== right;
}
