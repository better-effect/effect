import type { SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { withOpName } from '../../kit/op-naming.ts';

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function entityPath(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  const name = nameOf(node);
  if (name !== undefined) return name;
  if (node['type'] !== 'MemberExpression' || node['computed'] === true) return undefined;
  const object = entityPath(node['object']);
  const property = nameOf(node['property']);
  return object === undefined || property === undefined ? undefined : `${object}.${property}`;
}

/** Core combinators whose result keeps the errors and deps of their first (op) argument. */
const SPEC_PRESERVING: ReadonlySet<string> = new Set(['map', 'tap', 'shield']);

/** Generic core combinators that change the errors or deps: `ReturnType<typeof f>` of one loses its type arguments. */
const SPEC_CHANGING: ReadonlySet<string> = new Set(['mapError', 'orElse']);

/** Source text of a node. */
export type TextOf = (node: NodeRecord) => string;

/**
 * Type query of an already migrated `op<Spec>('name')(async ...)` call: `ReturnType<ReturnType<typeof op<Spec>>>`
 * carries the spec's errors and deps (its value type is not read), so the call can feed `ErrorOf` and `Deps`.
 * Undefined for any other call, or without a plain `op` callee.
 */
function migratedOpQuery(call: NodeRecord, text: TextOf): string | undefined {
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'CallExpression') return undefined;
  if (nameOf(callee['callee']) !== 'op') return undefined;
  const typeArgs = callee['typeArguments'] ?? callee['typeParameters'];
  const params = isRecord(typeArgs) ? typeArgs['params'] : undefined;
  const spec = Array.isArray(params) && isRecord(params[0]) ? text(params[0]) : '{}';
  return `ReturnType<ReturnType<typeof op<${spec}>>>`;
}

/**
 * `typeof f` for a path, `ReturnType<typeof f>` for a call of a path; undefined for anything else.
 * `ReturnType<typeof map>` of a GENERIC function drops its type arguments (`Op<unknown, unknown, {}>`), so a call of a
 * spec-preserving combinator (`map(inner, f)`) reads the query of its op argument (`inner`), and a call of one that
 * changes the spec (`mapError`, `orElse`) has no query at all: the caller falls back instead of writing a wrong spec.
 */
export function queryOf(node: NodeRecord, text?: TextOf): string | undefined {
  if (node['type'] === 'CallExpression') {
    const migrated = text === undefined ? undefined : migratedOpQuery(node, text);
    if (migrated !== undefined) return migrated;
    const path = entityPath(node['callee']);
    if (path === undefined) return undefined;
    if (SPEC_CHANGING.has(path)) return undefined;
    if (SPEC_PRESERVING.has(path)) {
      const [operand] = node['arguments'] as readonly NodeRecord[];
      return operand === undefined || operand['type'] === 'SpreadElement'
        ? undefined
        : queryOf(operand, text);
    }
    return `ReturnType<typeof ${path}>`;
  }
  const path = entityPath(node);
  return path === undefined ? undefined : `typeof ${path}`;
}

/** Class name of a `new X(...)` expression. */
export function newClassOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'NewExpression'
    ? entityPath(node['callee'])
    : undefined;
}

function negativeNumberType(node: NodeRecord): string | undefined {
  const arg = node['argument'];
  return node['operator'] === '-' && isRecord(arg) && typeof arg['value'] === 'number'
    ? 'number'
    : undefined;
}

function primitiveLiteralType(node: NodeRecord): string | undefined {
  const kind = typeof node['value'];
  return kind === 'string' || kind === 'number' || kind === 'boolean' ? kind : undefined;
}

/** Failure type text for an `Effect.fail` argument: class, widened primitive or `typeof id`; undefined otherwise. */
export function failureTypeOf(node: unknown): string | undefined {
  const klass = newClassOf(node);
  if (klass !== undefined) return klass;
  if (!isRecord(node)) return undefined;
  switch (node['type']) {
    case 'Identifier':
      return `typeof ${String(node['name'])}`;
    case 'TemplateLiteral':
      return 'string';
    case 'UnaryExpression':
      return negativeNumberType(node);
    case 'Literal':
      return primitiveLiteralType(node);
    default:
      return undefined;
  }
}

/**
 * Renders `op<{ errors; deps }>('name')(async ({ ... }) => { body })` with the given context members. The
 * caller passes the SP-15 name of the op (`opNameAt`); without one the body stays an anonymous arrow.
 */
export function opBlock(
  errors: readonly string[],
  deps: readonly string[],
  context: readonly string[],
  body: readonly string[],
  name?: string,
): string {
  const members: string[] = [];
  const errorList = [...new Set(errors)];
  const depList = [...new Set(deps)];
  if (errorList.length > 0) members.push(`errors: ${errorList.join(' | ')}`);
  if (depList.length > 0) members.push(`deps: ${depList.join(' & ')}`);
  const spec = members.length === 0 ? '' : `<{ ${members.join('; ')} }>`;
  const ctx = context.length === 0 ? '()' : `({ ${context.join(', ')} })`;
  const text = `op${spec}()(async ${ctx} => {\n${body.map((line) => `  ${line}`).join('\n')}\n})`;
  return name === undefined ? text : withOpName(text, name);
}

/** True when `node` is an identifier named `param` that reads the parameter (not a property name or object key). */
function isRenamedReference(node: NodeRecord, param: string): boolean {
  if (nameOf(node) !== param) return false;
  const parent = parentOf(node);
  const isMember =
    parent?.['type'] === 'MemberExpression' &&
    parent['property'] === node &&
    parent['computed'] !== true;
  const isKey =
    parent?.['type'] === 'Property' &&
    parent['key'] === node &&
    parent['computed'] !== true &&
    parent['shorthand'] !== true;
  return !isMember && !isKey;
}

/** Source text of `body` with every reference to parameter `param` renamed to `to`. */
export function renamed(
  sourceCode: SourceCode,
  body: NodeRecord,
  param: string,
  to: string,
): string {
  const [start, end] = rangeOf(body);
  const hits: (readonly [number, number])[] = [];
  const walk = (node: NodeRecord): void => {
    if (isRenamedReference(node, param)) hits.push(rangeOf(node));
    for (const child of childNodes(node)) walk(child);
  };
  walk(body);
  let out = '';
  let position = start;
  for (const [from, upTo] of hits.sort((a, b) => a[0] - b[0])) {
    out += sourceCode.text.slice(position, from) + to;
    position = upTo;
  }
  return out + sourceCode.text.slice(position, end);
}

/** Text of a node. */
export function textOf(sourceCode: SourceCode, node: NodeRecord): string {
  return sourceCode.getText(asNode(node));
}
