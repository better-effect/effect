import type { Context } from '@oxlint/plugins';
import { asNode, descendantNodes, isRecord, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { keyName } from '../../kit/failure-provenance.ts';
import { resolvesToImport, scopeOf } from '../../kit/imports.ts';
import { unwrapped } from '../../kit/local-binding.ts';
import { identifierMemberName } from '../../kit/scan.ts';
import { isModuleRoot } from '../../kit/zod-imports.ts';
import { miniSchemaKind } from '../../kit/zod-schema-calls.ts';
import type { SchemaKind } from '../../kit/zod-schema-calls.ts';

export interface MiniMethodCall {
  readonly bindings: ReadonlyMap<string, string>;
  readonly call: NodeRecord;
  readonly method: string;
  readonly kind: SchemaKind;
}

interface CallText {
  readonly receiver: string;
  readonly args: string;
}

interface Rewrite {
  readonly arity: number;
  readonly helpers: Readonly<Partial<Record<SchemaKind, readonly string[]>>>;
  readonly render: (names: readonly string[], text: CallText) => string;
}

function everyKind(...names: readonly string[]): Rewrite['helpers'] {
  return Object.freeze({ length: names, bound: names, size: names, unknown: names });
}

function wrapping(helper: string): Rewrite {
  return Object.freeze({
    arity: 0,
    helpers: everyKind(helper),
    render: ([name = '']: readonly string[], { receiver, args }: CallText) =>
      `${name}(${receiver}${args})`,
  });
}

function checking(helpers: Rewrite['helpers']): Rewrite {
  return Object.freeze({
    arity: 1,
    helpers,
    render: ([name = '']: readonly string[], { receiver, args }: CallText) =>
      `${receiver}.check(${name}(${args}))`,
  });
}

function defaulting(): Rewrite {
  return Object.freeze({
    arity: 1,
    helpers: everyKind('_default'),
    render: ([name = '']: readonly string[], { receiver, args }: CallText) =>
      `${name}(${receiver}, ${args})`,
  });
}

function transforming(): Rewrite {
  return Object.freeze({
    arity: 1,
    helpers: everyKind('pipe', 'transform'),
    render: ([pipe = '', transform = '']: readonly string[], { receiver, args }: CallText) =>
      `${pipe}(${receiver}, ${transform}(${args}))`,
  });
}

const REWRITES: ReadonlyMap<string, Rewrite> = Object.freeze(
  new Map([
    ['min', checking({ length: ['minLength'], bound: ['gte'], size: ['minSize'] })],
    ['max', checking({ length: ['maxLength'], bound: ['lte'], size: ['maxSize'] })],
    ['optional', wrapping('optional')],
    ['nullable', wrapping('nullable')],
    ['default', defaulting()],
    ['refine', checking(everyKind('refine'))],
    ['transform', transforming()],
  ]),
);

function helperAt(context: Context, site: MiniMethodCall, name: string): string | undefined {
  for (const [local, imported] of site.bindings) {
    const root = isModuleRoot(imported);
    if (!root && imported !== name) continue;
    if (resolvesToImport(scopeOf(context, site.call), local)) {
      return root ? `${local}.${name}` : local;
    }
  }
  return undefined;
}

function hasOptionalLink(call: NodeRecord): boolean {
  let current: unknown = call;
  while (isRecord(current)) {
    if (current['optional'] === true) return true;
    current = current['callee'] ?? current['object'] ?? current['expression'];
  }
  return false;
}

function hasArity(call: NodeRecord, arity: number): boolean {
  const args = nodesOf(call['arguments']);
  return args.length === arity && args.every((arg) => arg['type'] !== 'SpreadElement');
}

function plainProperty(call: NodeRecord): NodeRecord | undefined {
  const callee = call['callee'];
  if (identifierMemberName(callee) === undefined || !isRecord(callee)) return undefined;
  const property = callee['property'];
  return isRecord(property) ? property : undefined;
}

function memberDot(context: Context, property: NodeRecord): number | undefined {
  const dot = context.sourceCode.getTokenBefore(asNode(property));
  if (dot?.value !== '.') return undefined;
  const gap = context.sourceCode.text.slice(dot.range[1], rangeOf(property)[0]);
  return gap.trim() === '' ? dot.range[0] : undefined;
}

function callText(context: Context, call: NodeRecord): CallText | undefined {
  const property = plainProperty(call);
  if (property === undefined) return undefined;
  const dot = memberDot(context, property);
  if (dot === undefined) return undefined;
  const [start, end] = rangeOf(call);
  const source = context.sourceCode.text;
  const rest = source.slice(rangeOf(property)[1], end).trim();
  if (!rest.startsWith('(') || !rest.endsWith(')')) return undefined;
  return { receiver: source.slice(start, dot), args: rest.slice(1, -1) };
}

function rendered(context: Context, site: MiniMethodCall): string | undefined {
  const rewrite = REWRITES.get(site.method);
  const helpers = rewrite?.helpers[site.kind];
  if (rewrite === undefined || helpers === undefined) return undefined;
  if (hasOptionalLink(site.call) || !hasArity(site.call, rewrite.arity)) return undefined;
  const text = callText(context, site.call);
  if (text === undefined) return undefined;
  const names = helpers.flatMap((helper) => helperAt(context, site, helper) ?? []);
  return names.length === helpers.length ? rewrite.render(names, text) : undefined;
}

function siteOf(
  context: Context,
  bindings: ReadonlyMap<string, string>,
  call: NodeRecord,
): MiniMethodCall | undefined {
  if (call['type'] !== 'CallExpression') return undefined;
  const callee = unwrapped(call['callee']);
  if (callee?.['type'] !== 'MemberExpression') return undefined;
  const method = keyName(callee);
  const kind = miniSchemaKind(context, bindings, callee['object']);
  if (method === undefined || kind === undefined) return undefined;
  return { bindings, call, method, kind };
}

function hasFixableBelow(context: Context, site: MiniMethodCall): boolean {
  return descendantNodes(site.call).some((node) => {
    const inner = siteOf(context, site.bindings, node);
    return inner !== undefined && rendered(context, inner) !== undefined;
  });
}

export function miniReplacement(context: Context, site: MiniMethodCall): string | undefined {
  const text = rendered(context, site);
  return text === undefined || hasFixableBelow(context, site) ? undefined : text;
}
