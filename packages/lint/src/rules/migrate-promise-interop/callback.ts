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

/** The `resume(<inner>)` call that `reference` is the callee of, with its sole argument. */
function resumeCall(reference: NodeRecord): { call: NodeRecord; inner: NodeRecord } | undefined {
  const call = parentOf(reference);
  const args = call?.['arguments'] as readonly NodeRecord[] | undefined;
  const inner = args?.[0];
  if (call === undefined || call['callee'] !== reference || args?.length !== 1) return undefined;
  return inner === undefined ? undefined : { call, inner };
}

/** Member and value of an `Effect.<member>(value?)` call; undefined for other calls and for several arguments. */
function effectOutcome(
  inner: NodeRecord,
  bindings: Bindings,
): { member: string; value: NodeRecord | undefined } | undefined {
  const used = effectMember(inner, bindings);
  const values = inner['arguments'] as readonly NodeRecord[] | undefined;
  if (used?.module !== 'Effect' || values === undefined || values.length > 1) return undefined;
  return { member: used.member, value: values[0] };
}

/** Records `reject(<new C(..)>)` for a `resume(Effect.fail(new C(..)))`; invalid when the class has no plain name. */
function failResume(
  call: NodeRecord,
  value: NodeRecord,
  valueText: string,
  scan: ResumeScan,
): void {
  const className = nameOf(value['callee']);
  if (className === undefined) {
    scan.valid = false;
    return;
  }
  if (!scan.tags.includes(className)) scan.tags.push(className);
  scan.usesReject = true;
  scan.edits.push({ range: rangeOf(call), text: `reject(${valueText})` });
}

/** Edit for the outcome of one `resume(..)` call; anything but succeed, die or fail of a class makes the scan invalid. */
function outcomeEdit(
  call: NodeRecord,
  outcome: { member: string; value: NodeRecord | undefined },
  valueText: string,
  scan: ResumeScan,
): void {
  const { member, value } = outcome;
  if (member === 'succeed') {
    scan.edits.push({ range: rangeOf(call), text: `resolve(${valueText})` });
  } else if (member === 'die' && value !== undefined) {
    scan.usesReject = true;
    scan.edits.push({ range: rangeOf(call), text: `reject(${valueText})` });
  } else if (member === 'fail' && value?.['type'] === 'NewExpression') {
    failResume(call, value, valueText, scan);
  } else scan.valid = false;
}

/** Edit for one `resume(Effect.succeed(x))`, `resume(Effect.fail(e))` or `resume(Effect.die(d))` call. */
function resumeEdit(
  reference: NodeRecord,
  source: SourceCode,
  bindings: Bindings,
  scan: ResumeScan,
): void {
  const outer = resumeCall(reference);
  const outcome = outer === undefined ? undefined : effectOutcome(outer.inner, bindings);
  if (outer === undefined || outcome === undefined) {
    scan.valid = false;
    return;
  }
  const valueText = outcome.value === undefined ? '' : source.getText(asNode(outcome.value));
  outcomeEdit(outer.call, outcome, valueText, scan);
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
  for (const edit of [...edits].toSorted((a, b) => a.range[0] - b.range[0])) {
    if (edit.range[0] < position) continue;
    converted += text.slice(position, edit.range[0]) + edit.text;
    position = edit.range[1];
  }
  return converted + text.slice(position, to);
}

/** The parts of a sync callback function with a `resume` parameter, or undefined for any other shape. */
interface Callback {
  readonly params: readonly NodeRecord[];
  readonly resume: string;
  readonly body: NodeRecord;
}

function parseCallback(fn: NodeRecord): Callback | undefined {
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
  return { params, resume, body };
}

/** Edit that turns a returned `Effect.sync(f)` finalizer into an abort listener; undefined for other returns. */
function finalizerEdit(
  statement: NodeRecord,
  signalName: string,
  sourceCode: SourceCode,
  bindings: Bindings,
): Edit | undefined {
  const returned = statement['argument'] as NodeRecord;
  const used = effectMember(returned, bindings);
  const args = returned['arguments'] as readonly NodeRecord[] | undefined;
  const finalizer = args?.[0];
  if (used?.module !== 'Effect' || used.member !== 'sync' || args?.length !== 1) return undefined;
  if (finalizer === undefined) return undefined;
  return {
    range: rangeOf(statement),
    text: `${signalName}.addEventListener('abort', ${sourceCode.getText(asNode(finalizer))}, { once: true });`,
  };
}

/** Edits for every returned finalizer of the callback body; undefined when one is not `Effect.sync(f)`. */
function finalizerEdits(
  body: NodeRecord,
  signalName: string,
  sourceCode: SourceCode,
  bindings: Bindings,
): Edit[] | undefined {
  const edits: Edit[] = [];
  for (const statement of body['type'] === 'BlockStatement' ? ownValueReturns(body) : []) {
    const edit = finalizerEdit(statement, signalName, sourceCode, bindings);
    if (edit === undefined) return undefined;
    edits.push(edit);
  }
  return edits;
}

/** Collects the edits of every use of the `resume` parameter below `node`. */
function scanResumes(
  node: NodeRecord,
  resume: string,
  sourceCode: SourceCode,
  bindings: Bindings,
  scan: ResumeScan,
): void {
  if (isReference(node, resume)) {
    resumeEdit(node, sourceCode, bindings, scan);
    return;
  }
  for (const child of childNodes(node)) scanResumes(child, resume, sourceCode, bindings, scan);
}

/** Value and failure type arguments of `Effect.callback<A, E>(..)`. */
function callbackTypes(call: NodeRecord): readonly NodeRecord[] {
  const typeArgs = call['typeArguments'] ?? call['typeParameters'];
  return isRecord(typeArgs) ? (typeArgs['params'] as readonly NodeRecord[]) : [];
}

/** The airlock call text for a callback whose uses were all converted. */
function airlockText(
  call: NodeRecord,
  callback: Callback,
  scan: ResumeScan,
  signalName: string,
  needsSignal: boolean,
  sourceCode: SourceCode,
): string {
  const text = sourceCode.text;
  const [bodyStart, bodyEnd] = rangeOf(callback.body);
  const converted = applyEdits(text, bodyStart, bodyEnd, scan.edits);
  const [valueType, failureType] = callbackTypes(call);
  const promiseType = valueType === undefined ? '' : `<${text.slice(...rangeOf(valueType))}>`;
  const failureText =
    failureType === undefined ? scan.tags.join(' | ') : text.slice(...rangeOf(failureType));
  const executor = scan.usesReject ? '(resolve, reject)' : '(resolve)';
  const signalParam = callback.params[1] !== undefined || needsSignal ? `(${signalName})` : '()';
  return airlockCall(
    classifyText(scan.tags, failureText),
    `${signalParam} => new Promise${promiseType}(${executor} => ${converted})`,
    { name: emittedName(sourceCode, 'airlock') },
  );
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
  const callback = parseCallback(fn);
  if (callback === undefined) return undefined;
  const signalName = nameOf(callback.params[1]) ?? SIGNAL_NAME;
  const finalizers = finalizerEdits(callback.body, signalName, sourceCode, bindings);
  if (finalizers === undefined) return { problem: 'finalizer' };
  const scan: ResumeScan = { edits: [...finalizers], tags: [], usesReject: false, valid: true };
  scanResumes(callback.body, callback.resume, sourceCode, bindings, scan);
  if (!scan.valid) return { problem: 'resume' };
  return {
    text: airlockText(call, callback, scan, signalName, finalizers.length > 0, sourceCode),
  };
}
