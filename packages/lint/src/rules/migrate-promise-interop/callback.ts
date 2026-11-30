import type { SourceCode } from '@oxlint/plugins';
import { emittedName } from '../../kit/emitted-names.ts';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { airlockCall } from '../../kit/airlock-text.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

/** Why a callback cannot be converted. */
export type CallbackProblem = 'resume' | 'finalizer';

/** Result of converting an `Effect.callback` call: the replacement text, or the reason it stays. */
export type CallbackResult = { readonly text: string } | { readonly problem: CallbackProblem };

/** Default parameter name of the abort signal. */
const SIGNAL_NAME = 'signal';

const FUNCTIONS: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
]);

const RETHROW_CLASSIFY = '(cause) => { throw cause; }';

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function isReference(node: NodeRecord, name: string): boolean {
  if (nameOf(node) !== name) return false;
  const parent = parentOf(node);
  if (parent === undefined) return true;
  if (parent['type'] === 'MemberExpression' && parent['property'] === node) {
    return parent['computed'] === true;
  }
  return !(parent['type'] === 'Property' && parent['key'] === node && parent['computed'] !== true);
}

function effectMember(
  call: NodeRecord,
  bindings: Bindings,
): { module: string; member: string } | undefined {
  const callee = call['callee'];
  if (
    call['type'] !== 'CallExpression' ||
    !isRecord(callee) ||
    (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier')
  ) {
    return undefined;
  }
  return resolveEffectMember(asNode(callee), bindings);
}

/** Return statements with a value that belong to the callback itself (nested functions are skipped). */
function ownValueReturns(body: NodeRecord): readonly NodeRecord[] {
  const found: NodeRecord[] = [];
  const walk = (node: NodeRecord): void => {
    for (const child of childNodes(node)) {
      if (FUNCTIONS.has(String(child['type']))) continue;
      if (child['type'] === 'ReturnStatement' && isRecord(child['argument'])) found.push(child);
      walk(child);
    }
  };
  walk(body);
  return found;
}

/** Collected facts about the `resume` uses of a callback body. */
interface ResumeScan {
  readonly edits: Edit[];
  readonly tags: string[];
  usesReject: boolean;
  valid: boolean;
}

/** Edit for one `resume(Effect.succeed(x))`, `resume(Effect.fail(e))` or `resume(Effect.die(d))` call. */
function resumeEdit(
  reference: NodeRecord,
  source: SourceCode,
  bindings: Bindings,
  scan: ResumeScan,
): void {
  const call = parentOf(reference);
  const args = call?.['arguments'] as readonly NodeRecord[] | undefined;
  const inner = args?.[0];
  if (
    call === undefined ||
    call['callee'] !== reference ||
    args?.length !== 1 ||
    inner === undefined
  ) {
    scan.valid = false;
    return;
  }
  const used = effectMember(inner, bindings);
  const values = inner['arguments'] as readonly NodeRecord[] | undefined;
  const value = values?.[0];
  if (used?.module !== 'Effect' || values === undefined || values.length > 1) {
    scan.valid = false;
    return;
  }
  const valueText = value === undefined ? '' : source.getText(asNode(value));
  if (used.member === 'succeed') {
    scan.edits.push({ range: rangeOf(call), text: `resolve(${valueText})` });
  } else if (used.member === 'die' && value !== undefined) {
    scan.usesReject = true;
    scan.edits.push({ range: rangeOf(call), text: `reject(${valueText})` });
  } else if (used.member === 'fail' && value?.['type'] === 'NewExpression') {
    const className = nameOf(value['callee']);
    if (className === undefined) {
      scan.valid = false;
      return;
    }
    if (!scan.tags.includes(className)) scan.tags.push(className);
    scan.usesReject = true;
    scan.edits.push({ range: rangeOf(call), text: `reject(${valueText})` });
  } else scan.valid = false;
}

function classifyText(tags: readonly string[], failureType: string): string {
  if (tags.length === 0) return RETHROW_CLASSIFY;
  const checks = tags.map((tag) => `cause.name === '${tag}'`);
  const tagTest = checks.length === 1 ? (checks[0] ?? '') : `(${checks.join(' || ')})`;
  return `(cause) => { if (typeof cause === 'object' && cause !== null && 'name' in cause && ${tagTest}) return cause as ${failureType}; throw cause; }`;
}

function applyEdits(text: string, from: number, to: number, edits: readonly Edit[]): string {
  let converted = '';
  let position = from;
  for (const edit of [...edits].sort((a, b) => a.range[0] - b.range[0])) {
    if (edit.range[0] < position) continue;
    converted += text.slice(position, edit.range[0]) + edit.text;
    position = edit.range[1];
  }
  return converted + text.slice(position, to);
}

/**
 * Replacement of an `Effect.callback(fn)` call by an inline airlock around a Promise executor, or the problem
 * that keeps it unchanged: a `resume` use that is not a literal succeed, fail (of `new Class(...)`) or die, or a
 * returned finalizer that is not `Effect.sync(f)`.
 */
export function callbackReplacement(
  call: NodeRecord,
  fn: NodeRecord,
  sourceCode: SourceCode,
  bindings: Bindings,
): CallbackResult | undefined {
  if (
    (fn['type'] !== 'ArrowFunctionExpression' && fn['type'] !== 'FunctionExpression') ||
    fn['async'] === true ||
    fn['generator'] === true
  ) {
    return undefined;
  }
  const params = fn['params'] as readonly NodeRecord[];
  const resume = nameOf(params[0]);
  const body = fn['body'];
  if (resume === undefined || !isRecord(body) || params.length > 2) return undefined;
  if (body['type'] !== 'BlockStatement' && body['type'] !== 'CallExpression') return undefined;
  const scan: ResumeScan = { edits: [], tags: [], usesReject: false, valid: true };
  let needsSignal = false;
  const signalName = nameOf(params[1]) ?? SIGNAL_NAME;
  for (const statement of body['type'] === 'BlockStatement' ? ownValueReturns(body) : []) {
    const returned = statement['argument'] as NodeRecord;
    const used = effectMember(returned, bindings);
    const args = returned['arguments'] as readonly NodeRecord[] | undefined;
    const finalizer = args?.[0];
    if (
      used?.module !== 'Effect' ||
      used.member !== 'sync' ||
      args?.length !== 1 ||
      finalizer === undefined
    ) {
      return { problem: 'finalizer' };
    }
    needsSignal = true;
    scan.edits.push({
      range: rangeOf(statement),
      text: `${signalName}.addEventListener('abort', ${sourceCode.getText(asNode(finalizer))}, { once: true });`,
    });
  }
  const walk = (node: NodeRecord): void => {
    if (isReference(node, resume)) {
      resumeEdit(node, sourceCode, bindings, scan);
      return;
    }
    for (const child of childNodes(node)) walk(child);
  };
  walk(body);
  if (!scan.valid) return { problem: 'resume' };
  const text = sourceCode.text;
  const [bodyStart, bodyEnd] = rangeOf(body);
  const converted = applyEdits(text, bodyStart, bodyEnd, scan.edits);
  const typeArgs = call['typeArguments'] ?? call['typeParameters'];
  const typeParams = isRecord(typeArgs) ? (typeArgs['params'] as readonly NodeRecord[]) : [];
  const valueType = typeParams[0];
  const failureType = typeParams[1];
  const promiseType = valueType === undefined ? '' : `<${text.slice(...rangeOf(valueType))}>`;
  const failureText =
    failureType === undefined ? scan.tags.join(' | ') : text.slice(...rangeOf(failureType));
  const executor = scan.usesReject ? '(resolve, reject)' : '(resolve)';
  const signalParam = params[1] !== undefined || needsSignal ? `(${signalName})` : '()';
  return {
    text: airlockCall(
      classifyText(scan.tags, failureText),
      `${signalParam} => new Promise${promiseType}(${executor} => ${converted})`,
      { name: emittedName(sourceCode, 'airlock') },
    ),
  };
}
