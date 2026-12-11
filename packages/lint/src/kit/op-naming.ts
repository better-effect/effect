import { isRecord, nodesOf, parentOf, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { quoteString } from './text.ts';

export const OP_NAME_SUFFIX = 'Op';

const IDENTIFIER = Object.freeze(/^[A-Za-z_$][\w$]*$/);
const OP_HEAD = '()(async ';

function identifierName(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function pipeWrapperOf(call: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(call);
  if (parent === undefined) return undefined;
  if (parent['type'] === 'MemberExpression' && parent['object'] === call) {
    return pipeCallOf(parent);
  }
  return withSpanCallOf(parent, call);
}

function pipeCallOf(member: NodeRecord): NodeRecord | undefined {
  if (identifierName(member['property']) !== 'pipe') return undefined;
  const outer = parentOf(member);
  return outer?.['type'] === 'CallExpression' && outer['callee'] === member ? outer : undefined;
}

function withSpanCallOf(parent: NodeRecord, call: NodeRecord): NodeRecord | undefined {
  if (parent['type'] !== 'CallExpression') return undefined;
  if (nodesOf(parent['arguments'])[0] !== call) return undefined;
  const callee = parent['callee'];
  const property =
    isRecord(callee) && callee['type'] === 'MemberExpression' ? callee['property'] : callee;
  return identifierName(property) === 'withSpan' ? parent : undefined;
}

export function bindingNameOf(start: NodeRecord): string | undefined {
  let call = start;
  for (let wrapper = pipeWrapperOf(call); wrapper !== undefined; wrapper = pipeWrapperOf(call)) {
    call = wrapper;
  }
  const parent = parentOf(call);
  return parent === undefined ? undefined : holderNameOf(parent, call);
}

function holderNameOf(parent: NodeRecord, call: NodeRecord): string | undefined {
  if (parent['type'] === 'VariableDeclarator' && parent['init'] === call) {
    return identifierName(parent['id']);
  }
  if (parent['type'] === 'Property' && parent['value'] === call && parent['computed'] !== true) {
    return identifierName(parent['key']);
  }
  return parent['type'] === 'ArrowFunctionExpression' && parent['body'] === call
    ? arrowHolderNameOf(parent)
    : undefined;
}

function arrowHolderNameOf(arrow: NodeRecord): string | undefined {
  const holder = parentOf(arrow);
  if (holder?.['type'] !== 'VariableDeclarator' || holder['init'] !== arrow) return undefined;
  return identifierName(holder['id']);
}

export function siteNameOf(filename: string, line: number): string {
  const base = filename.split(/[\\/]/).pop() ?? 'file';
  const stem = base.replace(/\.[^.]*$/, '').replaceAll(/[^\w$]/g, '_');
  const named = IDENTIFIER.test(stem) ? stem : `_${stem}`;
  const safe = stem === '' ? 'file' : named;
  return `${safe}_L${String(line)}`;
}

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
    return identifierName(property) === 'withSpan' ? nodesOf(node['arguments']) : undefined;
  };
  const wrapper = pipeWrapperOf(call);
  if (wrapper === undefined) return undefined;
  const direct = spanArguments(wrapper);
  if (direct !== undefined) return literal(direct[1]);
  const first: unknown = nodesOf(wrapper['arguments'])[0];
  const wrapped = spanArguments(first);
  return wrapped === undefined ? undefined : literal(wrapped[0]);
}

export function quoteOpName(name: string): string {
  return quoteString(name);
}

export function opNameAt(call: NodeRecord, filename: string, sourceText: string): string {
  return (
    spanWrapperNameOf(call) ??
    bindingNameOf(call) ??
    siteNameOf(filename, sourceText.slice(0, rangeOf(call)[0]).split('\n').length)
  );
}

export function withOpName(text: string, name: string, verbatim = false): string {
  const at = text.indexOf(OP_HEAD);
  if (at < 0 || name === '') return text;
  const rest = text.slice(at + OP_HEAD.length);
  let chosen = name;
  if (!verbatim && IDENTIFIER.test(name)) {
    while (new RegExp(`(?<![\\w$.])${chosen.replaceAll('$', '\\$')}(?![\\w$])`).test(rest)) {
      chosen = `${chosen}${OP_NAME_SUFFIX}`;
    }
  }
  return `${text.slice(0, at)}(${quoteOpName(chosen)})(async ${rest}`;
}
