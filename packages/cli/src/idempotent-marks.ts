import { settleSync } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { parser } from 'typescript-eslint';
import { isArray, isRecordOrArray } from '@better-effect/kernel/guards';

export interface IdempotentCall {
  readonly line: number;
  readonly op: string;
}

const NO_NAME = '-';

type Node = Readonly<Record<string, unknown>>;

function argumentsOf(node: Node): readonly unknown[] {
  const list = node['arguments'];
  return isArray(list) ? list : [];
}

function isLocation(value: unknown): value is { readonly start: { readonly line: number } } {
  if (!isRecordOrArray(value)) return false;
  const start = value['start'];
  return isRecordOrArray(start) && typeof start['line'] === 'number';
}

function isRange(value: unknown): value is readonly [number, number] {
  return isArray(value) && typeof value[0] === 'number' && typeof value[1] === 'number';
}

function isNamed(node: unknown, name: string): boolean {
  return isRecordOrArray(node) && node['type'] === 'Identifier' && node['name'] === name;
}

function opNameOf(node: Node): string | undefined {
  const head = node['callee'];
  if (node['type'] !== 'CallExpression' || !isRecordOrArray(head)) return undefined;
  if (head['type'] !== 'CallExpression' || !isNamed(head['callee'], 'op')) return undefined;
  const [first] = argumentsOf(head);
  return isRecordOrArray(first) && first['type'] === 'Literal' && typeof first['value'] === 'string'
    ? first['value']
    : undefined;
}

function bindingNameOf(node: Node): string | undefined {
  const named =
    node['type'] === 'VariableDeclarator' || node['type'] === 'FunctionDeclaration'
      ? (node['id'] ?? node['key'])
      : undefined;
  return isRecordOrArray(named) && named['type'] === 'Identifier'
    ? String(named['name'])
    : undefined;
}

const SKIPPED_KEYS: ReadonlySet<string> = new Set(['parent', 'loc', 'range']);

function childrenOf(node: Node): readonly unknown[] {
  return Object.entries(node)
    .filter(([key]) => !SKIPPED_KEYS.has(key))
    .map(([, child]) => child);
}

function isIdempotentCall(node: Node): boolean {
  return node['type'] === 'CallExpression' && isNamed(node['callee'], 'idempotent');
}

function enclosingName(ancestors: readonly Node[]): string {
  const nearestFirst = ancestors.toReversed();
  for (const parent of nearestFirst) {
    const name = opNameOf(parent);
    if (name !== undefined) return name;
  }
  for (const parent of nearestFirst) {
    const name = bindingNameOf(parent);
    if (name !== undefined) return name;
  }
  return NO_NAME;
}

function programOf(text: string): unknown {
  const parsed = settleSync((): unknown => parser.parseForESLint(text).ast);
  return parsed.kind === 'ok' ? parsed.value : undefined;
}

function collect(node: unknown, ancestors: readonly Node[], found: IdempotentCall[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collect(item, ancestors, found);
    return;
  }
  if (!isRecordOrArray(node) || typeof node['type'] !== 'string') return;
  const loc = node['loc'];
  if (isIdempotentCall(node) && isLocation(loc)) {
    found.push({ line: loc.start.line, op: enclosingName(ancestors) });
  }
  const next = [...ancestors, node];
  for (const child of childrenOf(node)) collect(child, next, found);
}

export function idempotentCalls(text: string): readonly IdempotentCall[] {
  const found: IdempotentCall[] = [];
  collect(programOf(text), [], found);
  return found.toSorted((a, b) => a.line - b.line);
}

export interface RetryCall {
  readonly text: string;
  readonly marked: boolean;
}

function isRetryCallee(callee: unknown): boolean {
  if (isNamed(callee, 'retry')) return true;
  return (
    isRecordOrArray(callee) &&
    callee['type'] === 'MemberExpression' &&
    callee['computed'] === false &&
    isNamed(callee['property'], 'retry')
  );
}

function retryCallOf(node: Node, text: string): RetryCall | undefined {
  if (node['type'] !== 'CallExpression' || !isRetryCallee(node['callee'])) return undefined;
  const args = argumentsOf(node);
  const range = node['range'];
  if (args.length !== 2 || !isRange(range)) return undefined;
  const [first] = args;
  return {
    text: text.slice(range[0], range[1]),
    marked: isRecordOrArray(first) && isIdempotentCall(first),
  };
}

function collectRetries(node: unknown, text: string, found: RetryCall[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectRetries(item, text, found);
    return;
  }
  if (!isRecordOrArray(node) || typeof node['type'] !== 'string') return;
  const call = retryCallOf(node, text);
  if (call !== undefined) found.push(call);
  for (const child of childrenOf(node)) collectRetries(child, text, found);
}

export function retryCalls(text: string): readonly RetryCall[] {
  const found: RetryCall[] = [];
  collectRetries(programOf(text), text, found);
  return found;
}

export interface AddedCall extends IdempotentCall {
  readonly oldRetry: string;
}

export const addedIdempotentCalls: (before: string, after: string) => readonly AddedCall[] =
  notImplemented;
