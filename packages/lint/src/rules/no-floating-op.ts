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
import { messagesOf } from '../catalogue.ts';
import { coreNames, isFunctionNode, isOpBuild } from '../kit/core-ops.ts';
import type { CoreNames, OpContextAccess } from '../kit/core-ops.ts';
import { floatingOwnedCall, isImportedOpBuild, stableOpContext } from '../kit/core-callee.ts';

const OP_RETURNING: ReadonlySet<string> = new Set(['settle', 'asResult']);

const FLAG_TYPE_PARAMETER = 262144;
const FLAG_SUBSTITUTION = 33554432;
const FLAG_ALIAS = 2097152;

const MAX_OP_UNWRAP_DEPTH = 4;

const CORE_MODULE = '@better-effect/core';
const OP_TYPE = 'Op';

type CoreOpCache = WeakMap<object, ReadonlySet<TsSymbol>>;

function isCompilerType(value: unknown): value is Type {
  return typeof value === 'object' && value !== null && 'flags' in value;
}

function substitutionBase(type: Type): Type | undefined {
  if ((type.flags & FLAG_SUBSTITUTION) === 0 || !('baseType' in type)) return undefined;
  const base: unknown = Reflect.get(type, 'baseType');
  return isCompilerType(base) ? base : undefined;
}

function wrappedTypes(checker: TypeChecker, type: Type): readonly Type[] | undefined {
  if ((type.flags & FLAG_SUBSTITUTION) !== 0) {
    const base = substitutionBase(type);
    return base === undefined ? [] : [base];
  }
  if (type.isIntersection()) return type.types;
  if ((type.flags & FLAG_TYPE_PARAMETER) === 0) return undefined;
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
  const aliased = (exported.flags & FLAG_ALIAS) !== 0;
  return aliased ? [exported, checker.getAliasedSymbol(exported)] : [exported];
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
          const owned = floatingOwnedCall(context.sourceCode, value, names);
          if (owned !== undefined) reportCall(statement, value, value, access, owned);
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
        if (isImportedOpBuild(context.sourceCode, dropped, names)) {
          context.report({ node: asNode(expression), messageId: 'floatingOp' });
          return;
        }
        const access = stableOpContext(context.sourceCode, statement, names)?.access;
        const owned = floatingOwnedCall(context.sourceCode, dropped, names);
        if (owned !== undefined) {
          reportCall(statement, expression, dropped, access, owned);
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
          node: asNode(expression),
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

function differentValue(left: unknown, right: unknown): boolean {
  return left !== right;
}
