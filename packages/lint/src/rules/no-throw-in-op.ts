import type { Fixer, Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nameOrValueOf, parentOf, span } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { childOf, listOf } from '../kit/node-guards.ts';
import { accessOfParam, coreNames, emptyParens, isOpBody } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { addToObjectPattern } from '../kit/edits.ts';
import type { Edit } from '../kit/edits.ts';
import {
  importDeclarations,
  importedLocalNames,
  resolvesToImport,
  scopeOf,
  variableNamed,
} from '../kit/imports.ts';
import { isJavaScriptFile } from '../kit/javascript-file.ts';
import { declarationEdits, reachesContextFail } from '../kit/op-spec.ts';
import { packageSource } from '../kit/package-source.ts';
import { messagesOf } from '../catalogue.ts';
import { declaredPanic, panicImports } from './no-throw-in-op/declared-panic.ts';
import type { PanicImports } from './no-throw-in-op/declared-panic.ts';
import { nearestFunction } from './no-throw-in-op/nearest-function.ts';

export const DEFAULT_TAGGED_MODULES: readonly string[] = Object.freeze([]);

interface UnreachableAccess {
  readonly text: string;
  readonly importAfter?: NodeRecord;
}

function classDeclarations(program: Node): ReadonlyMap<string, NodeRecord> {
  const classes = new Map<string, NodeRecord>();
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return classes;
  for (const statement of listOf(body)) {
    if (!isRecord(statement)) continue;
    const declaration =
      statement['type'] === 'ExportNamedDeclaration' ||
      statement['type'] === 'ExportDefaultDeclaration'
        ? statement['declaration']
        : statement;
    if (!isRecord(declaration) || declaration['type'] !== 'ClassDeclaration') continue;
    const id = declaration['id'];
    if (isRecord(id) && typeof id['name'] === 'string') classes.set(id['name'], declaration);
  }
  return classes;
}

function importLocals(statement: NodeRecord, modules: ReadonlySet<string>): readonly string[] {
  const source = nameOrValueOf(statement['source']);
  return source !== undefined && modules.has(source) ? importedLocalNames(statement) : [];
}

function importedFrom(program: Node, modules: ReadonlySet<string>): ReadonlySet<string> {
  return new Set(
    importDeclarations(program).flatMap((statement) => importLocals(statement, modules)),
  );
}

function baseOf(declaration: NodeRecord): NodeRecord | undefined {
  const base = declaration['superClass'];
  if (!isRecord(base)) return undefined;
  const inner = base['expression'];
  return base['type'] === 'TSInstantiationExpression' && isRecord(inner) ? inner : base;
}

function isTaggedBase(base: NodeRecord, tagged: ReadonlySet<string>, names: CoreNames): boolean {
  const callee = base['type'] === 'CallExpression' ? base['callee'] : undefined;
  const viaCore =
    isRecord(callee) &&
    callee['type'] === 'Identifier' &&
    ['NamedError', 'Tagged'].includes(names.get(String(callee['name'])) ?? '');
  return viaCore || (base['type'] === 'Identifier' && tagged.has(String(base['name'])));
}

function taggedClasses(
  classes: ReadonlyMap<string, NodeRecord>,
  names: CoreNames,
): ReadonlySet<string> {
  const tagged = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const [name, declaration] of classes) {
      if (tagged.has(name)) continue;
      const base = baseOf(declaration);
      if (base === undefined || !isTaggedBase(base, tagged, names)) continue;
      tagged.add(name);
      grew = true;
    }
  }
  return tagged;
}

function rethrowsCatchParameter(
  statement: NodeRecord,
  argument: NodeRecord,
  fn: NodeRecord,
): boolean {
  if (argument['type'] !== 'Identifier') return false;
  let current = parentOf(statement);
  while (current !== undefined && current !== fn) {
    if (current['type'] === 'CatchClause') {
      const param = current['param'];
      if (isRecord(param) && param['type'] === 'Identifier' && param['name'] === argument['name']) {
        return true;
      }
    }
    current = parentOf(current);
  }
  return false;
}

function isCoreValueImport(statement: unknown): statement is NodeRecord {
  if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') return false;
  const source = statement['source'];
  return (
    isRecord(source) &&
    packageSource(source['value']) === '@better-effect/core' &&
    statement['importKind'] !== 'type' &&
    Array.isArray(statement['specifiers'])
  );
}

function isValueSpecifier(specifier: unknown): specifier is NodeRecord {
  return (
    isRecord(specifier) &&
    specifier['type'] === 'ImportSpecifier' &&
    specifier['importKind'] !== 'type'
  );
}

function lastCoreSpecifier(program: Node): NodeRecord | undefined {
  const body = asRecord(program)['body'];
  const statements: readonly unknown[] = Array.isArray(body) ? body : [];
  const specifiers = statements
    .filter(isCoreValueImport)
    .flatMap((statement) => listOf(statement['specifiers']))
    .filter(isValueSpecifier);
  return specifiers.at(-1);
}

function thrownClass(argument: NodeRecord): string | undefined {
  const callee = argument['type'] === 'NewExpression' ? argument['callee'] : undefined;
  return isRecord(callee) && callee['type'] === 'Identifier' ? String(callee['name']) : undefined;
}

function isPlainErrorCall(argument: NodeRecord, className: string | undefined): boolean {
  if (className !== 'Error') return false;
  const args: readonly unknown[] = Array.isArray(argument['arguments'])
    ? argument['arguments']
    : [];
  const first = args[0];
  return args.length <= 1 && !(isRecord(first) && first['type'] === 'SpreadElement');
}

function reportedThrowParts(
  statement: NodeRecord,
  names: CoreNames,
): { readonly argument: NodeRecord; readonly fn: NodeRecord } | undefined {
  const argument = statement['argument'];
  const fn = nearestFunction(statement);
  if (!isRecord(argument) || fn === undefined || !isOpBody(fn, names)) return undefined;
  return rethrowsCatchParameter(statement, argument, fn) ? undefined : { argument, fn };
}

export function reportedThrow(statement: NodeRecord, names: CoreNames): boolean {
  return reportedThrowParts(statement, names) !== undefined;
}

export const noThrowInOpRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-throw-in-op',
    meta: {
      type: 'problem',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: {
            taggedModules: { type: 'array', items: { type: 'string' } },
          },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Report a throw, or a panic of a declared failure, in an op body; return the failure with fail or call unreachable.',
      },
      messages: messagesOf('no-throw-in-op'),
    },
    defaultOptions: [{ taggedModules: DEFAULT_TAGGED_MODULES }],
    createOnce: (context) => {
      let modules: ReadonlySet<string> = new Set(DEFAULT_TAGGED_MODULES);
      let names: CoreNames = new Map();
      let classes: ReadonlyMap<string, NodeRecord> = new Map();
      let tagged: ReadonlySet<string> = new Set();
      let importedFromModules: ReadonlySet<string> = new Set();
      let lastImport: NodeRecord | undefined;
      let panics: PanicImports = { names: new Map(), namespaces: new Map() };

      const failAccess = (
        fixer: Fixer,
        fn: NodeRecord,
      ):
        | {
            readonly text: string;
            readonly edits: readonly ReturnType<Fixer['insertTextAfterRange']>[];
          }
        | undefined => {
        const params = fn['params'];
        const first: unknown = Array.isArray(params) ? params[0] : undefined;
        if (first === undefined) {
          const parens = emptyParens(fn, context.sourceCode.text);
          if (parens === undefined) return undefined;
          return {
            text: 'fail',
            edits: [fixer.replaceTextRange(parens, '({ fail })')],
          };
        }
        const existing = accessOfParam(first, 'fail');
        if (existing !== undefined) return { text: existing.text, edits: [] };
        if (!isRecord(first) || first['type'] !== 'ObjectPattern') return undefined;
        return { text: 'fail', edits: [addToObjectPattern(fixer, first, 'fail')] };
      };

      const isFreeName = (scope: Scope | null, name: string): boolean =>
        variableNamed(scope, name) === undefined &&
        context.sourceCode.scopeManager.globalScope?.through.some(
          (use) => use.identifier.name === name,
        ) !== true;

      const unreachableAccess = (statement: NodeRecord): UnreachableAccess | undefined => {
        const scope = scopeOf(context, statement);
        const locals = [...names.keys()].filter((local) => names.get(local) === 'unreachable');
        const text = locals.find((local) => resolvesToImport(scope, local));
        if (text !== undefined) return { text };
        if (locals.length > 0 || lastImport === undefined) return undefined;
        return isFreeName(scope, 'unreachable')
          ? { text: 'unreachable', importAfter: lastImport }
          : undefined;
      };

      const returnFailSuggestions = (
        statement: NodeRecord,
        fn: NodeRecord,
        replacement: (access: string) => string,
        declared: readonly Edit[],
      ) =>
        reachesContextFail(context, statement, fn)
          ? [
              {
                messageId: declared.length === 0 ? 'returnFail' : 'returnFailAndDeclare',
                fix: (fixer: Fixer) => {
                  const access = failAccess(fixer, fn);
                  if (access === undefined) return [];
                  return [
                    ...declared.map(({ range: [from, to], text }) =>
                      fixer.replaceTextRange([from, to], text),
                    ),
                    ...access.edits,
                    fixer.replaceTextRange(span(statement), replacement(access.text)),
                  ];
                },
              },
            ]
          : [];

      const callUnreachableSuggestion = (
        { text, importAfter }: UnreachableAccess,
        range: [number, number],
        replacement: (access: string) => string,
      ) => ({
        messageId: 'callUnreachable',
        fix: (fixer: Fixer) => {
          const call = fixer.replaceTextRange(range, replacement(text));
          return importAfter === undefined
            ? [call]
            : [fixer.insertTextAfterRange(span(importAfter), ', unreachable'), call];
        },
      });

      const declarationOf = (
        argument: NodeRecord,
        fn: NodeRecord,
        className: string,
      ): readonly Edit[] => {
        if (isJavaScriptFile(context.filename)) return [];
        const declaration = tagged.has(className) ? classes.get(className) : undefined;
        if (declaration === undefined) return [];
        const callee = childOf(argument, 'callee');
        if (callee === undefined) return [];
        return declarationEdits(context, { callee, fn, declaration });
      };

      const suggestionsFor = (
        node: Node,
        argument: NodeRecord,
        fn: NodeRecord,
        className: string | undefined,
      ) => {
        const range = span(asRecord(node));
        const semicolon = context.sourceCode.getText(node).endsWith(';') ? ';' : '';
        if (
          className !== undefined &&
          (tagged.has(className) || importedFromModules.has(className))
        ) {
          const argumentText = context.sourceCode.getText(asNode(argument));
          return returnFailSuggestions(
            asRecord(node),
            fn,
            (access) => `return ${access}(${argumentText})${semicolon}`,
            declarationOf(argument, fn, className),
          );
        }
        if (!isPlainErrorCall(argument, className)) return [];
        const unreachable = unreachableAccess(asRecord(node));
        if (unreachable === undefined) return [];
        const args: readonly unknown[] = Array.isArray(argument['arguments'])
          ? argument['arguments']
          : [];
        const first = args[0];
        const messageText = isRecord(first) ? context.sourceCode.getText(asNode(first)) : '';
        return [
          callUnreachableSuggestion(
            unreachable,
            range,
            (access) => `return ${access}(${messageText})${semicolon}`,
          ),
        ];
      };

      const check = (node: Node): void => {
        const parts = reportedThrowParts(asRecord(node), names);
        if (parts === undefined) return;
        const { argument, fn } = parts;
        const className = thrownClass(argument);
        context.report({
          node,
          messageId: 'throwInOp',
          data: { name: className ?? 'value' },
          suggest: suggestionsFor(node, argument, fn, className),
        });
      };

      const checkPanic = (node: Node): void => {
        const found = declaredPanic(context, asRecord(node), names, panics);
        if (found === undefined) return;
        const { callee, fn, beforeFail } = found;
        context.report({
          node,
          messageId: 'panicInOp',
          suggest:
            beforeFail === undefined
              ? []
              : returnFailSuggestions(callee, fn, (access) => `${beforeFail}${access}`, []),
        });
      };

      return {
        before(): void {
          const [options] = readOptions<readonly [{ readonly taggedModules: readonly string[] }]>(
            context,
            [{ taggedModules: DEFAULT_TAGGED_MODULES }],
          );
          modules = new Set(options.taggedModules);
        },
        Program(program: Node): void {
          names = coreNames(program);
          classes = classDeclarations(program);
          tagged = taggedClasses(classes, names);
          importedFromModules = importedFrom(program, modules);
          lastImport = lastCoreSpecifier(program);
          panics = panicImports(program);
        },
        ThrowStatement: check,
        CallExpression: checkPanic,
      };
    },
  }),
);
