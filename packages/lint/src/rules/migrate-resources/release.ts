import type { SourceCode } from '@oxlint/plugins';
import { isEmitted, emittedName } from '../../kit/emitted-names.ts';
import { asNode, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { valueReadText } from './rename.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Result of reading a release callback, told apart by `kind`. */
export type ReleaseResult =
  | { readonly kind: 'ok'; readonly text: string; readonly operand?: NodeRecord }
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

function isUndefinedThunk(node: unknown): boolean {
  if (!isPlainFunction(node) || (node['params'] as readonly unknown[]).length > 0) return false;
  const body = node['body'];
  return isRecord(body) && body['type'] === 'Identifier' && body['name'] === 'undefined';
}

function isEffectIgnore(node: unknown, bindings: Bindings): boolean {
  if (!isRecord(node) || (node['type'] !== 'MemberExpression' && node['type'] !== 'Identifier')) {
    return false;
  }
  const used = resolveEffectMember(asNode(node), bindings);
  return used?.module === 'Effect' && used.member === 'ignore';
}

/** True for `Effect.sync(...)` and `Effect.promise(...)` calls, which have their own plain-body conversion. */
function isSyncOrPromise(node: unknown, bindings: Bindings): boolean {
  const member = effectMember(node, bindings);
  return member === 'sync' || member === 'promise';
}

/**
 * Operand of a release body that swallows its own failure around an effect-valued call that is not a plain
 * `Effect.sync` / `Effect.promise` (those are read separately): `call.pipe(Effect.ignore)`, `Effect.ignore(call)`,
 * or `orElse(call, () => undefined)` (the converted form of the first two). Anything else is `undefined`.
 */
function swallowedOperand(body: NodeRecord, bindings: Bindings): NodeRecord | undefined {
  if (body['type'] !== 'CallExpression' || !isRecord(body['callee'])) return undefined;
  const operand = swallowCandidate(body, body['callee'], bindings);
  if (
    !isRecord(operand) ||
    operand['type'] !== 'CallExpression' ||
    isSyncOrPromise(operand, bindings) ||
    migratedOpThunk(operand) !== undefined
  ) {
    return undefined;
  }
  return operand;
}

/** The call a release body swallows the failure of, in any of the three forms of `swallowedOperand`, else undefined. */
function swallowCandidate(body: NodeRecord, callee: NodeRecord, bindings: Bindings): unknown {
  const args = body['arguments'] as readonly NodeRecord[];
  if (effectMember(body, bindings) === 'ignore') return args.length === 1 ? args[0] : undefined;
  if (isPipeIgnore(callee, args, bindings)) return callee['object'];
  return isOrElseUndefined(callee, args) ? args[0] : undefined;
}

/** True for the callee and arguments of `<call>.pipe(Effect.ignore)`. */
function isPipeIgnore(
  callee: NodeRecord,
  args: readonly NodeRecord[],
  bindings: Bindings,
): boolean {
  return (
    callee['type'] === 'MemberExpression' &&
    isRecord(callee['property']) &&
    callee['property']['name'] === 'pipe' &&
    args.length === 1 &&
    isEffectIgnore(args[0], bindings)
  );
}

/** True for the callee and arguments of `orElse(<call>, () => undefined)`. */
function isOrElseUndefined(callee: NodeRecord, args: readonly NodeRecord[]): boolean {
  return (
    callee['type'] === 'Identifier' &&
    isEmitted(callee['name'], 'orElse') &&
    args.length === 2 &&
    isUndefinedThunk(args[1])
  );
}

/**
 * Async thunk of an already migrated `op()(async () => ...)` or named `op('name')(async () => ...)` call
 * (SP-15), when `node` is such a call.
 */
export function migratedOpThunk(node: unknown): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return undefined;
  const thunk = onlyArgument(node);
  return isOpCallee(node['callee']) && thunk !== undefined && isAsyncThunk(thunk)
    ? thunk
    : undefined;
}

/** True for the callee `op<...>()` of a migrated op call. */
function isOpCallee(callee: unknown): boolean {
  if (!isRecord(callee) || callee['type'] !== 'CallExpression') return false;
  const inner = callee['callee'];
  return isRecord(inner) && inner['type'] === 'Identifier' && isEmitted(inner['name'], 'op');
}

/** True for a parameterless async non-generator function. */
function isAsyncThunk(thunk: NodeRecord): boolean {
  return (
    (thunk['type'] === 'ArrowFunctionExpression' || thunk['type'] === 'FunctionExpression') &&
    thunk['async'] === true &&
    thunk['generator'] !== true &&
    (thunk['params'] as readonly unknown[]).length === 0
  );
}

/**
 * Release callback of a resource as a plain release function: `Effect.sync(() => body)` becomes the statements,
 * `Effect.promise(() => call)` an async release awaiting the call, and `Effect.ignore(...)` around either wraps them
 * in `try { ... } catch {}`. `names` are earlier resource bindings read as `<name>.value`. A release that takes the
 * exit (a second parameter) is `exit`; any other shape is `unsupported`. An already migrated `op()(async () => ...)`
 * release (an inner rule converted the `Effect.sync` first) becomes the async release with the same body. A release
 * that swallows an effect-valued call becomes `async (x) => { void await <use>(settle(shield(call))); }` where
 * `<use>` is `useName`, the op context of the enclosing body (a release only receives the value, so it reaches the
 * run context, and the deps of the call, through the closure over `use`; `shield` lets the call finish, `settle` turns its failure or defect into a value, so the release cannot fail).
 * The `operand` of that release is returned so the caller can add its deps to the op spec.
 */
export function releaseText(
  sourceCode: SourceCode,
  bindings: Bindings,
  release: NodeRecord | undefined,
  names: ReadonlySet<string>,
  useName = 'use',
): ReleaseResult {
  if (!isPlainFunction(release)) return UNSUPPORTED;
  const params = release['params'] as readonly NodeRecord[];
  if (params.length > 1) return { kind: 'exit' };
  const body = release['body'];
  if (!isRecord(body)) return UNSUPPORTED;
  const param = params[0] === undefined ? '' : sourceCode.text.slice(...rangeOf(params[0]));
  const migrated = migratedOpThunk(body);
  if (migrated !== undefined) return migratedRelease(sourceCode, migrated, names, param);
  const swallowed = swallowedOperand(body, bindings);
  if (swallowed !== undefined)
    return swallowedRelease(sourceCode, swallowed, names, param, useName);
  return plainRelease(sourceCode, bindings, body, names, param);
}

/** Release of an already migrated `op()(async () => ...)` thunk as the async release with the same body. */
function migratedRelease(
  sourceCode: SourceCode,
  thunk: NodeRecord,
  names: ReadonlySet<string>,
  param: string,
): ReleaseResult {
  const thunkBody = thunk['body'] as NodeRecord;
  const text = valueReadText(sourceCode, thunkBody, names);
  if (text === undefined) return UNSUPPORTED;
  const statements = thunkBody['type'] === 'BlockStatement' ? text.slice(1, -1).trim() : `${text};`;
  return { kind: 'ok', text: `async (${param}) => { ${statements} }` };
}

/** Release that swallows the failure of an effect-valued call, run through the op context `useName`. */
function swallowedRelease(
  sourceCode: SourceCode,
  swallowed: NodeRecord,
  names: ReadonlySet<string>,
  param: string,
  useName: string,
): ReleaseResult {
  const operandText = valueReadText(sourceCode, swallowed, names);
  return operandText === undefined
    ? UNSUPPORTED
    : {
        kind: 'ok',
        text: `async (${param}) => { void await ${useName}(${emittedName(sourceCode, 'settle')}(${emittedName(sourceCode, 'shield')}(${operandText}))); }`,
        operand: swallowed,
      };
}

/** The `sync` or `promise` member and the plain thunk of `Effect.sync(() => ...)`, optionally inside `Effect.ignore`. */
function syncOrPromiseThunk(
  body: NodeRecord,
  bindings: Bindings,
):
  | { readonly member: 'sync' | 'promise'; readonly thunk: NodeRecord; readonly ignored: boolean }
  | undefined {
  const ignored = effectMember(body, bindings) === 'ignore';
  const wrapper = ignored ? onlyArgument(body) : body;
  const member = wrapper === undefined ? undefined : effectMember(wrapper, bindings);
  const thunk = wrapper === undefined ? undefined : onlyArgument(wrapper);
  if (member !== 'sync' && member !== 'promise') return undefined;
  if (!isPlainFunction(thunk) || (thunk['params'] as readonly unknown[]).length > 0) {
    return undefined;
  }
  return { member, thunk, ignored };
}

/** Release of a plain `Effect.sync` / `Effect.promise` body, optionally inside `Effect.ignore`. */
function plainRelease(
  sourceCode: SourceCode,
  bindings: Bindings,
  body: NodeRecord,
  names: ReadonlySet<string>,
  param: string,
): ReleaseResult {
  const shape = syncOrPromiseThunk(body, bindings);
  if (shape === undefined) return UNSUPPORTED;
  const inner = shape.thunk['body'] as NodeRecord;
  const text = valueReadText(sourceCode, inner, names);
  if (text === undefined) return UNSUPPORTED;
  const isBlock = inner['type'] === 'BlockStatement';
  const isPromise = shape.member === 'promise';
  if (isPromise && isBlock) return UNSUPPORTED;
  const statements = isBlock ? text.slice(1, -1).trim() : `${isPromise ? 'await ' : ''}${text};`;
  const guarded = shape.ignored ? `try { ${statements} } catch {}` : statements;
  return { kind: 'ok', text: `${isPromise ? 'async ' : ''}(${param}) => { ${guarded} }` };
}
