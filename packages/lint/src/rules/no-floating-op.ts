import type { Fixer, Node } from '@oxlint/plugins';
import type {
  Node as TsNode,
  SubstitutionType,
  Symbol as TsSymbol,
  Type,
  TypeChecker,
} from 'typescript';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { getTypedServices } from '../kit/typed.ts';
import type { TypedServices } from '../kit/typed.ts';
import { messagesOf } from '../catalogue.ts';
import {
  coreExportOf,
  coreNames,
  enclosingFunction,
  isOpBuild,
  opContextAt,
} from '../kit/core-ops.ts';
import type { CoreNames, OpContextAccess } from '../kit/core-ops.ts';

/** Core functions whose result carries a failure and must not be dropped. */
export const RESULT_FUNCTIONS: ReadonlySet<string> = new Set(['run', 'settle', 'asResult']);

/** Core functions that return an op, which only `use` or `run` can run. */
const OP_RETURNING: ReadonlySet<string> = new Set(['settle', 'asResult']);

// TypeFlags and SymbolFlags values, read without importing `typescript` at run time.
const FLAG_TYPE_PARAMETER = 262144;
const FLAG_SUBSTITUTION = 33554432;
const FLAG_ALIAS = 2097152;

/** How many wrappers around an op type are opened, so that a self-referencing type ends the search. */
const MAX_OP_UNWRAP_DEPTH = 4;

const CORE_MODULE = '@better-effect/core';
const OP_TYPE = 'Op';

/** The `Op` symbols of core, found once for each program. */
type CoreOpCache = WeakMap<object, ReadonlySet<TsSymbol>>;

/** The types behind `NoInfer`, an intersection or a type parameter; undefined for any other type. */
function wrappedTypes(checker: TypeChecker, type: Type): readonly Type[] | undefined {
  if ((type.flags & FLAG_SUBSTITUTION) !== 0) return [(type as SubstitutionType).baseType];
  if (type.isIntersection()) return type.types;
  if ((type.flags & FLAG_TYPE_PARAMETER) === 0) return undefined;
  const constraint = checker.getBaseConstraintOfType(type);
  return constraint === undefined || constraint === type ? [] : [constraint];
}

/** A type reached directly is an op by its name; behind a wrapper only an `Op` of core counts. */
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

/** The `Op` that the module at `specifier` exports and, for a re-export, the symbol it aliases. */
function opExportOf(checker: TypeChecker, specifier: TsNode): readonly TsSymbol[] {
  const core = checker.getSymbolAtLocation(specifier);
  if (core === undefined) return [];
  const exported = checker.getExportsOfModule(core).find((symbol) => symbol.getName() === OP_TYPE);
  if (exported === undefined) return [];
  const aliased = (exported.flags & FLAG_ALIAS) !== 0;
  return aliased ? [exported, checker.getAliasedSymbol(exported)] : [exported];
}

/** Every `Op` of core that an import or export of the program's own files reaches, one per installation. */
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
    const coreOps: CoreOpCache = new WeakMap();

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

    /**
     * Typed branch: an expression statement whose type is `Op<...>`, also behind `NoInfer`, as a
     * member of an intersection or as the constraint of a type parameter; silent without type
     * information.
     */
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
