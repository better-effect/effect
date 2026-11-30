import { isRecord, parentOf, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';

/** Suffix that keeps a derived op name from shadowing an identifier the body already uses. */
export const OP_NAME_SUFFIX = 'Op';

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const OP_HEAD = '()(async ';

function identifierName(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

/** The call that wraps the whole of `call` in `.pipe(...)` or in a `withSpan(call, ...)` call, when it is one. */
function pipeWrapperOf(call: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(call);
  if (parent === undefined) return undefined;
  if (
    parent['type'] === 'MemberExpression' &&
    parent['object'] === call &&
    identifierName(parent['property']) === 'pipe'
  ) {
    const outer = parentOf(parent);
    return outer?.['type'] === 'CallExpression' && outer['callee'] === parent ? outer : undefined;
  }
  if (
    parent['type'] !== 'CallExpression' ||
    (parent['arguments'] as readonly unknown[])[0] !== call
  )
    return undefined;
  const callee = parent['callee'];
  const property =
    isRecord(callee) && callee['type'] === 'MemberExpression' ? callee['property'] : callee;
  return identifierName(property) === 'withSpan' ? parent : undefined;
}

/** Name of the binding, property or function an op call is defined in (SP-15), when it has one. */
export function bindingNameOf(start: NodeRecord): string | undefined {
  let call = start;
  for (let wrapper = pipeWrapperOf(call); wrapper !== undefined; wrapper = pipeWrapperOf(call)) {
    call = wrapper;
  }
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
  const safe = stem === '' ? 'file' : IDENTIFIER.test(stem) ? stem : `_${stem}`;
  return `${safe}_L${String(line)}`;
}

/** Span name of a `withSpan('name')` wrapped around the whole of `call`, either `x.pipe(Effect.withSpan('name'))` or `Effect.withSpan(x, 'name')`. */
export function spanWrapperNameOf(call: NodeRecord): string | undefined {
  const literal = (node: unknown): string | undefined =>
    isRecord(node) &&
    node['type'] === 'Literal' &&
    typeof node['value'] === 'string' &&
    node['value'] !== ''
      ? node['value']
      : undefined;
  const spanArguments = (node: unknown): readonly unknown[] | undefined => {
    if (!isRecord(node) || node['type'] !== 'CallExpression') return undefined;
    const callee = node['callee'];
    const property =
      isRecord(callee) && callee['type'] === 'MemberExpression' ? callee['property'] : callee;
    return identifierName(property) === 'withSpan'
      ? (node['arguments'] as readonly unknown[])
      : undefined;
  };
  const wrapper = pipeWrapperOf(call);
  if (wrapper === undefined) return undefined;
  const direct = spanArguments(wrapper);
  if (direct !== undefined) return literal(direct[1]);
  const first: unknown = (wrapper['arguments'] as readonly unknown[])[0];
  const wrapped = spanArguments(first);
  return wrapped === undefined ? undefined : literal(wrapped[0]);
}

/** The name argument of an op, as source text: a single-quoted string literal. */
export function quoteOpName(name: string): string {
  const escaped = name
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r');
  return `'${escaped}'`;
}

/**
 * SP-15 name of the op written in place of `call`: a `withSpan('name')` around the whole of it, else its binding
 * (const, arrow const or property key), else `<fileStem>_L<line>`.
 */
export function opNameAt(call: NodeRecord, filename: string, sourceText: string): string {
  return (
    spanWrapperNameOf(call) ??
    bindingNameOf(call) ??
    siteNameOf(filename, sourceText.slice(0, rangeOf(call)[0]).split('\n').length)
  );
}

/**
 * Writes the name into the text of a migrated op: `op<...>()(async (ctx) => body)` becomes
 * `op<...>('name')(async (ctx) => body)`, the final SP-15 form; the body is untouched (a body that uses `this` keeps
 * its arrow). A derived name that is an identifier the body already mentions gets `OP_NAME_SUFFIX`; a `verbatim`
 * name (the string of a traced helper) is used as written.
 */
export function withOpName(text: string, name: string, verbatim = false): string {
  const at = text.indexOf(OP_HEAD);
  if (at < 0 || name === '') return text;
  const rest = text.slice(at + OP_HEAD.length);
  let chosen = name;
  if (!verbatim && IDENTIFIER.test(name)) {
    while (new RegExp(`(?<![\\w$.])${chosen.replace(/\$/g, '\\$')}(?![\\w$])`).test(rest)) {
      chosen = `${chosen}${OP_NAME_SUFFIX}`;
    }
  }
  return `${text.slice(0, at)}(${quoteOpName(chosen)})(async ${rest}`;
}
