import type { Context, Node } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, asRecord, identifierName, isRecord, stringTextOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { BE_PACKAGES, importedNames, importedNamespaces } from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isImportedCallee } from '../kit/imports.ts';
import { numericValue } from '../kit/options.ts';
import { isTestFile } from '../kit/test-file.ts';

/** Numbers that may stay inline in an options object or as a deadline (CC-15). */
export const INLINE_ALLOWED_VALUES: ReadonlySet<number> = new Set([0, 1]);

/** Packages whose imported functions are ours: the kit list plus the two workspace packages it lacks. */
export const OWN_PACKAGES: readonly string[] = Object.freeze([...BE_PACKAGES, 'cli', 'lint']);

const TYPE_ONLY_WRAPPERS: ReadonlySet<string> = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
  'TSNonNullExpression',
  'TSInstantiationExpression',
  'ParenthesizedExpression',
]);

const SIGNS: ReadonlyMap<string, (value: number) => number> = new Map([
  ['-', (value: number): number => -value],
  ['+', (value: number): number => value],
]);

const ARITHMETIC: ReadonlyMap<string, (left: number, right: number) => number> = new Map([
  ['+', (left: number, right: number): number => left + right],
  ['-', (left: number, right: number): number => left - right],
  ['*', (left: number, right: number): number => left * right],
  ['/', (left: number, right: number): number => left / right],
  ['%', (left: number, right: number): number => left % right],
  ['**', (left: number, right: number): number => left ** right],
]);

interface OwnCallee {
  readonly target: BeName;
  readonly root: NodeRecord;
}

function withoutTypeSyntax(node: unknown): NodeRecord | undefined {
  let current = isRecord(node) ? node : undefined;
  while (current !== undefined && TYPE_ONLY_WRAPPERS.has(String(current['type']))) {
    const inner = current['expression'];
    current = isRecord(inner) ? inner : undefined;
  }
  return current;
}

function literalNumber(node: unknown): number | undefined {
  const inner = withoutTypeSyntax(node);
  if (inner === undefined) return undefined;
  if (inner['type'] === 'UnaryExpression') {
    const value = literalNumber(inner['argument']);
    return value === undefined ? undefined : SIGNS.get(String(inner['operator']))?.(value);
  }
  if (inner['type'] !== 'BinaryExpression') return numericValue(inner);
  const left = literalNumber(inner['left']);
  const right = literalNumber(inner['right']);
  if (left === undefined || right === undefined) return undefined;
  return ARITHMETIC.get(String(inner['operator']))?.(left, right);
}

function isMagic(node: unknown): node is NodeRecord {
  const value = literalNumber(node);
  return value !== undefined && Number.isFinite(value) && !INLINE_ALLOWED_VALUES.has(value);
}

function namespaceMember(
  member: NodeRecord,
  namespaces: ReadonlyMap<string, string>,
): OwnCallee | undefined {
  const root = withoutTypeSyntax(member['object']);
  const namespace = identifierName(root);
  const pkg = namespace === undefined ? undefined : namespaces.get(namespace);
  const name =
    member['computed'] === true
      ? stringTextOf(withoutTypeSyntax(member['property']))
      : identifierName(member['property']);
  return root === undefined || pkg === undefined || name === undefined
    ? undefined
    : { target: { pkg, name }, root };
}

function ownCallee(
  callee: unknown,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): OwnCallee | undefined {
  const root = withoutTypeSyntax(callee);
  if (root === undefined) return undefined;
  if (root['type'] === 'MemberExpression') return namespaceMember(root, namespaces);
  const local = identifierName(root);
  const target = local === undefined ? undefined : names.get(local);
  return target === undefined ? undefined : { target, root };
}

function keySegment(context: Context, property: NodeRecord): string {
  const key = property['key'] as NodeRecord;
  const name = property['computed'] === true ? undefined : identifierName(key);
  if (name !== undefined) return name;
  if (key['type'] === 'Literal' && typeof key['value'] === 'number') return String(key['value']);
  return stringTextOf(key) ?? `[${context.sourceCode.getText(asNode(key))}]`;
}

function joinPath(prefix: string, segment: string): string {
  if (prefix === '') return segment;
  return segment.startsWith('[') ? `${prefix}${segment}` : `${prefix}.${segment}`;
}

/** Reports inline numbers passed to our functions in options objects, and as the deadline of `timeout`. */
export const noMagicOptionValuesRule: YagniRule = defineYagniRule({
  name: 'no-magic-option-values',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: {
      description: 'Name the numbers passed to our functions instead of writing them inline.',
    },
    messages: messagesOf('no-magic-option-values'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let exempt = false;
    let names: ReadonlyMap<string, BeName> = new Map();
    let namespaces: ReadonlyMap<string, string> = new Map();

    const checkObject = (object: NodeRecord, prefix: string): void => {
      for (const property of object['properties'] as readonly NodeRecord[]) {
        if (property['type'] !== 'Property') continue;
        const name = joinPath(prefix, keySegment(context, property));
        const value = property['value'];
        const inner = withoutTypeSyntax(value);
        if (inner?.['type'] === 'ObjectExpression') checkObject(inner, name);
        else if (isMagic(value)) {
          context.report({ node: asNode(value), messageId: 'magicOptionValue', data: { name } });
        }
      }
    };

    const checkDeadline = (target: BeName, deadline: unknown): void => {
      if (target.pkg !== 'core' || target.name !== 'timeout' || !isMagic(deadline)) return;
      context.report({ node: asNode(deadline), messageId: 'magicTimeout' });
    };

    return {
      before(): void {
        exempt = isTestFile(context.filename);
      },
      Program(program: Node): void {
        names = importedNames(program, OWN_PACKAGES);
        namespaces = importedNamespaces(program, OWN_PACKAGES);
      },
      CallExpression(node: Node): void {
        if (exempt) return;
        const call = asRecord(node);
        const own = ownCallee(call['callee'], names, namespaces);
        if (own === undefined || !isImportedCallee(context, own.root)) return;
        const given = call['arguments'] as readonly unknown[];
        for (const argument of given) {
          const object = withoutTypeSyntax(argument);
          if (object?.['type'] === 'ObjectExpression') checkObject(object, '');
        }
        checkDeadline(own.target, given[1]);
      },
    };
  },
});
