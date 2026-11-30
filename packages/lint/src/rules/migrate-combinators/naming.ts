import { isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** Suffix that keeps a derived op name from shadowing an identifier the body already uses. */
export const OP_NAME_SUFFIX = 'Op';

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const OP_HEAD = /\(\)\(async (\(\)|\(\{[^)]*\}\)) => /;
const MEANING_BOUND = /\bthis\b|\barguments\b/;

function identifierName(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

/** Name of the binding, property or function an op call is defined in (SP-15), when it has one. */
export function bindingNameOf(call: NodeRecord): string | undefined {
  const parent = parentOf(call);
  if (parent === undefined) return undefined;
  if (parent['type'] === 'VariableDeclarator' && parent['init'] === call) {
    return identifierName(parent['id']);
  }
  if (parent['type'] === 'Property' && parent['value'] === call && parent['computed'] !== true) {
    return identifierName(parent['key']);
  }
  if (parent['type'] === 'ArrowFunctionExpression' && parent['body'] === call) {
    const holder = parentOf(parent);
    if (holder?.['type'] === 'VariableDeclarator' && holder['init'] === parent) {
      return identifierName(holder['id']);
    }
  }
  return undefined;
}

/** Identifier built from the file name and the line, for an op that has no binding (SP-15 fallback `<file>:<line>`). */
export function siteNameOf(filename: string, line: number): string {
  const base = filename.split(/[\\/]/).pop() ?? 'file';
  const stem = base.replace(/\.[^.]*$/, '').replace(/[^\w$]/g, '_');
  const safe = IDENTIFIER.test(stem) ? stem : `_${stem}`;
  return `${safe}_L${String(line)}`;
}

/** SP-15 name of the op written in place of `call`: its binding, else the file and line of the call. */
export function opNameAt(call: NodeRecord, filename: string, sourceText: string): string {
  return (
    bindingNameOf(call) ??
    siteNameOf(filename, sourceText.slice(0, rangeOf(call)[0]).split('\n').length)
  );
}

/**
 * Rewrites the text of a migrated op, `op<...>()(async (ctx) => body)`, so its body is the named function
 * `async function name(ctx) { ... }`. A body that uses `this` or `arguments` keeps its arrow (a function
 * expression would rebind them), and a name the body already mentions gets `OP_NAME_SUFFIX`.
 */
export function withOpName(text: string, name: string): string {
  const head = OP_HEAD.exec(text);
  if (head === null || !IDENTIFIER.test(name)) return text;
  const context = head[1] ?? '()';
  const bodyStart = head.index + head[0].length;
  const body = text.slice(bodyStart, text.endsWith(')') ? -1 : undefined);
  if (MEANING_BOUND.test(body)) return text;
  let chosen = name;
  while (new RegExp(`(?<![\\w$.])${chosen.replace(/\$/g, '\\$')}(?![\\w$])`).test(body)) {
    chosen = `${chosen}${OP_NAME_SUFFIX}`;
  }
  const block = body.trimStart().startsWith('{') ? body : `{ return ${body}; }`;
  return `${text.slice(0, head.index)}()(async function ${chosen}${context} ${block})`;
}
