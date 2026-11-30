import type { Fixer, Node, Range } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { accessOfParam, coreNames, isFunctionNode, isOpBody } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/** Default of the `taggedModules` option: an imported class is not judged because nothing is known about it. */
export const DEFAULT_TAGGED_MODULES: readonly string[] = [];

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

/** Local names of classes imported from a module listed in `modules`. */
function importedFrom(program: Node, modules: ReadonlySet<string>): ReadonlySet<string> {
  const found = new Set<string>();
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return found;
  for (const statement of body as readonly unknown[]) {
    if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') continue;
    const source = statement['source'];
    if (!isRecord(source) || typeof source['value'] !== 'string') continue;
    if (!modules.has(source['value']) || !Array.isArray(statement['specifiers'])) continue;
    for (const specifier of statement['specifiers'] as readonly unknown[]) {
      const local = isRecord(specifier) ? specifier['local'] : undefined;
      if (isRecord(local) && typeof local['name'] === 'string') found.add(local['name']);
    }
  }
  return found;
}

/** The base class expression of a class, looking through an instantiation wrapper. */
function baseOf(declaration: NodeRecord): NodeRecord | undefined {
  const base = declaration['superClass'];
  if (!isRecord(base)) return undefined;
  const inner = base['expression'];
  return base['type'] === 'TSInstantiationExpression' && isRecord(inner) ? inner : base;
}

/** Names of same-file classes that extend `Tagged(...)` from core, directly or through another such class. */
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
      if (base === undefined) continue;
      const callee = base['type'] === 'CallExpression' ? base['callee'] : undefined;
      const viaCore =
        isRecord(callee) &&
        callee['type'] === 'Identifier' &&
        names.get(String(callee['name'])) === 'Tagged';
      const viaClass = base['type'] === 'Identifier' && tagged.has(String(base['name']));
      if (viaCore || viaClass) {
        tagged.add(name);
        grew = true;
      }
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

/** Mutable `[start, end]` of a node, the shape fixers take. */
function span(node: NodeRecord): Range {
  const [start, end] = rangeOf(node);
  return [start, end];
}

/** Range of the `()` of a function without parameters. */
function emptyParens(fn: NodeRecord, sourceText: string): Range | undefined {
  const [start] = rangeOf(fn);
  const body = fn['body'];
  if (!isRecord(body)) return undefined;
  const [bodyStart] = rangeOf(body);
  const match = /\(\s*\)/.exec(sourceText.slice(start, bodyStart));
  return match === null ? undefined : [start + match.index, start + match.index + match[0].length];
}

/** Reports a thrown Tagged failure inside an op body; the suggestion returns it with `fail`. */
export const noThrowFailureRule: YagniRule = defineYagniRule({
  name: 'no-throw-failure',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { taggedModules: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a Tagged failure that is thrown instead of returned with fail.' },
    messages: messagesOf('no-throw-failure'),
  },
  defaultOptions: [{ taggedModules: DEFAULT_TAGGED_MODULES }],
  createOnce: (context) => {
    let modules: ReadonlySet<string> = new Set(DEFAULT_TAGGED_MODULES);
    let names: CoreNames = new Map();
    let tagged: ReadonlySet<string> = new Set();
    let importedFromModules: ReadonlySet<string> = new Set();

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
        return { text: 'fail', edits: [fixer.replaceTextRange(parens, '({ fail })')] };
      }
      const existing = accessOfParam(first, 'fail');
      if (existing !== undefined) return { text: existing.text, edits: [] };
      if (!isRecord(first) || first['type'] !== 'ObjectPattern') return undefined;
      const properties = Array.isArray(first['properties'])
        ? (first['properties'] as readonly NodeRecord[])
        : [];
      const last = properties[properties.length - 1];
      if (last === undefined) {
        return { text: 'fail', edits: [fixer.replaceTextRange(span(first), '{ fail }')] };
      }
      if (last['type'] === 'RestElement') {
        return { text: 'fail', edits: [fixer.insertTextBeforeRange(span(last), 'fail, ')] };
      }
      return { text: 'fail', edits: [fixer.insertTextAfterRange(span(last), ', fail')] };
    };

    const check = (node: Node): void => {
      const statement = asRecord(node);
      const argument = statement['argument'];
      if (!isRecord(argument) || argument['type'] !== 'NewExpression') return;
      const callee = argument['callee'];
      if (!isRecord(callee) || callee['type'] !== 'Identifier') return;
      const name = String(callee['name']);
      if (!tagged.has(name) && !importedFromModules.has(name)) return;
      const fn = nearestFunction(statement);
      if (fn === undefined || !isOpBody(fn, names)) return;
      const range = span(statement);
      const argumentText = context.sourceCode.getText(asNode(argument));
      const semicolon = context.sourceCode.getText(node).endsWith(';') ? ';' : '';
      context.report({
        node,
        messageId: 'throwFailure',
        data: { name },
        suggest: [
          {
            messageId: 'returnFail',
            fix: (fixer: Fixer) => {
              const access = failAccess(fixer, fn);
              if (access === undefined) return [];
              return [
                ...access.edits,
                fixer.replaceTextRange(range, `return ${access.text}(${argumentText})${semicolon}`),
              ];
            },
          },
        ],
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
        tagged = taggedClasses(classDeclarations(program), names);
        importedFromModules = importedFrom(program, modules);
      },
      ThrowStatement: check,
    };
  },
});
