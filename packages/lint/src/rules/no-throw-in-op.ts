import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nameOrValueOf, parentOf, span } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  accessOfParam,
  coreNames,
  emptyParens,
  isFunctionNode,
  isOpBody,
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { addToObjectPattern } from '../kit/edits.ts';
import type { Edit } from '../kit/edits.ts';
import { importDeclarations, importedLocalNames } from '../kit/imports.ts';
import { declarationEdits, reachesContextFail } from '../kit/op-spec.ts';
import { messagesOf } from '../catalogue.ts';

/** Default of the `taggedModules` option: an imported class is not judged because nothing is known about it. */
export const DEFAULT_TAGGED_MODULES: readonly string[] = Object.freeze([]);

/** Class declarations of the top level (exported or not), by name. */
function classDeclarations(program: Node): ReadonlyMap<string, NodeRecord> {
  const classes = new Map<string, NodeRecord>();
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return classes;
  for (const statement of body as readonly unknown[]) {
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

/** Local names bound by an import declaration whose module is listed in `modules`. */
function importLocals(statement: NodeRecord, modules: ReadonlySet<string>): readonly string[] {
  const source = nameOrValueOf(statement['source']);
  return source !== undefined && modules.has(source) ? importedLocalNames(statement) : [];
}

/** Local names of classes imported from a module listed in `modules`. */
function importedFrom(program: Node, modules: ReadonlySet<string>): ReadonlySet<string> {
  return new Set(
    importDeclarations(program).flatMap((statement) => importLocals(statement, modules)),
  );
}

/** The base class expression of a class, looking through an instantiation wrapper. */
function baseOf(declaration: NodeRecord): NodeRecord | undefined {
  const base = declaration['superClass'];
  if (!isRecord(base)) return undefined;
  const inner = base['expression'];
  return base['type'] === 'TSInstantiationExpression' && isRecord(inner) ? inner : base;
}

/** True when `base` is a core `NamedError(...)` call (or its old name `Tagged`) or an identifier of an already tagged class. */
function isTaggedBase(base: NodeRecord, tagged: ReadonlySet<string>, names: CoreNames): boolean {
  const callee = base['type'] === 'CallExpression' ? base['callee'] : undefined;
  const viaCore =
    isRecord(callee) &&
    callee['type'] === 'Identifier' &&
    ['NamedError', 'Tagged'].includes(names.get(String(callee['name'])) ?? '');
  return viaCore || (base['type'] === 'Identifier' && tagged.has(String(base['name'])));
}

/** Names of same-file classes that extend `NamedError(...)` from core, directly or through another such class. */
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

/** Nearest enclosing function of a node; undefined when a class body is reached first or there is none. */
function nearestFunction(node: NodeRecord): NodeRecord | undefined {
  let current = parentOf(node);
  while (current !== undefined) {
    if (isFunctionNode(current)) return current;
    if (current['type'] === 'ClassBody') return undefined;
    current = parentOf(current);
  }
  return undefined;
}

/** True when the throw rethrows the parameter of the `catch` clause that encloses it (inside `fn`). */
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

/** True for a value import declaration of `@better-effect/core` that has a specifier list. */
function isCoreValueImport(statement: unknown): statement is NodeRecord {
  if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') return false;
  const source = statement['source'];
  return (
    isRecord(source) &&
    source['value'] === '@better-effect/core' &&
    statement['importKind'] !== 'type' &&
    Array.isArray(statement['specifiers'])
  );
}

/** True for a value `ImportSpecifier` (not a namespace, default or type specifier). */
function isValueSpecifier(specifier: unknown): specifier is NodeRecord {
  return (
    isRecord(specifier) &&
    specifier['type'] === 'ImportSpecifier' &&
    specifier['importKind'] !== 'type'
  );
}

/** The last named specifier of a value import of core, or undefined when there is no such import. */
function lastCoreSpecifier(program: Node): NodeRecord | undefined {
  const body = asRecord(program)['body'];
  const statements: readonly unknown[] = Array.isArray(body) ? body : [];
  const specifiers = statements
    .filter(isCoreValueImport)
    .flatMap((statement) => statement['specifiers'] as readonly unknown[])
    .filter(isValueSpecifier);
  return specifiers[specifiers.length - 1];
}

/** What the thrown expression says about its class: the class name of `new X(...)`, else undefined. */
function thrownClass(argument: NodeRecord): string | undefined {
  const callee = argument['type'] === 'NewExpression' ? argument['callee'] : undefined;
  return isRecord(callee) && callee['type'] === 'Identifier' ? String(callee['name']) : undefined;
}

/** True for `new Error()` and `new Error(message)`: at most one argument, and not a spread. */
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

/** Reports every `throw` of an op body: `return fail(...)` for an expected failure, `unreachable()` for a bug. */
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
          'Report a throw inside an op body; return the failure with fail or call unreachable.',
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

      /** Edits that make `fail` reachable in the body function; `text` is how to call it. */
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

      /** Edits for `callUnreachable`: the local name of `unreachable` and the import edit when it is missing. */
      const unreachableAccess = (
        fixer: Fixer,
      ):
        | {
            readonly text: string;
            readonly edits: readonly ReturnType<Fixer['insertTextAfterRange']>[];
          }
        | undefined => {
        for (const [local, imported] of names) {
          if (imported === 'unreachable') return { text: local, edits: [] };
        }
        if (lastImport === undefined) return undefined;
        return {
          text: 'unreachable',
          edits: [fixer.insertTextAfterRange(span(lastImport), ', unreachable')],
        };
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

      /** The `callUnreachable` suggestion for `throw new Error(...)`. */
      const callUnreachableSuggestion = (
        range: [number, number],
        replacement: (access: string) => string,
      ) => ({
        messageId: 'callUnreachable',
        fix: (fixer: Fixer) => {
          const access = unreachableAccess(fixer);
          if (access === undefined) return [];
          return [...access.edits, fixer.replaceTextRange(range, replacement(access.text))];
        },
      });

      const declarationOf = (
        statement: NodeRecord,
        argument: NodeRecord,
        fn: NodeRecord,
        className: string,
      ): readonly Edit[] => {
        const declaration = tagged.has(className) ? classes.get(className) : undefined;
        if (declaration === undefined) return [];
        const callee = argument['callee'] as NodeRecord;
        return declarationEdits(context, { statement, callee, fn, declaration });
      };

      /** The editor suggestions for one reported throw: `returnFail`, `callUnreachable`, or none. */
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
            declarationOf(asRecord(node), argument, fn, className),
          );
        }
        const canCallUnreachable =
          lastImport !== undefined || [...names.values()].includes('unreachable');
        if (!canCallUnreachable || !isPlainErrorCall(argument, className)) return [];
        const args: readonly unknown[] = Array.isArray(argument['arguments'])
          ? argument['arguments']
          : [];
        const first = args[0];
        const messageText = isRecord(first) ? context.sourceCode.getText(asNode(first)) : '';
        return [
          callUnreachableSuggestion(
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
        },
        ThrowStatement: check,
      };
    },
  }),
);
