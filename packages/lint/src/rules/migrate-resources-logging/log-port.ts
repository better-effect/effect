import type { SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** Type of the log port dependency (D-YE-03). */
export const LOG_PORT_TYPE = 'log: (message: string) => void';

/** One text edit. */
export interface TextEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function isFunction(node: NodeRecord): boolean {
  return node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression';
}

/** `op<{ deps: { log } }>()(async ({ deps }) => { deps.log(<message>); })` for a log call outside an op body. */
export function standaloneLogOp(messageText: string): string {
  return `op<{ deps: { ${LOG_PORT_TYPE} } }>()(async ({ deps }) => { deps.log(${messageText}); })`;
}

/** Edit that appends `member` to an object type literal. */
function appendMember(sourceCode: SourceCode, literal: NodeRecord, member: string): TextEdit {
  const members = literal['members'] as readonly NodeRecord[];
  const last = members[members.length - 1];
  if (last === undefined) {
    const [start, end] = rangeOf(literal);
    return { range: [start, end], text: `{ ${member} }` };
  }
  const [, end] = rangeOf(last);
  const separator = sourceCode.text.slice(rangeOf(last)[0], end).slice(-1);
  const closed = separator === ';' || separator === ',';
  return { range: [end, end], text: closed ? ` ${member}${separator}` : `; ${member}` };
}

function typeLiteralOf(opCall: NodeRecord): NodeRecord | undefined {
  const args = opCall['typeArguments'] ?? opCall['typeParameters'];
  if (!isRecord(args) || !Array.isArray(args['params'])) return undefined;
  const first: unknown = args['params'][0];
  return isRecord(first) && first['type'] === 'TSTypeLiteral' ? first : undefined;
}

/** Edit adding the log port to the `deps` of the op spec literal, `[]` when already there, undefined when unsupported. */
function specEdits(sourceCode: SourceCode, literal: NodeRecord): readonly TextEdit[] | undefined {
  const members = literal['members'] as readonly NodeRecord[];
  const deps = members.find((member) => nameOf(member['key']) === 'deps');
  if (deps === undefined) return [appendMember(sourceCode, literal, `deps: { ${LOG_PORT_TYPE} }`)];
  const annotation = deps['typeAnnotation'];
  const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  if (!isRecord(type) || type['type'] !== 'TSTypeLiteral') return undefined;
  const entries = type['members'] as readonly NodeRecord[];
  if (entries.some((member) => nameOf(member['key']) === 'log')) return [];
  return [appendMember(sourceCode, type, LOG_PORT_TYPE)];
}

function countOutside(node: NodeRecord, name: string, skip: readonly [number, number]): number {
  let count = 0;
  const walk = (current: NodeRecord): void => {
    const [start, end] = rangeOf(current);
    if (start >= skip[0] && end <= skip[1]) return;
    if (nameOf(current) === name) {
      const parent = parentOf(current);
      const isMember =
        parent?.['type'] === 'MemberExpression' &&
        parent['property'] === current &&
        parent['computed'] !== true;
      if (!isMember) count += 1;
    }
    for (const child of childNodes(current)) walk(child);
  };
  walk(node);
  return count;
}

/** Edit of the context destructuring: drops `use` when nothing else uses it and ensures `deps`. */
function contextEdit(
  sourceCode: SourceCode,
  fn: NodeRecord,
  statementRange: readonly [number, number],
): { readonly edit: TextEdit | undefined; readonly depsName: string } | undefined {
  const params = fn['params'] as readonly NodeRecord[];
  const pattern = params[0];
  if (pattern?.['type'] !== 'ObjectPattern') return undefined;
  const properties = pattern['properties'] as readonly NodeRecord[];
  const kept: string[] = [];
  let depsName: string | undefined;
  for (const property of properties) {
    const key = nameOf(property['key']);
    const value = nameOf(property['value']);
    if (property['type'] !== 'Property' || key === undefined || value === undefined) {
      return undefined;
    }
    if (key === 'deps') depsName = value;
    if (key === 'use' && countOutside(fn['body'] as NodeRecord, value, statementRange) === 0) {
      continue;
    }
    kept.push(sourceCode.getText(asNode(property)));
  }
  if (depsName === undefined) kept.push('deps');
  const text = `{ ${kept.join(', ')} }`;
  const [start, end] = rangeOf(pattern);
  return {
    depsName: depsName ?? 'deps',
    edit: sourceCode.text.slice(start, end) === text ? undefined : { range: [start, end], text },
  };
}

/**
 * Edits turning the statement `await use(Effect.log(<message>));` of an op body into `deps.log(<message>);`,
 * adding the log port to the literal `deps` of the op spec. Undefined when the statement is not in such an op.
 */
export function logStatementEdits(
  sourceCode: SourceCode,
  statement: NodeRecord,
  messageText: string,
): readonly TextEdit[] | undefined {
  let fn = parentOf(statement);
  while (fn !== undefined && !isFunction(fn)) fn = parentOf(fn);
  const outer = fn === undefined ? undefined : parentOf(fn);
  if (fn === undefined || outer?.['type'] !== 'CallExpression') return undefined;
  const opCall = outer['callee'];
  if (
    !isRecord(opCall) ||
    opCall['type'] !== 'CallExpression' ||
    nameOf(opCall['callee']) !== 'op'
  ) {
    return undefined;
  }
  const literal = typeLiteralOf(opCall);
  const spec = literal === undefined ? undefined : specEdits(sourceCode, literal);
  if (literal === undefined || spec === undefined) return undefined;
  const statementRange = rangeOf(statement);
  const context = contextEdit(sourceCode, fn, statementRange);
  if (context === undefined) return undefined;
  return [
    ...spec,
    ...(context.edit === undefined ? [] : [context.edit]),
    { range: statementRange, text: `${context.depsName}.log(${messageText});` },
  ];
}
