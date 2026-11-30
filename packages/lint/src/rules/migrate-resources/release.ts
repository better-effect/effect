import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { valueReadText } from './rename.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Outcome of reading a release callback. */
export type ReleaseResult =
  | { readonly kind: 'ok'; readonly text: string }
  | { readonly kind: 'exit' }
  | { readonly kind: 'unsupported' };

const UNSUPPORTED: ReleaseResult = { kind: 'unsupported' };

function isPlainFunction(node: unknown): node is NodeRecord {
  return (
    isRecord(node) &&
    (node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression') &&
    node['async'] !== true &&
    node['generator'] !== true
  );
}

function effectMember(node: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression' || !isRecord(node['callee'])) {
    return undefined;
  }
  const callee = node['callee'];
  if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return undefined;
  const used = resolveEffectMember(asNode(callee), bindings);
  return used?.module === 'Effect' ? used.member : undefined;
}

function onlyArgument(call: NodeRecord): NodeRecord | undefined {
  const args = call['arguments'] as readonly NodeRecord[];
  return args.length === 1 ? args[0] : undefined;
}

/**
 * Release callback of a resource as a plain release function: `Effect.sync(() => body)` becomes the statements,
 * `Effect.promise(() => call)` an async release awaiting the call, and `Effect.ignore(...)` around either wraps them
 * in `try { ... } catch {}`. `names` are earlier resource bindings read as `<name>.value`. A release that takes the
 * exit (a second parameter) is `exit`; any other shape is `unsupported`.
 */
export function releaseText(
  sourceCode: SourceCode,
  bindings: Bindings,
  release: NodeRecord | undefined,
  names: ReadonlySet<string>,
): ReleaseResult {
  if (!isPlainFunction(release)) return UNSUPPORTED;
  const params = release['params'] as readonly NodeRecord[];
  if (params.length > 1) return { kind: 'exit' };
  const body = release['body'];
  if (!isRecord(body)) return UNSUPPORTED;
  let wrapper: NodeRecord | undefined = body;
  const ignored = effectMember(body, bindings) === 'ignore';
  if (ignored) wrapper = onlyArgument(body);
  const member = wrapper === undefined ? undefined : effectMember(wrapper, bindings);
  const thunk = wrapper === undefined ? undefined : onlyArgument(wrapper);
  if (wrapper === undefined || (member !== 'sync' && member !== 'promise')) return UNSUPPORTED;
  if (!isPlainFunction(thunk) || (thunk['params'] as readonly unknown[]).length > 0) {
    return UNSUPPORTED;
  }
  const inner = thunk['body'] as NodeRecord;
  const text = valueReadText(sourceCode, inner, names);
  if (text === undefined) return UNSUPPORTED;
  const isBlock = inner['type'] === 'BlockStatement';
  if (member === 'promise' && isBlock) return UNSUPPORTED;
  const statements = isBlock
    ? text.slice(1, -1).trim()
    : `${member === 'promise' ? 'await ' : ''}${text};`;
  const guarded = ignored ? `try { ${statements} } catch {}` : statements;
  const param = params[0] === undefined ? '' : sourceCode.text.slice(...rangeOf(params[0]));
  return {
    kind: 'ok',
    text: `${member === 'promise' ? 'async ' : ''}(${param}) => { ${guarded} }`,
  };
}
