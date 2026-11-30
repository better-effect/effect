import type { SourceCode } from '@oxlint/plugins';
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
  const callee = body['callee'];
  const args = body['arguments'] as readonly NodeRecord[];
  let operand: unknown;
  if (effectMember(body, bindings) === 'ignore') {
    operand = args.length === 1 ? args[0] : undefined;
  } else if (
    callee['type'] === 'MemberExpression' &&
    isRecord(callee['property']) &&
    callee['property']['name'] === 'pipe' &&
    args.length === 1 &&
    isEffectIgnore(args[0], bindings)
  ) {
    operand = callee['object'];
  } else if (
    callee['type'] === 'Identifier' &&
    callee['name'] === 'orElse' &&
    args.length === 2 &&
    isUndefinedThunk(args[1])
  ) {
    operand = args[0];
  }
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

/**
 * Async thunk of an already migrated `op()(async () => ...)` or named `op()(async function name() { ... })` call
 * (SP-15), when `node` is such a call.
 */
export function migratedOpThunk(node: unknown): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return undefined;
  const callee = node['callee'];
  const inner = isRecord(callee) ? callee['callee'] : undefined;
  const thunk = onlyArgument(node);
  const isOp =
    isRecord(callee) &&
    callee['type'] === 'CallExpression' &&
    isRecord(inner) &&
    inner['type'] === 'Identifier' &&
    inner['name'] === 'op';
  return isOp &&
    thunk !== undefined &&
    (thunk['type'] === 'ArrowFunctionExpression' || thunk['type'] === 'FunctionExpression') &&
    thunk['async'] === true &&
    thunk['generator'] !== true &&
    (thunk['params'] as readonly unknown[]).length === 0
    ? thunk
    : undefined;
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
  const migrated = migratedOpThunk(body);
  if (migrated !== undefined) {
    const thunkBody = migrated['body'] as NodeRecord;
    const migratedText = valueReadText(sourceCode, thunkBody, names);
    if (migratedText === undefined) return UNSUPPORTED;
    const statements =
      thunkBody['type'] === 'BlockStatement'
        ? migratedText.slice(1, -1).trim()
        : `${migratedText};`;
    const migratedParam =
      params[0] === undefined ? '' : sourceCode.text.slice(...rangeOf(params[0]));
    return { kind: 'ok', text: `async (${migratedParam}) => { ${statements} }` };
  }
  const swallowed = swallowedOperand(body, bindings);
  if (swallowed !== undefined) {
    const param = params[0] === undefined ? '' : sourceCode.text.slice(...rangeOf(params[0]));
    const operandText = valueReadText(sourceCode, swallowed, names);
    return operandText === undefined
      ? UNSUPPORTED
      : {
          kind: 'ok',
          text: `async (${param}) => { void await ${useName}(settle(shield(${operandText}))); }`,
          operand: swallowed,
        };
  }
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
