import { parser } from 'typescript-eslint';

/** One `idempotent(` call found in a source text. */
export interface IdempotentCall {
  /** 1-based line of the call. */
  readonly line: number;
  /** Name of the enclosing op, else the enclosing binding, else `-`. */
  readonly op: string;
}

/** Name shown when no op or binding encloses the call. */
const NO_NAME = '-';

type Node = Readonly<Record<string, unknown>>;

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null;
}

function isNamed(node: unknown, name: string): boolean {
  return isNode(node) && node['type'] === 'Identifier' && node['name'] === name;
}

/** The name an `op('name')(...)` call names, when this node is that outer call. */
function opNameOf(node: Node): string | undefined {
  const head = node['callee'];
  if (node['type'] !== 'CallExpression' || !isNode(head)) return undefined;
  if (head['type'] !== 'CallExpression' || !isNamed(head['callee'], 'op')) return undefined;
  const [first] = Array.isArray(head['arguments']) ? (head['arguments'] as unknown[]) : [];
  return isNode(first) && first['type'] === 'Literal' && typeof first['value'] === 'string'
    ? first['value']
    : undefined;
}

/** The identifier a binding node names (a variable declarator or a function declaration). */
function bindingNameOf(node: Node): string | undefined {
  const named =
    node['type'] === 'VariableDeclarator' || node['type'] === 'FunctionDeclaration'
      ? (node['id'] ?? node['key'])
      : undefined;
  return isNode(named) && named['type'] === 'Identifier' ? String(named['name']) : undefined;
}

function collect(node: unknown, ancestors: readonly Node[], found: IdempotentCall[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collect(item, ancestors, found);
    return;
  }
  if (!isNode(node) || typeof node['type'] !== 'string') return;
  if (node['type'] === 'CallExpression' && isNamed(node['callee'], 'idempotent')) {
    const loc = node['loc'] as { readonly start: { readonly line: number } };
    let name: string | undefined;
    for (const parent of [...ancestors].reverse()) {
      name = opNameOf(parent);
      if (name !== undefined) break;
    }
    for (const parent of [...ancestors].reverse()) {
      if (name !== undefined) break;
      name = bindingNameOf(parent);
    }
    found.push({ line: loc.start.line, op: name ?? NO_NAME });
  }
  const next = [...ancestors, node];
  for (const [key, child] of Object.entries(node)) {
    if (key === 'parent' || key === 'loc' || key === 'range') continue;
    collect(child, next, found);
  }
}

/** Lists the `idempotent(...)` calls of a source text in source order; an unparsable text has none. */
export function idempotentCalls(text: string): readonly IdempotentCall[] {
  let program: unknown;
  try {
    program = parser.parseForESLint(text).ast;
  } catch {
    return [];
  }
  const found: IdempotentCall[] = [];
  collect(program, [], found);
  return found.sort((a, b) => a.line - b.line);
}

/** A two-argument `retry(...)` or `<name>.retry(...)` call of a source text. */
export interface RetryCall {
  /** Source text of the whole call. */
  readonly text: string;
  /** True when the first argument is an `idempotent(...)` call. */
  readonly marked: boolean;
}

function isRetryCallee(callee: unknown): boolean {
  if (isNamed(callee, 'retry')) return true;
  return (
    isNode(callee) &&
    callee['type'] === 'MemberExpression' &&
    callee['computed'] === false &&
    isNamed(callee['property'], 'retry')
  );
}

function collectRetries(node: unknown, text: string, found: RetryCall[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectRetries(item, text, found);
    return;
  }
  if (!isNode(node) || typeof node['type'] !== 'string') return;
  if (node['type'] === 'CallExpression' && isRetryCallee(node['callee'])) {
    const args = Array.isArray(node['arguments']) ? (node['arguments'] as unknown[]) : [];
    const range = node['range'] as readonly [number, number];
    const [first] = args;
    if (args.length === 2) {
      found.push({
        text: text.slice(range[0], range[1]),
        marked:
          isNode(first) &&
          first['type'] === 'CallExpression' &&
          isNamed(first['callee'], 'idempotent'),
      });
    }
  }
  for (const [key, child] of Object.entries(node)) {
    if (key === 'parent' || key === 'loc' || key === 'range') continue;
    collectRetries(child, text, found);
  }
}

/** Lists the two-argument retry calls of a source text in source order (an outer call before the ones inside it); an unparsable text has none. */
export function retryCalls(text: string): readonly RetryCall[] {
  let program: unknown;
  try {
    program = parser.parseForESLint(text).ast;
  } catch {
    return [];
  }
  const found: RetryCall[] = [];
  collectRetries(program, text, found);
  return found;
}
