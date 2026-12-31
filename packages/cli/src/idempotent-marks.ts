import { settleSync } from '@better-effect/core';
import { parser } from 'typescript-eslint';
import { isArray, isRecordOrArray } from '@better-effect/kernel/guards';

export interface IdempotentCall {
  readonly line: number;
  readonly op: string;
}

const NO_NAME = '-';

export type Node = Readonly<Record<string, unknown>>;

export function argumentsOf(node: Node): readonly unknown[] {
  const list = node['arguments'];
  return isArray(list) ? list : [];
}

export function isLocation(value: unknown): value is { readonly start: { readonly line: number } } {
  if (!isRecordOrArray(value)) return false;
  const start = value['start'];
  return isRecordOrArray(start) && typeof start['line'] === 'number';
}

export function identifierName(node: unknown): string | undefined {
  if (!isRecordOrArray(node) || node['type'] !== 'Identifier') return undefined;
  const name = node['name'];
  return typeof name === 'string' ? name : undefined;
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

export function childrenOf(node: Node): readonly unknown[] {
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

export function programOf(text: string): unknown {
  const parsed = settleSync((): unknown => parser.parseForESLint(text).ast);
  return parsed.kind === 'ok' ? parsed.value : undefined;
}

const MARK = 'idempotent';

interface NodeCall extends IdempotentCall {
  readonly node: Node;
}

function collect(node: unknown, ancestors: readonly Node[], found: NodeCall[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collect(item, ancestors, found);
    return;
  }
  if (!isRecordOrArray(node) || typeof node['type'] !== 'string') return;
  const loc = node['loc'];
  if (isIdempotentCall(node) && isLocation(loc)) {
    found.push({ node, line: loc.start.line, op: enclosingName(ancestors) });
  }
  const next = [...ancestors, node];
  for (const child of childrenOf(node)) collect(child, next, found);
}

function nodeCalls(program: unknown): readonly NodeCall[] {
  const found: NodeCall[] = [];
  collect(program, [], found);
  return found.toSorted((a, b) => a.line - b.line);
}

export function idempotentCalls(text: string): readonly IdempotentCall[] {
  if (!text.includes(MARK)) return [];
  return nodeCalls(programOf(text)).map(({ line, op }) => ({ line, op }));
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

interface FoundRetry extends RetryCall {
  readonly first: unknown;
}

function retryCallOf(node: Node, text: string): FoundRetry | undefined {
  if (node['type'] !== 'CallExpression' || !isRetryCallee(node['callee'])) return undefined;
  const args = argumentsOf(node);
  const range = node['range'];
  if (args.length !== 2 || !isRange(range)) return undefined;
  const [first] = args;
  return {
    first,
    text: text.slice(range[0], range[1]),
    marked: isRecordOrArray(first) && isIdempotentCall(first),
  };
}

function collectRetries(node: unknown, text: string, found: FoundRetry[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectRetries(item, text, found);
    return;
  }
  if (!isRecordOrArray(node) || typeof node['type'] !== 'string') return;
  const call = retryCallOf(node, text);
  if (call !== undefined) found.push(call);
  for (const child of childrenOf(node)) collectRetries(child, text, found);
}

function foundRetries(program: unknown, text: string): readonly FoundRetry[] {
  const found: FoundRetry[] = [];
  collectRetries(program, text, found);
  return found;
}

export function retryCalls(text: string): readonly RetryCall[] {
  return foundRetries(programOf(text), text).map((retry) => ({
    text: retry.text,
    marked: retry.marked,
  }));
}

export interface AddedCall extends IdempotentCall {
  readonly oldRetry: string;
}

interface CodedCall extends NodeCall {
  readonly code: string;
}

interface Scan {
  readonly calls: readonly CodedCall[];
  readonly retries: readonly FoundRetry[];
}

function codeOf(node: Node, text: string): string {
  const range = node['range'];
  return isRange(range) ? text.slice(range[0], range[1]).replaceAll(/\s+/gu, '') : '';
}

function scanOf(text: string): Scan {
  const program = programOf(text);
  return {
    calls: nodeCalls(program).map((call) => ({ ...call, code: codeOf(call.node, text) })),
    retries: foundRetries(program, text),
  };
}

function linesUp(olds: readonly FoundRetry[], news: readonly FoundRetry[]): boolean {
  return (
    olds.length === news.length &&
    olds.every((old, index) => !old.marked || news[index]?.marked === true)
  );
}

interface Pairing {
  readonly olds: readonly CodedCall[];
  readonly calls: readonly CodedCall[];
  readonly unsure: readonly CodedCall[];
}

type Groups = ReadonlyMap<string, readonly CodedCall[]>;

function sizeIn(groups: Groups, key: string): number {
  return groups.get(key)?.length ?? 0;
}

function pairBy(pairing: Pairing, keyOf: (call: CodedCall) => string): Pairing {
  const olds = Map.groupBy(pairing.olds, keyOf);
  const calls = Map.groupBy(pairing.calls, keyOf);
  const isUnsure = (key: string, size: number): boolean =>
    sizeIn(olds, key) > 0 && sizeIn(olds, key) < size;
  return {
    olds: [...olds].flatMap(([key, group]) => group.slice(sizeIn(calls, key))),
    calls: [...calls].flatMap(([key, group]) => (sizeIn(olds, key) === 0 ? group : [])),
    unsure: [
      ...pairing.unsure,
      ...[...calls].flatMap(([key, group]) => (isUnsure(key, group.length) ? group : [])),
    ],
  };
}

function writtenByText(
  olds: readonly CodedCall[],
  calls: readonly CodedCall[],
): ReadonlySet<CodedCall> {
  const byCode = pairBy({ olds, calls, unsure: [] }, (call) => call.code);
  const byOp = pairBy(byCode, (call) => call.op);
  return new Set([...byOp.calls, ...byOp.unsure]);
}

export function addedIdempotentCalls(before: string, after: string): readonly AddedCall[] {
  if (!after.includes(MARK)) return [];
  const old = scanOf(before);
  const now = scanOf(after);
  const aligned = linesUp(old.retries, now.retries);
  const oldRetryOf = (call: CodedCall): FoundRetry | undefined =>
    aligned ? old.retries[now.retries.findIndex((retry) => retry.first === call.node)] : undefined;
  const inOldRetry = (call: CodedCall): boolean =>
    aligned && old.retries.some((retry) => retry.first === call.node);
  const written = writtenByText(
    old.calls.filter((call) => !inOldRetry(call)),
    now.calls.filter((call) => oldRetryOf(call) === undefined),
  );
  return now.calls.flatMap((call) => {
    const oldRetry = oldRetryOf(call);
    const isWritten = oldRetry === undefined ? written.has(call) : !oldRetry.marked;
    return isWritten ? [{ line: call.line, op: call.op, oldRetry: oldRetry?.text ?? '' }] : [];
  });
}
